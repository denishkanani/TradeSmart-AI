/**
 * @fileoverview Versioned API v1 router registry.
 */

import { Router } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { DatabaseConnection } from '../db/client';
import type { PersistenceRepository } from '../db/repository.types';
import type { MarketDataCacheService } from '../providers/market_data/cache.service';
import type { MarketDataProviderRegistry } from '../providers/market_data/provider.registry';
import { createErrorResponse } from '../schemas/common.schema';
import type { RequestWithId } from '../middleware/requestLogger';
import type { MarketDataService } from '../services/market_data/marketData.service';
import { createAdminRouter } from './admin.routes';
import { createAuthRouter } from './auth.routes';
import { createHealthRouter } from './health.routes';
import { createMarketDataRouter } from './market.routes';
import { createPortfolioRouter } from './portfolio.routes';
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
    marketCache?: MarketDataCacheService;
  },
): Router {
  const router = Router();

  router.use('/', createHealthRouter(env, registry, deps.dbConnection, deps.repository, deps.marketCache));
  router.use('/', createMarketDataRouter(env, deps.marketDataService, deps.authService));
  router.use('/', createSubscriptionRouter(env, deps.authService, deps.repository));
  router.use('/', createAuthRouter(env, deps.authService, deps.repository));
  router.use('/', createUserRouter(deps.authService, deps.repository));
  router.use('/', createWatchlistRouter(env, deps.authService, deps.repository, deps.marketDataService));
  router.use('/', createPortfolioRouter(env, deps.authService, deps.repository, deps.marketDataService));
  router.use('/', createAdminRouter(deps.authService, deps.repository));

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
