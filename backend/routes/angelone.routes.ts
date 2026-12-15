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
import {
  saveAngelOneRuntimeSession,
  clearAngelOneRuntimeSession,
  getAngelOneRuntimeSession,
} from '../services/angelone/smartapi-session.service';
import { createAngelOneFeedTicket, clearAngelOneFeedTicketsForUser } from '../services/angelone/feed-ticket.service';
import { stopAngelOneLiveFeed } from '../services/angelone/smartapi-feed.service';
import { resolveAngelOneCashInstrument } from '../services/angelone/instrument-master.service';

const angelOneLoginSchema = z.object({
  pin: z.string().trim().min(4).max(8),
  totp: z.string().trim().regex(/^\d{6}$/),
}).strict();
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

  // Authenticate with Angel One SmartAPI.
  // PIN and TOTP are used only for this request and never persisted.
  router.post(
    '/users/me/angelone/login',
    authGuard,
    mutationLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = angelOneLoginSchema.safeParse(req.body);

        if (!parsed.success) {
          throw new HttpApiError(
            400,
            'ANGELONE_INVALID_LOGIN',
            'A valid PIN and six-digit TOTP are required.',
          );
        }

        if (
          !env.angelOne.userConnectionsEnabled ||
          !env.angelOne.commercialApprovalConfirmed ||
          !env.angelOne.credentialEncryptionKey
        ) {
          throw new HttpApiError(
            503,
            'ANGELONE_CONNECTIONS_UNAVAILABLE',
            'Angel One connections are unavailable pending server configuration and written approval.',
          );
        }

        if (
          !env.angelOne.clientLocalIp ||
          !env.angelOne.clientPublicIp ||
          !env.angelOne.macAddress
        ) {
          throw new HttpApiError(
            503,
            'ANGELONE_NETWORK_CONFIG_MISSING',
            'Configure the Angel One client local IP, public IP and MAC address on the server.',
          );
        }

        const userId = req.auth!.userId;
        const connection =
          await repository.getAngelOneConnectionByUserId(userId);

        if (!connection || connection.consentRevokedAt) {
          throw new HttpApiError(
            404,
            'ANGELONE_CREDENTIALS_NOT_FOUND',
            'Save your Angel One API key and client code before connecting.',
          );
        }

        const credentials =
          await service.decryptCredentialsForInternalUse(connection);

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);

        let providerResponse: Response;

        try {
          providerResponse = await fetch(
            'https://apiconnect.angelone.in/rest/auth/angelbroking/user/v1/loginByPassword',
            {
              method: 'POST',
              signal: controller.signal,
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-UserType': 'USER',
                'X-SourceID': 'WEB',
                'X-ClientLocalIP': env.angelOne.clientLocalIp,
                'X-ClientPublicIP': env.angelOne.clientPublicIp,
                'X-MACAddress': env.angelOne.macAddress,
                'X-PrivateKey': credentials.apiKey,
              },
              body: JSON.stringify({
                clientcode: credentials.clientCode,
                password: parsed.data.pin,
                totp: parsed.data.totp,
              }),
            },
          );
        } finally {
          clearTimeout(timeout);
        }

        let providerBody: {
          status?: boolean;
          data?: {
            jwtToken?: string;
            refreshToken?: string;
            feedToken?: string;
          };
        };

        try {
          providerBody = await providerResponse.json();
        } catch {
          throw new HttpApiError(
            502,
            'ANGELONE_INVALID_PROVIDER_RESPONSE',
            'Angel One returned an invalid login response.',
          );
        }

        const jwtToken = providerBody.data?.jwtToken;
        const feedToken = providerBody.data?.feedToken;

        if (
          !providerResponse.ok ||
          providerBody.status !== true ||
          !jwtToken ||
          !feedToken
        ) {
          await repository.updateAngelOneConnection(userId, {
            connectionStatus: 'REAUTH_REQUIRED',
            lastErrorCode: 'SMARTAPI_AUTH_FAILED',
          });

          throw new HttpApiError(
            401,
            'ANGELONE_LOGIN_FAILED',
            'Angel One login failed. Check your PIN, TOTP, API key and client code.',
          );
        }

        // Angel One sessions expire at midnight IST.
        const now = new Date();
        const indiaNow = new Date(now.getTime() + 330 * 60 * 1000);
        const expiresAt =
          Date.UTC(
            indiaNow.getUTCFullYear(),
            indiaNow.getUTCMonth(),
            indiaNow.getUTCDate() + 1,
          ) - 330 * 60 * 1000;

        saveAngelOneRuntimeSession(userId, {
          apiKey: credentials.apiKey,
          clientCode: credentials.clientCode,
          jwtToken,
          feedToken,
          expiresAt,
        });

        await repository.updateAngelOneConnection(userId, {
          connectionStatus: 'CONNECTED',
          connectedAt: now.toISOString(),
          lastConnectedAt: now.toISOString(),
          lastErrorCode: null,
        });

        await repository.createAuditLog({
          actorUserId: userId,
          action: 'ANGELONE_SMARTAPI_LOGIN_SUCCESS',
          resourceType: 'ANGELONE_CONNECTION',
          resourceId: userId,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: {
            sessionExpiresAt: new Date(expiresAt).toISOString(),
          },
        });

        res.status(200).json(
          createSuccessResponse({
            connected: true,
            status: 'CONNECTED',
            sessionExpiresAt: new Date(expiresAt).toISOString(),
            message:
              'Angel One authentication successful. Session tokens remain protected on the server.',
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    '/users/me/angelone/feed-ticket',
    authGuard,
    mutationLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.userId;

        if (
          !env.angelOne.userConnectionsEnabled ||
          !env.angelOne.commercialApprovalConfirmed ||
          !env.angelOne.credentialEncryptionKey
        ) {
          throw new HttpApiError(
            503,
            'ANGELONE_CONNECTIONS_UNAVAILABLE',
            'Angel One connections are unavailable pending server configuration and written approval.',
          );
        }

        if (!getAngelOneRuntimeSession(userId)) {
          throw new HttpApiError(
            409,
            'ANGELONE_SESSION_REQUIRED',
            'Connect your Angel One account before starting the live feed.',
          );
        }

        const schema = z.object({
          subscriptions: z.array(
            z.object({
              exchange: z.enum(['NSE', 'BSE']),
              symbol: z.string().trim().min(1).max(30),
            }).strict(),
          ).min(1).max(1000),
        }).strict();

        const parsed = schema.safeParse(req.body);

        if (!parsed.success) {
          throw new HttpApiError(
            400,
            'INVALID_FEED_SUBSCRIPTIONS',
            'Provide valid exchange types and instrument tokens.',
          );
        }

        const uniqueRequests = new Map<string, { exchange: 'NSE' | 'BSE'; symbol: string }>();

        for (const item of parsed.data.subscriptions) {
          const symbol = item.symbol.trim().toUpperCase();
          const key = `${item.exchange}:${symbol}`;
          uniqueRequests.set(key, { exchange: item.exchange, symbol });
        }

        if (uniqueRequests.size > 1000) {
          throw new HttpApiError(
            400,
            'FEED_SUBSCRIPTION_LIMIT',
            'A maximum of 1000 instrument tokens is allowed.',
          );
        }

        const resolved = await Promise.all(
          [...uniqueRequests.values()].map((item) =>
            resolveAngelOneCashInstrument(item.exchange, item.symbol),
          ),
        );

        const grouped = new Map<number, Set<string>>();

        for (const item of resolved) {
          if (!grouped.has(item.exchangeType)) {
            grouped.set(item.exchangeType, new Set<string>());
          }
          grouped.get(item.exchangeType)!.add(item.token);
        }

        const subscriptions = [...grouped.entries()].map(([exchangeType, tokens]) => ({
          exchangeType,
          tokens: [...tokens],
        }));

        // Revalidate the runtime session after asynchronous instrument resolution.
        if (!getAngelOneRuntimeSession(userId)) {
          throw new HttpApiError(
            409,
            'ANGELONE_SESSION_REQUIRED',
            'Angel One session expired. Login again before starting the live feed.',
          );
        }

        const ticket = createAngelOneFeedTicket(userId, subscriptions);

        res.status(201).json(
          createSuccessResponse({
            ticket,
            expiresInSeconds: 30,
            instruments: resolved.map((item) => ({
              exchangeType: item.exchangeType,
              token: item.token,
              exchange: item.exchangeType === 1 ? 'NSE' : 'BSE',
              symbol: item.symbol,
            })),
            message: 'One-time live feed ticket created.',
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
        stopAngelOneLiveFeed(userId);
        clearAngelOneFeedTicketsForUser(userId);
        clearAngelOneRuntimeSession(userId);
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
