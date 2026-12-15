/**
 * @fileoverview Phase 4 authentication routes: registration, login, refresh rotation,
 * logout/logout-all, current session context, and honest email-dependent reset/verification endpoints.
 */

import { Router } from 'express';
import type { AuthService } from '../auth/auth.service';
import {
  clearRefreshTokenCookie,
  extractRefreshTokenFromCookie,
  setRefreshTokenCookie,
  verifyCookieMutationCsrf,
} from '../auth/cookies';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import {
  createRateLimiterMiddleware,
  type RateLimitTelemetryRecorder,
} from '../middleware/rateLimiter';
import type { RequestWithId } from '../middleware/requestLogger';
import { createSuccessResponse } from '../schemas/common.schema';
import { parseLoginBody, parseRegisterBody } from '../schemas/phase4.schema';
import type { DistributedCacheService } from '../services/cache/cache.service';
import { EntitlementService } from '../services/subscription/entitlement.service';

function getAuthContext(req: RequestWithId) {
  const userAgent = req.headers['user-agent'];
  return {
    ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
    deviceLabel: typeof userAgent === 'string' ? userAgent.slice(0, 150) : null,
  };
}

export function createAuthRouter(
  env: AppEnvConfig,
  authService: AuthService,
  repository: PersistenceRepository,
  options: {
    distributedCache?: DistributedCacheService;
    rateLimitTelemetry?: RateLimitTelemetryRecorder;
  } = {},
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const entitlements = new EntitlementService(env);

  const authRateLimiter = createRateLimiterMiddleware({
    windowMs: env.rateLimit.windowMs,
    maxRequests: env.nodeEnv === 'test' ? env.rateLimit.maxRequests : Math.min(env.rateLimit.maxRequests, 25),
    policyName: 'auth',
    keyScope: 'ip',
    distributedCache: options.distributedCache,
    telemetry: options.rateLimitTelemetry,
  });

  const passwordResetLimiter = createRateLimiterMiddleware({
    windowMs: Math.max(env.rateLimit.windowMs, 300_000),
    maxRequests: env.nodeEnv === 'test' ? env.rateLimit.maxRequests : 8,
    policyName: 'passwordReset',
    keyScope: 'ip',
    distributedCache: options.distributedCache,
    telemetry: options.rateLimitTelemetry,
  });

  router.post('/auth/register', authRateLimiter, async (req: RequestWithId, res, next) => {
    try {
      const payload = parseRegisterBody(req.body);
      const result = await authService.register(payload, getAuthContext(req));
      setRefreshTokenCookie(req, res, env, result.refreshToken);

      res.status(201).json(
        createSuccessResponse({
          user: result.user,
          accessToken: result.accessToken,
          expiresInSeconds: result.expiresInSeconds,
          plan: entitlements.getPlan(result.user.tier),
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/login', authRateLimiter, async (req: RequestWithId, res, next) => {
    try {
      const payload = parseLoginBody(req.body);
      const result = await authService.login(payload, getAuthContext(req));
      setRefreshTokenCookie(req, res, env, result.refreshToken);

      res.status(200).json(
        createSuccessResponse({
          user: result.user,
          accessToken: result.accessToken,
          expiresInSeconds: result.expiresInSeconds,
          plan: entitlements.getPlan(result.user.tier),
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/refresh', authRateLimiter, async (req: RequestWithId, res, next) => {
    try {
      if (!verifyCookieMutationCsrf(req, env)) {
        throw new HttpApiError(403, 'CSRF_VERIFICATION_FAILED', 'Missing trusted Origin or anti-CSRF header.');
      }
      const cookieToken = extractRefreshTokenFromCookie(req);
      if (!cookieToken) {
        throw new HttpApiError(401, 'MISSING_REFRESH_COOKIE', 'No refresh session cookie was provided.');
      }

      const result = await authService.refreshSession(cookieToken, getAuthContext(req));
      setRefreshTokenCookie(req, res, env, result.refreshToken);

      res.status(200).json(
        createSuccessResponse({
          user: result.user,
          accessToken: result.accessToken,
          expiresInSeconds: result.expiresInSeconds,
          plan: entitlements.getPlan(result.user.tier),
        }),
      );
    } catch (error) {
      if (error instanceof HttpApiError && error.statusCode === 401) {
        clearRefreshTokenCookie(req, res, env);
      }
      next(error);
    }
  });

  router.post('/auth/logout', async (req: RequestWithId, res, next) => {
    try {
      if (!verifyCookieMutationCsrf(req, env)) {
        throw new HttpApiError(403, 'CSRF_VERIFICATION_FAILED', 'Missing trusted Origin or anti-CSRF header.');
      }
      const cookieToken = extractRefreshTokenFromCookie(req);
      await authService.logout(cookieToken, getAuthContext(req));
      clearRefreshTokenCookie(req, res, env);

      res.status(200).json(
        createSuccessResponse({
          loggedOut: true,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/logout-all', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!verifyCookieMutationCsrf(req, env)) {
        throw new HttpApiError(403, 'CSRF_VERIFICATION_FAILED', 'Missing trusted Origin or anti-CSRF header.');
      }
      const userId = req.auth!.userId;
      const revokedSessions = await authService.logoutAll(userId, getAuthContext(req));
      clearRefreshTokenCookie(req, res, env);

      res.status(200).json(
        createSuccessResponse({
          loggedOutAll: true,
          revokedSessions,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.get('/auth/me', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.auth!.userId;
      const [user, subscription, watchlistsCount, portfoliosCount] = await Promise.all([
        authService.getSafeUserById(userId),
        repository.getSubscriptionByUserId(userId),
        repository.countUserWatchlists(userId),
        repository.countUserPortfolios(userId),
      ]);

      const plan = entitlements.getPlan(user.tier);
      res.status(200).json(
        createSuccessResponse({
          user,
          subscription,
          entitlements: plan,
          usage: {
            watchlistsCount,
            portfoliosCount,
          },
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/forgot-password', passwordResetLimiter, async (req: RequestWithId, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email : '';
      const outcome = await authService.requestPasswordReset(email, getAuthContext(req));
      res.status(200).json(
        createSuccessResponse({
          ...outcome,
          message: 'If a matching active account exists, a password reset link was dispatched.',
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/reset-password', passwordResetLimiter, async (req: RequestWithId, res, next) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      await authService.resetPassword(token, newPassword, getAuthContext(req));
      res.status(200).json(
        createSuccessResponse({
          passwordReset: true,
          message: 'Password updated successfully. All active sessions have been revoked.',
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/request-verification', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await authService.requestEmailVerification(req.auth!.userId, getAuthContext(req));
      res.status(200).json(createSuccessResponse(result));
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/verify-email', authRateLimiter, async (req: RequestWithId, res, next) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      await authService.verifyEmailToken(token, getAuthContext(req));
      res.status(200).json(
        createSuccessResponse({
          emailVerified: true,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  return router;
}
