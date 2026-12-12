/**
 * @fileoverview Authenticated user profile, active session management, and DPDP privacy/erasure routes.
 * Prevents role/tier self-escalation and isolates session revocation, consents, export, and deletion strictly to the owning user.
 */

import { Router } from 'express';
import type { AuthService } from '../auth/auth.service';
import { toSafeUserProfile } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import { clearRefreshTokenCookie } from '../auth/cookies';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createSuccessResponse } from '../schemas/common.schema';
import { accountDeleteSchema, privacyConsentsUpdateSchema } from '../schemas/payment.schema';
import { parseProfilePatchBody } from '../schemas/phase4.schema';
import type { ComplianceService } from '../services/compliance/compliance.service';

export function createUserRouter(
  authService: AuthService,
  repository: PersistenceRepository,
  options: {
    complianceService?: ComplianceService;
    env?: AppEnvConfig;
  } = {},
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);

  router.get('/users/me', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await authService.getSafeUserById(req.auth!.userId);
      res.status(200).json(createSuccessResponse({ user }));
    } catch (error) {
      next(error);
    }
  });

  router.patch('/users/me', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const patch = parseProfilePatchBody(req.body);
      const updated = await repository.updateUserProfile(req.auth!.userId, {
        fullName: patch.fullName,
      });
      if (!updated) {
        throw new HttpApiError(404, 'USER_NOT_FOUND', 'User profile not found.');
      }

      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'USER_PROFILE_UPDATED',
        resourceType: 'USER',
        resourceId: updated.id,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: { updatedFields: ['fullName'] },
      });

      res.status(200).json(createSuccessResponse({ user: toSafeUserProfile(updated) }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/users/me/sessions', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const sessions = await repository.listUserRefreshSessions(req.auth!.userId);
      const currentSessionId = req.auth!.sessionId;

      res.status(200).json(
        createSuccessResponse({
          sessions: sessions.map((s) => ({
            id: s.id,
            deviceLabel: s.deviceLabel,
            createdAt: s.createdAt,
            lastUsedAt: s.lastUsedAt,
            expiresAt: s.expiresAt,
            isCurrent: currentSessionId === s.id,
          })),
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.delete(
    '/users/me/sessions/:sessionId',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const sessionId = req.params.sessionId;
        const revoked = await repository.revokeRefreshSessionById(
          sessionId,
          req.auth!.userId,
          new Date().toISOString(),
        );
        if (!revoked) {
          throw new HttpApiError(
            404,
            'SESSION_NOT_FOUND',
            'Active session not found for this account.',
          );
        }

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'USER_SESSION_REVOKED',
          resourceType: 'AUTH_SESSION',
          resourceId: sessionId,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: {},
        });

        res.status(200).json(createSuccessResponse({ revoked: true, sessionId }));
      } catch (error) {
        next(error);
      }
    },
  );

  if (options.complianceService) {
    router.get('/users/me/consents', authGuard, async (req: AuthenticatedRequest, res, next) => {
      try {
        const consents = await options.complianceService!.getUserPrivacyConsents(
          req.auth!.userId,
        );
        res.status(200).json(createSuccessResponse({ consents }));
      } catch (error) {
        next(error);
      }
    });

    router.put('/users/me/consents', authGuard, async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = privacyConsentsUpdateSchema.parse(req.body);
        const updated = await options.complianceService!.updateUserPrivacyConsents({
          userId: req.auth!.userId,
          consents: parsed.consents,
          ipAddress: req.ip || 'unknown',
          userAgent:
            typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        });
        const catalog = await options.complianceService!.getUserPrivacyConsents(req.auth!.userId);
        res.status(200).json(createSuccessResponse({ updated, consents: catalog }));
      } catch (error) {
        next(error);
      }
    });

    router.get('/users/me/export', authGuard, async (req: AuthenticatedRequest, res, next) => {
      try {
        const exportBundle = await options.complianceService!.exportUserPersonalData(
          req.auth!.userId,
          req.ip || 'unknown',
        );
        res.status(200).json(createSuccessResponse({ exportBundle }));
      } catch (error) {
        next(error);
      }
    });

    router.delete('/users/me', authGuard, async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = accountDeleteSchema.parse(req.body);
        const result = await options.complianceService!.deleteUserAccount({
          userId: req.auth!.userId,
          ipAddress: req.ip || 'unknown',
          reason: parsed.reason,
        });
        if (options.env) {
          clearRefreshTokenCookie(req, res, options.env);
        }
        res.status(200).json(createSuccessResponse(result));
      } catch (error) {
        next(error);
      }
    });
  }

  return router;
}
