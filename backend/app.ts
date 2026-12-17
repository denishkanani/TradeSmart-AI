/**
 * @fileoverview Express application factory decoupled from TCP server binding for testability.
 */

import cookieParser from 'cookie-parser';
import express from 'express';
import { AuthService } from './auth/auth.service';
import { loadEnvConfig, type AppEnvConfig } from './config/env';
import { isOriginAllowed, SECURITY_CONSTANTS } from './config/security';
import { createDatabasePool, type DatabaseConnection } from './db/client';
import { PostgresRepository } from './db/postgres.repository';
import type { PersistenceRepository } from './db/repository.types';
import { UnconfiguredRepository } from './db/unconfigured.repository';
import { createErrorHandlerMiddleware, HttpApiError } from './middleware/errorHandler';
import {
  buildPolicyRateLimiters,
  RateLimitTelemetryRecorder,
} from './middleware/rateLimiter';
import { createRequestLoggerMiddleware } from './middleware/requestLogger';
import { securityHeadersMiddleware } from './middleware/securityHeaders';
import type { MarketDataCacheService } from './providers/market_data/cache.service';
import { createMarketDataSubsystem } from './providers/market_data/provider.factory';
import type {
  MarketDataProviderRegistry,
  RegistryDependencies,
} from './providers/market_data/provider.registry';
import type { MarketDataProvider } from './providers/market_data/types';
import type { WhatsAppProvider } from './providers/whatsapp/whatsapp.provider';
import { createApiV1Router } from './routes';
import { shutdownAngelOneRuntime } from './services/angelone/angelone-runtime';
import { AngelOneSessionService } from './services/angelone/angelone-session.service';
import { AngelOneMarketDataService } from './services/angelone/angelone-market-data.service';
import { type RequestWithRawBody } from './routes/notifications.routes';
import { AiIntelligenceService } from './services/ai/ai.service';
import type { AiProvider, NewsProvider } from './services/ai/ai.types';
import { DistributedCacheService } from './services/cache/cache.service';
import type { RedisClientLike } from './services/cache/redis-cache.adapter';
import { ComplianceService } from './services/compliance/compliance.service';
import { createEmailService } from './services/email/email.service';
import type { EmailServiceContract } from './services/email/email.types';
import type { MarketDataService } from './services/market_data/marketData.service';
import type { VerificationChallengeHookPayload } from './services/notifications/consent.service';
import { NotificationService } from './services/notifications/notification.service';
import { MetricsCollector } from './services/observability/metrics.service';
import type { PaymentFetchImpl } from './services/payments/adapters/razorpay.adapter';
import type { PaymentGatewayAdapter } from './services/payments/payment.interface';
import { PaymentGatewayRegistry } from './services/payments/payment.registry';
import { PaymentService } from './services/payments/payment.service';
import { PaymentWebhookService } from './services/payments/payment.webhook.service';
import { PortfolioIntelligenceService } from './services/portfolio/portfolio.intelligence.service';
import { ReportService } from './services/reports/report.service';
import { RiskAnalysisService } from './services/risk/risk.service';
import { ScreenerService } from './services/screener/screener.service';
import type { FundamentalDataProvider } from './services/screener/screener.types';

export interface BackendDependencies {
  repository?: PersistenceRepository;
  emailService?: EmailServiceContract;
  dbConnection?: DatabaseConnection | null;
  extraMarketProviders?: MarketDataProvider[];
  marketRegistryDeps?: RegistryDependencies;
  fundamentalProvider?: FundamentalDataProvider;
  aiProvider?: AiProvider;
  newsProvider?: NewsProvider;
  whatsAppProvider?: WhatsAppProvider;
  onVerificationCodeIssued?: (payload: VerificationChallengeHookPayload) => void;
  redisClientFactory?: (url: string) => RedisClientLike;
  paymentFetchImpl?: PaymentFetchImpl;
  extraPaymentAdapters?: PaymentGatewayAdapter[];
}

export interface BackendContext {
  app: express.Express;
  env: AppEnvConfig;
  distributedCache: DistributedCacheService;
  rateLimitTelemetry: RateLimitTelemetryRecorder;
  metricsCollector: MetricsCollector;
  marketRegistry: MarketDataProviderRegistry;
  marketCache: MarketDataCacheService;
  marketService: MarketDataService;
  screenerService: ScreenerService;
  aiService: AiIntelligenceService;
  riskService: RiskAnalysisService;
  portfolioIntelligenceService: PortfolioIntelligenceService;
  reportService: ReportService;
  notificationService: NotificationService;
  paymentRegistry: PaymentGatewayRegistry;
  paymentService: PaymentService;
  webhookService: PaymentWebhookService;
  complianceService: ComplianceService;
  repository: PersistenceRepository;
  authService: AuthService;
  dbConnection: DatabaseConnection | null;
  shutdown: () => Promise<void>;
}

