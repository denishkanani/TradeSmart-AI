/**
 * @fileoverview Phase 7 Stock Screener, Saved Screeners, and Stock Comparison REST API routes.
 * Enforces allowlist schema validation, server-side subscription entitlements (never trusting
 * client preview headers), IDOR ownership checks, and dedicated screener/compare rate limiting.
 */

import { Router, type Request } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createRateLimiterMiddleware } from '../middleware/rateLimiter';
import type { SubscriptionTier } from '../models/entities';
import { createSuccessResponse } from '../schemas/common.schema';
import {
  validateSavedScreenerPayload,
  validateScreenerRunRequest,
  validateStockCompareRequest,
} from '../schemas/screener.schema';
import type { ScreenerService } from '../services/screener/screener.service';
import { EntitlementService } from '../services/subscription/entitlement.service';

export function createScreenerRouter(
  env: AppEnvConfig,
  authService: AuthService,
  repository: PersistenceRepository,
  screenerService: ScreenerService,
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const entitlements = new EntitlementService(env);

  // Dedicated stricter rate limiter for compute/provider-heavy screener & comparison endpoints
  const heavyQueryLimiter = createRateLimiterMiddleware({
    windowMs: env.rateLimit.windowMs,
    maxRequests: Math.max(5, Math.min(40, Math.floor(env.rateLimit.maxRequests * 0.4))),
  });

  /**
   * Resolves effective subscription tier strictly from a verified JWT access token and live DB record.
   * Never trusts client headers (e.g., X-Preview-Tier) or request body tier hints.
   */
  async function resolveVerifiedTier(req: Request): Promise<SubscriptionTier> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return 'FREE';
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return 'FREE';
    try {
      const claims = await authService.verifyAccessToken(token);
      return claims.tier;
    } catch {
      return 'FREE';
    }
  }

  async function requireOwnedSavedScreener(screenerId: string, userId: string) {
    const existing = await repository.getSavedScreenerById(screenerId);
    if (!existing) {
      throw new HttpApiError(404, 'SAVED_SCREENER_NOT_FOUND', 'Saved screener does not exist.');
    }
    if (existing.userId !== userId) {
      throw new HttpApiError(
        403,
        'FORBIDDEN_RESOURCE_OWNERSHIP',
        'You do not have permission to access this saved screener.',
      );
    }
    return existing;
  }

  router.get('/screener/filters', async (req, res, next) => {
    try {
      const tier = await resolveVerifiedTier(req);
      const catalog = screenerService.getFilterCatalog(tier);
      res.status(200).json(createSuccessResponse(catalog));
    } catch (error) {
      next(error);
    }
  });

  router.get('/screener/templates', async (req, res, next) => {
    try {
      const tier = await resolveVerifiedTier(req);
      const payload = screenerService.getTemplates(tier);
      res.status(200).json(createSuccessResponse(payload));
    } catch (error) {
      next(error);
    }
  });

  router.post('/screener/run', heavyQueryLimiter, async (req, res, next) => {
    try {
      const tier = await resolveVerifiedTier(req);
      const validated = validateScreenerRunRequest(req.body);
      const result = await screenerService.runScreener(validated, tier);
      res.status(200).json(createSuccessResponse(result));
    } catch (error) {
      next(error);
    }
  });

  router.get('/screener/saved', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const savedScreeners = await repository.listUserSavedScreeners(req.auth!.userId);
      const quota = entitlements.checkQuota(req.auth!.tier, 'savedScreeners', savedScreeners.length);

      res.status(200).json(
        createSuccessResponse({
          savedScreeners,
          quota: {
            tier: req.auth!.tier,
            maxSavedScreeners: quota.limit,
            remainingSavedScreeners: quota.remaining,
            maxScreenerFilters: entitlements.getPlan(req.auth!.tier).limits.maxScreenerFilters,
          },
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/screener/saved', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const payload = validateSavedScreenerPayload(req.body, { partial: false });
      const filters = payload.filters ?? [];
      screenerService.assertFiltersAllowedForTier(filters, req.auth!.tier);

      const existingCount = await repository.countUserSavedScreeners(req.auth!.userId);
      const quota = entitlements.checkQuota(req.auth!.tier, 'savedScreeners', existingCount);
      if (!quota.allowed) {
        throw new HttpApiError(
          403,
          'SUBSCRIPTION_QUOTA_EXCEEDED',
          `Your ${req.auth!.tier} tier allows up to ${quota.limit} saved screens.`,
          { resource: 'savedScreeners', limit: quota.limit, currentUsage: existingCount },
        );
      }

      const created = await repository.createSavedScreener({
        userId: req.auth!.userId,
        name: payload.name!,
        description: payload.description ?? '',
        exchangeScope: payload.exchangeScope ?? 'ALL',
        logic: payload.logic ?? 'AND',
        filters,
      });

      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'SAVED_SCREENER_CREATED',
        resourceType: 'SAVED_SCREENER',
        resourceId: created.id,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: { name: created.name, filterCount: filters.length },
      });

      res.status(201).json(createSuccessResponse({ savedScreener: created }));
    } catch (error) {
      next(error);
    }
  });

  router.patch('/screener/saved/:id', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const existing = await requireOwnedSavedScreener(req.params.id, req.auth!.userId);
      const patch = validateSavedScreenerPayload(req.body, { partial: true });

      if (patch.filters) {
        screenerService.assertFiltersAllowedForTier(patch.filters, req.auth!.tier);
      }

      const updated = await repository.updateSavedScreener(existing.id, req.auth!.userId, patch);
      if (!updated) {
        throw new HttpApiError(404, 'SAVED_SCREENER_NOT_FOUND', 'Saved screener does not exist.');
      }

      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'SAVED_SCREENER_UPDATED',
        resourceType: 'SAVED_SCREENER',
        resourceId: updated.id,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: { name: updated.name, filterCount: updated.filters.length },
      });

      res.status(200).json(createSuccessResponse({ savedScreener: updated }));
    } catch (error) {
      next(error);
    }
  });

  router.delete('/screener/saved/:id', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const existing = await requireOwnedSavedScreener(req.params.id, req.auth!.userId);
      await repository.deleteSavedScreener(existing.id, req.auth!.userId);

      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'SAVED_SCREENER_DELETED',
        resourceType: 'SAVED_SCREENER',
        resourceId: existing.id,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: { name: existing.name },
      });

      res.status(200).json(createSuccessResponse({ deleted: true, id: existing.id }));
    } catch (error) {
      next(error);
    }
  });

  router.post('/stocks/compare', heavyQueryLimiter, async (req, res, next) => {
    try {
      const tier = await resolveVerifiedTier(req);
      const validated = validateStockCompareRequest(req.body);
      const comparison = await screenerService.compareStocks(
        validated.instruments,
        validated.period,
        tier,
      );
      res.status(200).json(createSuccessResponse(comparison));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
