import type { AngelOneMarketDataService } from '../services/angelone/angelone-market-data.service';
import type { AngelOneSessionService } from '../services/angelone/angelone-session.service';
/**
 * @fileoverview Versioned API v1 router registry.
 */

import { createAngelOneRouter } from './angelone.routes';
import { Router, type RequestHandler } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { DatabaseConnection } from '../db/client';
import type { PersistenceRepository } from '../db/repository.types';
import type { RateLimitTelemetryRecorder } from '../middleware/rateLimiter';
import type { RequestWithId } from '../middleware/requestLogger';
import type { MarketDataCacheService } from '../providers/market_data/cache.service';
import type { MarketDataProviderRegistry } from '../providers/market_data/provider.registry';
import { createErrorResponse } from '../schemas/common.schema';
import type { AiIntelligenceService } from '../services/ai/ai.service';
import type { DistributedCacheService } from '../services/cache/cache.service';
import type { ComplianceService } from '../services/compliance/compliance.service';
import type { MarketDataService } from '../services/market_data/marketData.service';
import type { NotificationService } from '../services/notifications/notification.service';
import type { MetricsCollector } from '../services/observability/metrics.service';
import type { PaymentGatewayRegistry } from '../services/payments/payment.registry';
import type { PaymentService } from '../services/payments/payment.service';
import type { PaymentWebhookService } from '../services/payments/payment.webhook.service';
import type { PortfolioIntelligenceService } from '../services/portfolio/portfolio.intelligence.service';
import type { ReportService } from '../services/reports/report.service';
import type { RiskAnalysisService } from '../services/risk/risk.service';
import type { ScreenerService } from '../services/screener/screener.service';
import { createAdminRouter } from './admin.routes';
import { createAiRouter } from './ai.routes';
import { createAuthRouter } from './auth.routes';
import { createHealthRouter } from './health.routes';
import { createIntelligenceRouter } from './intelligence.routes';
import { createMarketDataRouter } from './market.routes';
import { createNotificationsRouter } from './notifications.routes';
import { createPortfolioRouter } from './portfolio.routes';
import { createReportsRouter } from './reports.routes';
import { createRiskRouter } from './risk.routes';
import { createScreenerRouter } from './screener.routes';
import { createSubscriptionRouter } from './subscription.routes';
import { createUserRouter } from './user.routes';
import { createWatchlistRouter } from './watchlist.routes';

