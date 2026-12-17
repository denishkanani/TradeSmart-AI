/**
 * @fileoverview Authenticated per-user Angel One credential management API.
 *
 * No broker login, order execution, or private feed connection is performed.
 */

import { Router, type RequestHandler } from 'express';
import { z } from 'zod';

import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import { EntitlementService } from '../services/subscription/entitlement.service';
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
  AngelOneMarketDataService,
  type AngelOneQuoteMode,
} from '../services/angelone/angelone-market-data.service';
import { registerAngelOneCleanup } from '../services/angelone/angelone-runtime';
import { AngelOneSessionService, type AngelOneSession } from '../services/angelone/angelone-session.service';
import {
  AngelOneFeedService,
  type AngelOneFeedMode,
  type AngelOneTokenGroup,
} from '../services/angelone/angelone-feed.service';
import { isLoopbackAddress, isLoopbackHost, isStrictSameOriginMutation } from '../config/security';

const saveCredentialsSchema = z
  .object({
    apiKey: z.string().trim().min(1).max(512),
    clientCode: z.string().trim().min(1).max(128),
    consentAccepted: z.literal(true),
  })
  .strict();

const loginSchema = z
  .object({
    pin: z.string().min(4).max(16).regex(/^\d+$/),
    totp: z.string().length(6).regex(/^\d{6}$/),
  })
  .strict();
