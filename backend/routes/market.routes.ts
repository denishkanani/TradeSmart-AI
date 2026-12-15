/**
 * @fileoverview Verified NSE & BSE Market Data REST API routes (/api/v1/market/* and /api/v1/instruments/*).
 * Enforces input validation, provenance integrity, caching, optional tier depth gating, and honest unavailable states.
 */

import type { ComplianceService } from '../services/compliance/compliance.service';
import { Router, type RequestHandler } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import { HttpApiError } from '../middleware/errorHandler';
import { createSuccessResponse } from '../schemas/common.schema';
import {
  validateBatchSymbolsQuery,
  validateHistoricalQuery,
  validateInstrumentSearchQuery,
  validateQuoteQuery,
} from '../schemas/market.schema';
import type { MarketDataService } from '../services/market_data/marketData.service';
import { EntitlementService } from '../services/subscription/entitlement.service';

export function createMarketDataRouter(
  env: AppEnvConfig,
  marketDataService: MarketDataService,
  authService?: AuthService,
  options: {
  publicMarketLimiter?: RequestHandler;
  historicalMarketLimiter?: RequestHandler;
  complianceService?: ComplianceService;
} = {},
): Router {
  const router = Router();
  const entitlements = new EntitlementService(env);
  const publicLimiter: RequestHandler = options.publicMarketLimiter ?? ((_req, _res, next) => next());
  const historicalLimiter: RequestHandler =
    options.historicalMarketLimiter ?? ((_req, _res, next) => next());
    const commercialMarketDataGate: RequestHandler = (_req, _res, next) => {
    try {
      if (!options.complianceService) {
        if (env.compliance.gateEnabled) {
          throw new HttpApiError(
            503,
            'COMPLIANCE_SERVICE_UNAVAILABLE',
            'Market data compliance verification is unavailable.',
          );
        }

        return next();
      }

      options.complianceService.assertFeatureGateAllowed('COMMERCIAL_MARKET_DATA');
      return next();
    } catch (error) {
      return next(error);
    }
  };

  router.get('/market/overview', publicLimiter, commercialMarketDataGate, async (req, res, next) => {
    try {
      const bypassCache = req.query.refresh === 'true';
      const overview = await marketDataService.getMarketOverview({ bypassCache });
      res.status(200).json(createSuccessResponse(overview));
    } catch (error) {
      next(error);
    }
  });

  router.get('/market/status', (_req, res) => {
    const status = marketDataService.getMarketCalendarStatus();
    res.status(200).json(createSuccessResponse(status));
  });

  router.get('/market/indices', commercialMarketDataGate, async (req, res, next) => {
    try {
      const bypassCache = req.query.refresh === 'true';
      const indices = await marketDataService.getIndices({ bypassCache });
      res.status(200).json(
        createSuccessResponse({
          indices,
          count: indices.length,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.get('/market/quotes', commercialMarketDataGate, async (req, res, next) => {
    try {
      const { requests } = validateBatchSymbolsQuery(req.query.symbols);
      const bypassCache = req.query.refresh === 'true';
      const result = await marketDataService.getBatchQuotes(requests, { bypassCache });
      res.status(200).json(createSuccessResponse(result));
    } catch (error) {
      next(error);
    }
  });

  router.get('/market/quotes/:exchange/:symbol', commercialMarketDataGate, async (req, res, next) => {
    try {
      const { exchange, symbol } = validateQuoteQuery({
        exchange: req.params.exchange,
        symbol: req.params.symbol,
      });
      const bypassCache = req.query.refresh === 'true';
      const quote = await marketDataService.getQuote(exchange, symbol, { bypassCache });
      res.status(200).json(createSuccessResponse({ quote }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/market/history/:exchange/:symbol', historicalLimiter, commercialMarketDataGate, async (req, res, next) => {
    try {
      const params = validateHistoricalQuery({
        exchange: req.params.exchange,
        symbol: req.params.symbol,
        interval: req.query.interval,
        limit: req.query.limit,
        from: req.query.from,
        to: req.query.to,
      });

      // Enforce subscription entitlement for granular 1-minute intraday candles
      if (params.interval === '1m') {
        let effectiveTier: 'FREE' | 'PAID' = 'FREE';
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ') && authService) {
          const token = authHeader.slice('Bearer '.length).trim();
          if (token) {
            try {
              const claims = await authService.verifyAccessToken(token);
              effectiveTier = claims.tier;
            } catch {
              effectiveTier = 'FREE';
            }
          }
        }
        if (!entitlements.hasFeatureAccess(effectiveTier, 'advancedStockCharts')) {
          throw new HttpApiError(
            403,
            'SUBSCRIPTION_TIER_REQUIRED',
            '1-minute intraday historical data depth requires a Paid Intelligence subscription.',
            { requiredFeature: 'advancedStockCharts', interval: params.interval },
          );
        }
      }

      const bypassCache = req.query.refresh === 'true';
      const series = await marketDataService.getHistoricalCandles(
        params.exchange,
        params.symbol,
        params.interval,
        params.limit,
        { from: params.from, to: params.to, bypassCache },
      );

      res.status(200).json(createSuccessResponse({ series }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/market/providers/status', async (_req, res, next) => {
    try {
      const report = await marketDataService.getProviderStatusReport();
      res.status(200).json(createSuccessResponse(report));
    } catch (error) {
      next(error);
    }
  });

  router.get('/instruments', commercialMarketDataGate, async (req, res, next) => {
    try {
      const query = validateInstrumentSearchQuery({
        q: req.query.q,
        query: req.query.query,
        exchange: req.query.exchange,
        page: req.query.page,
        limit: req.query.limit,
      });
      const result = await marketDataService.searchInstruments({
        ...query,
        bypassCache: req.query.refresh === 'true',
      });
      res.status(200).json(createSuccessResponse(result));
    } catch (error) {
      next(error);
    }
  });

  router.get('/instruments/search', commercialMarketDataGate, async (req, res, next) => {
    try {
      const query = validateInstrumentSearchQuery({
        q: req.query.q,
        query: req.query.query,
        exchange: req.query.exchange,
        page: req.query.page,
        limit: req.query.limit,
      });
      const result = await marketDataService.searchInstruments({
        ...query,
        bypassCache: req.query.refresh === 'true',
      });
      res.status(200).json(createSuccessResponse(result));
    } catch (error) {
      next(error);
    }
  });

  router.get('/instruments/:exchange/:symbol', commercialMarketDataGate, async (req, res, next) => {
    try {
      const { exchange, symbol } = validateQuoteQuery({
        exchange: req.params.exchange,
        symbol: req.params.symbol,
      });
      const instrument = await marketDataService.getInstrument(exchange, symbol);
      res.status(200).json(createSuccessResponse({ instrument }));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
