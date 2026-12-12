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
import { errorHandlerMiddleware, HttpApiError } from './middleware/errorHandler';
import { createRateLimiterMiddleware } from './middleware/rateLimiter';
import { requestLoggerMiddleware } from './middleware/requestLogger';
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
import { type RequestWithRawBody } from './routes/notifications.routes';
import { AiIntelligenceService } from './services/ai/ai.service';
import type { AiProvider, NewsProvider } from './services/ai/ai.types';
import { createEmailService } from './services/email/email.service';
import type { EmailServiceContract } from './services/email/email.types';
import type { MarketDataService } from './services/market_data/marketData.service';
import type { VerificationChallengeHookPayload } from './services/notifications/consent.service';
import { NotificationService } from './services/notifications/notification.service';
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
}

export interface BackendContext {
  app: express.Express;
  env: AppEnvConfig;
  marketRegistry: MarketDataProviderRegistry;
  marketCache: MarketDataCacheService;
  marketService: MarketDataService;
  screenerService: ScreenerService;
  aiService: AiIntelligenceService;
  riskService: RiskAnalysisService;
  portfolioIntelligenceService: PortfolioIntelligenceService;
  reportService: ReportService;
  notificationService: NotificationService;
  repository: PersistenceRepository;
  authService: AuthService;
  dbConnection: DatabaseConnection | null;
}

export function createBackendApp(
  envOverrides?: AppEnvConfig,
  deps: BackendDependencies = {},
): BackendContext {
  const env = envOverrides ?? loadEnvConfig();
  const { registry: marketRegistry, cache: marketCache, service: marketService } =
    createMarketDataSubsystem(env, {
      extraProviders: deps.extraMarketProviders,
      registryDeps: deps.marketRegistryDeps,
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
  const portfolioIntelligenceService = new PortfolioIntelligenceService(
    repository,
    marketService,
    aiService,
    env.portfolio.cacheTtlSeconds,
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

  const app = express();

  app.set('trust proxy', 1);
  app.use(securityHeadersMiddleware);
  app.use(requestLoggerMiddleware);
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
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(SECURITY_CONSTANTS.API_PREFIX, createRateLimiterMiddleware(env.rateLimit));
  app.use(
    SECURITY_CONSTANTS.API_PREFIX,
    createApiV1Router(env, marketRegistry, {
      dbConnection,
      repository,
      authService,
      marketDataService: marketService,
      screenerService,
      aiService,
      riskService,
      portfolioIntelligenceService,
      reportService,
      notificationService,
      marketCache,
    }),
  );
  app.use(errorHandlerMiddleware);

  return {
    app,
    env,
    marketRegistry,
    marketCache,
    marketService,
    screenerService,
    aiService,
    riskService,
    portfolioIntelligenceService,
    reportService,
    notificationService,
    repository,
    authService,
    dbConnection,
  };
}