export function createApiV1Router(
  env: AppEnvConfig,
  registry: MarketDataProviderRegistry,
  deps: {
    dbConnection: DatabaseConnection | null;
    repository: PersistenceRepository;
    authService: AuthService;
    marketDataService: MarketDataService;
    angelOneSessionService?: AngelOneSessionService;
    angelOneMarketDataService?: AngelOneMarketDataService;
    screenerService: ScreenerService;
    aiService: AiIntelligenceService;
    riskService: RiskAnalysisService;
    portfolioIntelligenceService?: PortfolioIntelligenceService;
    reportService?: ReportService;
    notificationService?: NotificationService;
    marketCache?: MarketDataCacheService;
    distributedCache?: DistributedCacheService;
    rateLimitTelemetry?: RateLimitTelemetryRecorder;
    metricsCollector?: MetricsCollector;
    paymentRegistry?: PaymentGatewayRegistry;
    paymentService?: PaymentService;
    webhookService?: PaymentWebhookService;
    complianceService?: ComplianceService;
    policyLimiters?: {
      publicMarketData: RequestHandler;
      historicalMarketData: RequestHandler;
      paymentCheckout: RequestHandler;
      paymentWebhook: RequestHandler;
      angelOneLogin: RequestHandler;
      admin: RequestHandler;
    };
  },
): Router {
  const router = Router();

  router.use(
    '/',
    createHealthRouter(env, registry, deps.dbConnection, deps.repository, deps.marketCache, {
      distributedCache: deps.distributedCache,
      paymentRegistry: deps.paymentRegistry,
      complianceService: deps.complianceService,
      metricsCollector: deps.metricsCollector,
    }),
  );
  router.use(
    '/',
    createMarketDataRouter(env, deps.marketDataService, deps.authService, {
      publicMarketLimiter: deps.policyLimiters?.publicMarketData,
      historicalMarketLimiter: deps.policyLimiters?.historicalMarketData,
      complianceService: deps.complianceService,
}),
  );
  router.use(
    '/',
    createSubscriptionRouter(env, deps.authService, deps.repository, {
      paymentService: deps.paymentService,
      webhookService: deps.webhookService,
      complianceService: deps.complianceService,
      distributedCache: deps.distributedCache,
      metricsCollector: deps.metricsCollector,
      checkoutRateLimiter: deps.policyLimiters?.paymentCheckout,
      webhookRateLimiter: deps.policyLimiters?.paymentWebhook,
    }),
  );
  router.use(
    '/',
    createAuthRouter(env, deps.authService, deps.repository, {
      distributedCache: deps.distributedCache,
      rateLimitTelemetry: deps.rateLimitTelemetry,
    }),
  );
  router.use(
    '/',
    createUserRouter(deps.authService, deps.repository, {
      complianceService: deps.complianceService,
      env,
    }),
  );
  router.use(
  '/',
  createAngelOneRouter(
    env,
    deps.authService,
    deps.repository,
    {
      distributedCache: deps.distributedCache,
      rateLimitTelemetry: deps.rateLimitTelemetry,
      angelOneLoginRateLimiter: deps.policyLimiters?.angelOneLogin,
      sessionService: deps.angelOneSessionService,
      marketDataService: deps.angelOneMarketDataService,
    },
  ),
);
  router.use(
    '/',
    createWatchlistRouter(
      env,
      deps.authService,
      deps.repository,
      deps.marketDataService,
      deps.screenerService,
    ),
  );
  router.use(
    '/',
    createScreenerRouter(env, deps.authService, deps.repository, deps.screenerService),
  );
  router.use(
    '/',
    createAiRouter(env, deps.authService, deps.repository, deps.aiService, {
      complianceService: deps.complianceService,
      distributedCache: deps.distributedCache,
      rateLimitTelemetry: deps.rateLimitTelemetry,
    }),
  );
  router.use(
    '/',
    createIntelligenceRouter(env, deps.authService, deps.aiService, {
      complianceService: deps.complianceService,
      distributedCache: deps.distributedCache,
      rateLimitTelemetry: deps.rateLimitTelemetry,
    }),
  );
  router.use('/', createRiskRouter(env, deps.authService, deps.repository, deps.riskService));
  router.use(
    '/',
    createPortfolioRouter(
      env,
      deps.authService,
      deps.repository,
      deps.marketDataService,
      deps.portfolioIntelligenceService,
      deps.notificationService,
    ),
  );
  if (deps.reportService) {
    router.use('/', createReportsRouter(env, deps.authService, deps.reportService));
  }
  if (deps.notificationService) {
    router.use('/', createNotificationsRouter(env, deps.authService, deps.notificationService));
  }
  router.use(
    '/',
    createAdminRouter(deps.authService, deps.repository, {
      distributedCache: deps.distributedCache,
      rateLimitTelemetry: deps.rateLimitTelemetry,
      metricsCollector: deps.metricsCollector,
      paymentRegistry: deps.paymentRegistry,
      paymentService: deps.paymentService,
      webhookService: deps.webhookService,
      complianceService: deps.complianceService,
      adminRateLimiter: deps.policyLimiters?.admin,
    }),
  );

  // Explicit 404 JSON envelope for unknown /api/v1/* endpoints
  router.use((req: RequestWithId, res) => {
    res.status(404).json(
      createErrorResponse(
        'API_ENDPOINT_NOT_FOUND',
        `Endpoint ${req.method} ${req.originalUrl} does not exist.`,
        req.requestId,
      ),
    );
  });

  return router;
}