const feedSubscriptionSchema = z.object({
  mode: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  tokenList: z.array(z.object({
    exchangeType: z.union([
      z.literal(1), z.literal(2), z.literal(3),
      z.literal(4), z.literal(5),
    ]),
    tokens: z.array(z.string().regex(/^\d{1,25}$/)).min(1).max(1000),
  }).strict()).min(1).max(5),
}).strict().superRefine((value, context) => {
  const unique = new Set<string>();

  value.tokenList.forEach((group, groupIndex) => {
    group.tokens.forEach((token, tokenIndex) => {
      unique.add(`${group.exchangeType}:${token}`);
    });
  });

  if (unique.size > 1000) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Maximum 1000 unique instruments are allowed.',
      path: ['tokenList'],
    });
  }
});
export function createAngelOneRouter(
  env: AppEnvConfig,
  authService: AuthService,
  repository: PersistenceRepository,
  options: {
    distributedCache?: DistributedCacheService;
    rateLimitTelemetry?: RateLimitTelemetryRecorder;
    angelOneLoginRateLimiter?: RequestHandler;
    sessionService?: AngelOneSessionService;
    marketDataService?: AngelOneMarketDataService;
  } = {},
) {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const service = new AngelOneConnectionService(env, repository);
  const sessionService = options.sessionService ?? new AngelOneSessionService(env);
  const feedService = new AngelOneFeedService();
  const marketDataService =
    options.marketDataService ?? new AngelOneMarketDataService(env, sessionService);
  const entitlements = new EntitlementService(env);
  // Keep the private WebSocket feed synchronized with rotated broker tokens.
  sessionService.on(
    'refreshed',
    (event: { userId: string; session: AngelOneSession }) => {
      feedService.reconnectWithSession(event.userId, event.session);
    },
  );

  sessionService.on(
    'expired',
    (event: { userId: string }) => {
      feedService.disconnect(event.userId);
    },
  );
  registerAngelOneCleanup(() => {
    feedService.shutdown();
    sessionService.clearAll();
  });

  const loginLimiter = options.angelOneLoginRateLimiter ??
    createRateLimiterMiddleware({
      windowMs: 300_000,
      maxRequests: 3,
      policyName: 'angelOneLogin',
      keyScope: 'userOrIp',
      minIntervalMs: 1_000,
      distributedCache: options.distributedCache,
      telemetry: options.rateLimitTelemetry,
    });

  // Personal Local Mode is restricted to an actual loopback TCP peer
  // and an explicit loopback Host header. Forwarded headers are ignored.
  if (env.angelOne.personalLocalMode) {
    router.use((req, res, next) => {
      const remoteAddress = req.socket.remoteAddress;
      const hostHeader = req.headers.host;

      if (
        !isLoopbackAddress(remoteAddress) ||
        !isLoopbackHost(hostHeader)
      ) {
        res.status(403).json({
          success: false,
          error: {
            code: 'ANGELONE_LOCAL_ACCESS_REQUIRED',
            message: 'Angel One Personal Local Mode accepts localhost requests only.',
          },
        });
        return;
      }

      next();
    });
  }

  // Enforce strict same-origin checks for all browser mutation requests.
  // Requests without Origin are reserved for authenticated non-browser clients.
  router.use((req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      next();
      return;
    }

    const origin = typeof req.headers.origin === 'string'
      ? req.headers.origin
      : undefined;

    const fetchSite = typeof req.headers['sec-fetch-site'] === 'string'
      ? req.headers['sec-fetch-site']
      : undefined;

    if (
      !isStrictSameOriginMutation(
        origin,
        req.headers.host,
        fetchSite,
        req.protocol,
      )
    ) {
      res.status(403).json({
        success: false,
        error: {
          code: 'ANGELONE_ORIGIN_CHECK_FAILED',
          message: 'Angel One mutations require a trusted same-origin request.',
        },
      });
      return;
    }

    next();
  });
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
            env.angelOne.credentialEncryptionKey,
        );

        res.status(200).json(
          createSuccessResponse({
            connection: status,
            connectionAvailable,
            message: connectionAvailable
              ? 'Angel One credential management is enabled.'
              : 'Personal Angel One credential storage is unavailable until server-side encryption is configured.',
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

  // Authenticate the current user's own Angel One account.
  // PIN and TOTP are transient and must never be logged or persisted.
  router.post(
    '/users/me/angelone/login',
    authGuard,
    loginLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = loginSchema.safeParse(req.body);

        if (!parsed.success) {
          throw new HttpApiError(
            400,
            'ANGELONE_LOGIN_INPUT_INVALID',
            'A valid PIN and six-digit authenticator code are required.',
          );
        }

        const userId = req.auth!.userId;
        const connection = await repository.getAngelOneConnectionByUserId(userId);

        if (!connection) {
          throw new HttpApiError(
            409,
            'ANGELONE_CREDENTIALS_NOT_CONFIGURED',
            'Save your Angel One API key and client code before logging in.',
          );
        }

        const credentials = await service.decryptCredentialsForInternalUse(connection);

        feedService.disconnect(userId);

        const session = await sessionService.login(
          userId,
          credentials,
          parsed.data.pin,
          parsed.data.totp,
        );

        feedService.connect(userId, sessionService.getInternalSession(userId)!);

        await repository.createAuditLog({
          actorUserId: userId,
          action: 'ANGELONE_LOGIN_SUCCESS',
          resourceType: 'ANGELONE_CONNECTION',
          resourceId: userId,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: {
            clientCode: session.clientCode,
            sessionExpiresAt: session.expiresAt,
          },
        });

        res.status(200).json(
          createSuccessResponse({
            session: sessionService.getSafeSession(userId),
            message: 'Angel One account authenticated. Session tokens remain on the server.',
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  // Return safe session metadata only. Never return broker tokens.
  router.get(
    '/users/me/angelone/session',
    authGuard,
    readLimiter,
    (req: AuthenticatedRequest, res) => {
      const session = sessionService.getSafeSession(req.auth!.userId);

      res.status(200).json(
        createSuccessResponse({
          session,
          connected: Boolean(session),
        }),
      );
    },
  );

  // Logout clears the in-memory broker session for this user.
  router.post(
    '/users/me/angelone/logout',
    authGuard,
    mutationLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.userId;
        feedService.disconnect(userId);
        const loggedOut = sessionService.logout(userId);

        await repository.createAuditLog({
          actorUserId: userId,
          action: 'ANGELONE_LOGOUT',
          resourceType: 'ANGELONE_CONNECTION',
          resourceId: userId,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { sessionCleared: loggedOut },
        });

        res.status(200).json(
          createSuccessResponse({
            loggedOut,
            message: 'Angel One local session cleared.',
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );
  // Private Angel One REST market data. All broker tokens remain server-side.
  const quoteRequestSchema = z.object({
    mode: z.enum(['LTP', 'OHLC', 'FULL']),
    exchangeTokens: z.record(
      z.string(),
      z.array(z.string().regex(/^\d{1,25}$/)).min(1).max(50),
    ),
  }).strict();

  const historyRequestSchema = z.object({
    exchange: z.enum(['NSE', 'BSE', 'NFO', 'BFO', 'CDS', 'MCX']),
    symbolToken: z.string().regex(/^\d{1,25}$/),
    interval: z.enum([
      'ONE_MINUTE',
      'THREE_MINUTE',
      'FIVE_MINUTE',
      'TEN_MINUTE',
      'FIFTEEN_MINUTE',
      'THIRTY_MINUTE',
      'ONE_HOUR',
      'ONE_DAY',
    ]),
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/),
  }).strict();

  router.get(
    '/users/me/angelone/market/status',
    authGuard,
    readLimiter,
    (req: AuthenticatedRequest, res) => {
      const session = sessionService.getSafeSession(req.auth!.userId);
      const feedStatus = feedService.getStatus(req.auth!.userId);

      res.status(200).json(createSuccessResponse({
        connected: Boolean(session),
        session,
        feed: feedStatus,
        provider: 'ANGEL_ONE',
        marketDataAvailable: Boolean(session),
        message: session
          ? 'Angel One session is available. REST requests can be made; live feed status is reported separately.'
          : 'Connect your Angel One account to access private market data.',
      }));
    },
  );

  router.post(
    '/users/me/angelone/market/quotes',
    authGuard,
    readLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = quoteRequestSchema.safeParse(req.body);

        if (!parsed.success) {
          throw new HttpApiError(
            400,
            'ANGELONE_QUOTE_INPUT_INVALID',
            'A valid quote mode and exchange token map are required.',
          );
        }

        const data = await marketDataService.getQuotes(
          req.auth!.userId,
          parsed.data.mode as AngelOneQuoteMode,
          parsed.data.exchangeTokens,
        );

        res.status(200).json(createSuccessResponse({
          provider: 'ANGEL_ONE',
          mode: parsed.data.mode,
          data,
        }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/users/me/angelone/market/history',
    authGuard,
    readLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = historyRequestSchema.safeParse(req.body);

        if (!parsed.success) {
          throw new HttpApiError(
            400,
            'ANGELONE_HISTORY_INPUT_INVALID',
            'Valid exchange, token, interval and date range are required.',
          );
        }

        // Match the existing market-history entitlement policy.
        // One-minute Angel One candles require verified Paid access.
        if (
          parsed.data.interval === 'ONE_MINUTE' &&
          !entitlements.hasFeatureAccess(
            req.auth!.tier,
            'advancedStockCharts',
          )
        ) {
          throw new HttpApiError(
            403,
            'SUBSCRIPTION_TIER_REQUIRED',
            '1-minute intraday historical data requires a Paid Intelligence subscription.',
            {
              requiredFeature: 'advancedStockCharts',
              interval: parsed.data.interval,
            },
          );
        }

        const data = await marketDataService.getHistoricalCandles(
          req.auth!.userId,
          parsed.data,
        );

        res.status(200).json(createSuccessResponse({
          provider: 'ANGEL_ONE',
          exchange: parsed.data.exchange,
          symbolToken: parsed.data.symbolToken,
          interval: parsed.data.interval,
          data,
        }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/users/me/angelone/market/instruments/resolve',
    authGuard,
    readLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const schema = z.object({
          items: z.array(z.object({
            exchange: z.enum(['NSE', 'BSE']),
            symbol: z.string().trim().min(1).max(80),
          }).strict()).min(1).max(100),
        }).strict();

        const parsed = schema.safeParse(req.body);

        if (!parsed.success) {
          throw new HttpApiError(
            400,
            'ANGELONE_BULK_INSTRUMENT_INPUT_INVALID',
            'Provide between 1 and 100 valid NSE/BSE cash-equity symbols.',
          );
        }

        const result = await marketDataService.resolveCashEquityInstruments(
          parsed.data.items,
        );

        res.status(200).json(createSuccessResponse({
          provider: 'ANGEL_ONE',
          ...result,
        }));
      } catch (error) {
        next(error);
      }
    },
  );
  router.get(
    '/users/me/angelone/market/instruments',
    authGuard,
    readLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const query = typeof req.query.q === 'string' ? req.query.q : '';
        const exchange = typeof req.query.exchange === 'string'
          ? req.query.exchange
          : undefined;
        const rawLimit = typeof req.query.limit === 'string'
          ? Number(req.query.limit)
          : 20;

        if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
          throw new HttpApiError(
            400,
            'ANGELONE_INSTRUMENT_LIMIT_INVALID',
            'Instrument search limit must be between 1 and 100.',
          );
        }

        const result = await marketDataService.searchInstruments({
          query,
          exchange,
          limit: rawLimit,
        });

        res.status(200).json(createSuccessResponse({
          provider: 'ANGEL_ONE',
          ...result,
        }));
      } catch (error) {
        next(error);
      }
    },
  );
  router.get('/users/me/angelone/feed', authGuard, readLimiter, (req: AuthenticatedRequest, res) => {
    res.status(200).json(createSuccessResponse({
      status: feedService.getStatus(req.auth!.userId),
    }));
  });

  router.post('/users/me/angelone/feed/subscribe', authGuard, mutationLimiter, (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = feedSubscriptionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpApiError(400, 'ANGELONE_FEED_INPUT_INVALID', 'Invalid feed subscription request.');
      }

      feedService.subscribe(
        req.auth!.userId,
        parsed.data.mode as AngelOneFeedMode,
        parsed.data.tokenList as AngelOneTokenGroup[],
      );

      res.status(200).json(createSuccessResponse({ subscribed: true }));
    } catch (error) {
      next(error);
    }
  });

  router.post('/users/me/angelone/feed/unsubscribe', authGuard, mutationLimiter, (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = feedSubscriptionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpApiError(400, 'ANGELONE_FEED_INPUT_INVALID', 'Invalid feed unsubscription request.');
      }

      feedService.unsubscribe(
        req.auth!.userId,
        parsed.data.mode as AngelOneFeedMode,
        parsed.data.tokenList as AngelOneTokenGroup[],
      );

      res.status(200).json(createSuccessResponse({ unsubscribed: true }));
    } catch (error) {
      next(error);
    }
  });

  router.get(
    '/users/me/angelone/feed/stream',
    authGuard,
    (req: AuthenticatedRequest, res) => {
      const userId = req.auth!.userId;

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let cleanedUp = false;

      const send = (event: string, payload: unknown) => {
        if (cleanedUp || res.destroyed || res.writableEnded) {
          return;
        }

        try {
          res.write(
            `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`,
          );
        } catch {
          cleanup();
        }
      };

      const onTick = (entry: { userId: string; tick: unknown }) => {
        if (entry.userId === userId) {
          send('tick', entry.tick);
        }
      };

      const onConnected = (entry: { userId: string }) => {
        if (entry.userId === userId) {
          send('status', { status: 'CONNECTED' });
        }
      };

      const onDisconnected = (entry: { userId: string; code: number }) => {
        if (entry.userId === userId) {
          send('status', {
            status: 'DISCONNECTED',
            code: entry.code,
          });
        }
      };

      const onReconnecting = (entry: {
        userId: string;
        attempt: number;
        maxAttempts: number;
        delayMs: number;
      }) => {
        if (entry.userId === userId) {
          send('status', {
            status: 'CONNECTING',
            reconnectAttempt: entry.attempt,
            maxReconnectAttempts: entry.maxAttempts,
            retryInMs: entry.delayMs,
          });
        }
      };

      const onError = (entry: { userId: string; code: string }) => {
        if (entry.userId === userId) {
          send('feed-error', { code: entry.code });
        }
      };

      const onFeedExpired = (entry: { userId: string }) => {
        if (entry.userId === userId) {
          send('status', { status: 'EXPIRED', reason: 'FEED_SESSION_EXPIRED' });
        }
      };

      const onSessionExpired = (entry: { userId: string }) => {
        if (entry.userId === userId) {
          send('status', { status: 'EXPIRED', reason: 'BROKER_SESSION_EXPIRED' });
        }
      };

      const heartbeat = setInterval(() => {
        if (cleanedUp || res.destroyed || res.writableEnded) {
          cleanup();
          return;
        }

        try {
          res.write(': keep-alive\n\n');
        } catch {
          cleanup();
        }
      }, 20_000);

      heartbeat.unref?.();

      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;

        clearInterval(heartbeat);

        feedService.off('tick', onTick);
        feedService.off('connected', onConnected);
        feedService.off('disconnected', onDisconnected);
        feedService.off('reconnecting', onReconnecting);
        feedService.off('feedError', onError);
        feedService.off('expired', onFeedExpired);
        sessionService.off('expired', onSessionExpired);

        res.off('close', cleanup);
        res.off('error', cleanup);
        req.off('aborted', cleanup);
      };

      feedService.on('tick', onTick);
      feedService.on('connected', onConnected);
      feedService.on('disconnected', onDisconnected);
      feedService.on('reconnecting', onReconnecting);
      feedService.on('feedError', onError);
      feedService.on('expired', onFeedExpired);
      sessionService.on('expired', onSessionExpired);

      res.on('close', cleanup);
      res.on('error', cleanup);
      req.on('aborted', cleanup);

      send('status', {
        status: feedService.getStatus(userId),
      });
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
        feedService.disconnect(userId);
        sessionService.logout(userId);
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