export function createBackendApp(
  envOverrides?: AppEnvConfig,
  deps: BackendDependencies = {},
): BackendContext {
  const env = envOverrides ?? loadEnvConfig();
  const distributedCache = new DistributedCacheService(env, {
    redisClientFactory: deps.redisClientFactory,
  });
  const rateLimitTelemetry = new RateLimitTelemetryRecorder();
  const metricsCollector = new MetricsCollector();
  const policyLimiters = buildPolicyRateLimiters(
    env.rateLimit,
    distributedCache,
    rateLimitTelemetry,
  );

  const { registry: marketRegistry, cache: marketCache, service: marketService } =
    createMarketDataSubsystem(env, {
      extraProviders: deps.extraMarketProviders,
      registryDeps: deps.marketRegistryDeps,
      distributedCache,
    });
  const screenerService = new ScreenerService(env, marketService, deps.fundamentalProvider);

  const dbConnection =
    deps.dbConnection !== undefined
      ? deps.dbConnection
      : deps.repository
        ? null
        : createDatabasePool(env);
  const repository: PersistenceRepository =
    deps.repository ??
    (dbConnection ? new PostgresRepository(dbConnection.db) : new UnconfiguredRepository());
  const emailService = deps.emailService ?? createEmailService(env);
  const authService = new AuthService(env, repository, emailService);
  const aiService = new AiIntelligenceService(env, marketService, screenerService, repository, {
    aiProvider: deps.aiProvider,
    newsProvider: deps.newsProvider,
  });
  const riskService = new RiskAnalysisService(env, marketService, repository, aiService);
  const angelOneSessionService = new AngelOneSessionService(env);
  const angelOneMarketDataService = new AngelOneMarketDataService(
    env,
    angelOneSessionService,
  );
  const portfolioIntelligenceService = new PortfolioIntelligenceService(
    repository,
    marketService,
    aiService,
    env.portfolio.cacheTtlSeconds,
    angelOneMarketDataService,
    angelOneSessionService,
    env.nodeEnv === 'test',
  );
  const notificationService = new NotificationService(env, repository, {
    whatsAppProvider: deps.whatsAppProvider,
    onVerificationCodeIssued: deps.onVerificationCodeIssued,
  });
  const reportService = new ReportService(
    env,
    repository,
    marketService,
    screenerService,
    aiService,
    riskService,
  );
  reportService.setNotificationBridge(notificationService);

  const complianceService = new ComplianceService(env, repository);
  const paymentRegistry = new PaymentGatewayRegistry(env, {
    fetchImpl: deps.paymentFetchImpl,
    extraAdapters: deps.extraPaymentAdapters,
  });
  const paymentService = new PaymentService(
    env,
    repository,
    paymentRegistry,
    complianceService,
  );
  const webhookService = new PaymentWebhookService(repository, paymentRegistry, paymentService);

  const app = express();

  app.set('trust proxy', env.nodeEnv === 'production' ? 1 : false);
  app.use(securityHeadersMiddleware);
  app.use(createRequestLoggerMiddleware(metricsCollector));
  app.use(cookieParser());
  app.use(
    express.json({
      limit: SECURITY_CONSTANTS.JSON_BODY_LIMIT,
      verify: (req, _res, buf) => {
        (req as RequestWithRawBody).rawBody = buf;
      },
    }),
  );

  // Scoped CORS check for API routes (supports credentials for HttpOnly refresh cookies without wildcard *)
  app.use(SECURITY_CONSTANTS.API_PREFIX, (req, res, next) => {
    const origin = req.headers.origin;
    const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
    if (!isOriginAllowed(origin, env.corsAllowedOrigins, hostHeader)) {
      next(new HttpApiError(403, 'CORS_ORIGIN_FORBIDDEN', 'Origin is not allowed by CORS policy.'));
      return;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type,Authorization,X-Requested-With,X-Razorpay-Signature,X-Razorpay-Event-Id,x-webhook-signature,x-webhook-timestamp',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(SECURITY_CONSTANTS.API_PREFIX, (req, res, next) => {
    if (
      req.path.startsWith('/webhooks/') ||
      req.path === '/auth/login' ||
      req.path === '/auth/register' ||
      req.path === '/auth/refresh' ||
      req.path === '/auth/forgot-password' ||
      req.path === '/auth/reset-password' ||
      req.path === '/auth/verify-email'
    ) {
      next();
      return;
    }
    void policyLimiters.default(req, res, next);
  });

  app.use(
    SECURITY_CONSTANTS.API_PREFIX,
    createApiV1Router(env, marketRegistry, {
      dbConnection,
      repository,
      authService,
      marketDataService: marketService,
      angelOneSessionService,
      angelOneMarketDataService,
      screenerService,
      aiService,
      riskService,
      portfolioIntelligenceService,
      reportService,
      notificationService,
      marketCache,
      distributedCache,
      rateLimitTelemetry,
      metricsCollector,
      paymentRegistry,
      paymentService,
      webhookService,
      complianceService,
      policyLimiters,
    }),
  );
  app.use(createErrorHandlerMiddleware(metricsCollector));

  const shutdown = async () => {
    shutdownAngelOneRuntime();
    reportService.stopScheduler();
    await distributedCache.shutdown();
    if (dbConnection?.pool) {
      await dbConnection.pool.end().catch(() => undefined);
    }
  };

  return {
    app,
    env,
    distributedCache,
    rateLimitTelemetry,
    metricsCollector,
    marketRegistry,
    marketCache,
    marketService,
    screenerService,
    aiService,
    riskService,
    portfolioIntelligenceService,
    reportService,
    notificationService,
    paymentRegistry,
    paymentService,
    webhookService,
    complianceService,
    repository,
    authService,
    dbConnection,
    shutdown,
  };
}


