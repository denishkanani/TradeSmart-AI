/**
 * @fileoverview Authenticated per-user Angel One credential management API.
 *
 * No broker login, order execution, or private feed connection is performed.
 */

import { Router } from 'express';
import { z } from 'zod';

import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import {
  createAuthGuard,
  type AuthenticatedRequest,
} from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createRateLimiterMiddleware, type RateLimitTelemetryRecorder } from '../middleware/rateLimiter';
import type { DistributedCacheService } from '../services/cache/cache.service';
import { createSuccessResponse } from '../schemas/common.schema';
import { AngelOneConnectionService } from '../services/angelone/angelone.service';

const saveCredentialsSchema = z
  .object({
    apiKey: z.string().trim().min(1).max(512),
    clientCode: z.string().trim().min(1).max(128),
    consentAccepted: z.literal(true),
  })
  .strict();

export function createAngelOneRouter(
  env: AppEnvConfig,
  authService: AuthService,
  repository: PersistenceRepository,
  options: {
    distributedCache?: DistributedCacheService;
    rateLimitTelemetry?: RateLimitTelemetryRecorder;
  } = {},
) {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const service = new AngelOneConnectionService(env, repository);

  // Credential changes are sensitive: maximum 5 requests per 15 minutes.
  const mutationLimiter = createRateLimiterMiddleware({
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
    policyName: 'auth',
    keyScope: 'userOrIp',
    distributedCache: options.distributedCache,
    telemetry: options.rateLimitTelemetry,
  });

  // Status reads have a separate, more generous limit.
  const readLimiter = createRateLimiterMiddleware({
    windowMs: 60 * 1000,
    maxRequests: 30,
    policyName: 'auth',
    keyScope: 'userOrIp',
    distributedCache: options.distributedCache,
    telemetry: options.rateLimitTelemetry,
  });

  // Read only the authenticated user's safe connection status.
  router.get(
    '/users/me/angelone',
    authGuard,
    readLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.userId;
        const status = await service.getStatus(userId);

        const connectionAvailable = Boolean(
          env.angelOne.userConnectionsEnabled &&
            env.angelOne.commercialApprovalConfirmed &&
            env.angelOne.credentialEncryptionKey,
        );

        res.status(200).json(
          createSuccessResponse({
            connection: status,
            connectionAvailable,
            message: connectionAvailable
              ? 'Angel One credential management is enabled.'
              : 'Angel One connections are unavailable pending server configuration and written commercial approval.',
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  // Save or replace only the authenticated user's encrypted credentials.
  router.put(
    '/users/me/angelone',
    authGuard,
    mutationLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = saveCredentialsSchema.safeParse(req.body);

        if (!parsed.success) {
          throw new HttpApiError(
            400,
            'ANGELONE_INVALID_REQUEST',
            'Valid API key, client code and explicit consent are required.',
          );
        }

        const userId = req.auth!.userId;

        const connection = await service.saveCredentials(userId, {
          apiKey: parsed.data.apiKey,
          clientCode: parsed.data.clientCode,
        });

        // Never write credentials or ciphertext into audit metadata.
        await repository.createAuditLog({
          actorUserId: userId,
          action: 'ANGELONE_CREDENTIALS_SAVED',
          resourceType: 'ANGELONE_CONNECTION',
          resourceId: userId,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: {
            status: connection.status,
            consentVersion: connection.consentVersion,
          },
        });

        res.status(200).json(
          createSuccessResponse({
            connection,
            message:
              'Angel One credentials saved securely. Broker connection has not been established.',
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  // Deletion remains available even when the feature is disabled.
  router.delete(
    '/users/me/angelone',
    authGuard,
    mutationLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.userId;
        const deleted = await service.deleteCredentials(userId);

        await repository.createAuditLog({
          actorUserId: userId,
          action: 'ANGELONE_CREDENTIALS_DELETED',
          resourceType: 'ANGELONE_CONNECTION',
          resourceId: userId,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: {
            deleted,
          },
        });

        res.status(200).json(
          createSuccessResponse({
            deleted,
            message: deleted
              ? 'Angel One credentials deleted.'
              : 'No Angel One credentials were stored.',
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}