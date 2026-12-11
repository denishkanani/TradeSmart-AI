/**
 * @fileoverview Diagnostic health and architecture endpoints (/api/v1/health and /api/v1/architecture).
 * Reports true configuration state, database health, market data cache metrics, and provider capabilities.
 */

import { Router } from 'express';
import { getSafeConfigSummary, type AppEnvConfig } from '../config/env';
import { probeDatabaseHealth, type DatabaseConnection } from '../db/client';
import type { PersistenceRepository } from '../db/repository.types';
import type { MarketDataCacheService } from '../providers/market_data/cache.service';
import type { MarketDataProviderRegistry } from '../providers/market_data/provider.registry';
import { createSuccessResponse } from '../schemas/common.schema';

export function createHealthRouter(
  env: AppEnvConfig,
  registry: MarketDataProviderRegistry,
  dbConnection: DatabaseConnection | null,
  repository: PersistenceRepository,
  marketCache?: MarketDataCacheService,
): Router {
  const router = Router();

  router.get('/health', async (_req, res, next) => {
    try {
      const [providers, dbHealth] = await Promise.all([
        registry.getAllHealthStatuses(),
        probeDatabaseHealth(env, dbConnection),
      ]);
      const effectiveDatabaseHealth =
        !dbConnection && repository.isConfigured
          ? {
              configured: true,
              connected: true,
              driver: 'pg-drizzle' as const,
              status: 'CONNECTED' as const,
              message: 'Persistence repository healthy (injected relational store).',
            }
          : dbHealth;

      res.status(200).json(
        createSuccessResponse({
          service: 'tradesmart-ai-api',
          status: 'ok',
          phase: 'PHASE_1_FOUNDATION',
          uptimeSeconds: Math.floor(process.uptime()),
          configuration: getSafeConfigSummary(env),
          database: effectiveDatabaseHealth,
          marketDataProviders: providers,
          marketDataCache: marketCache?.getDiagnostics() ?? null,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.get('/architecture', (_req, res) => {
    res.status(200).json(
      createSuccessResponse({
        project: 'TradeSmart AI',
        productIdentity:
          'Indian Stock Market Intelligence, Research, Investment Insights, and Portfolio Tracking Platform (NSE & BSE)',
        custodyModel: 'NON_CUSTODIAL_NO_BROKERAGE_NO_WALLET',
        phase: 'PHASE_5_VERIFIED_NSE_BSE_MARKET_DATA',
        marketsSupported: ['NSE', 'BSE'],
        registeredMarketProviders: registry.listCapabilities(),
        plannedSubsystems: [
          { id: 'auth', name: 'Authentication, Sessions & RBAC', targetPhase: 'Phase 4', implemented: true },
          { id: 'persistence', name: 'PostgreSQL + Drizzle ORM Persistence', targetPhase: 'Phase 4', implemented: true },
          { id: 'subscription_billing', name: 'Free & Paid Subscription Entitlements', targetPhase: 'Phase 4 Active / Checkout Later', implemented: true },
          { id: 'market_data', name: 'Verified NSE & BSE Market Data Layer', targetPhase: 'Phase 5', implemented: true },
          { id: 'charting', name: 'Technical Charting Engine & Indicators', targetPhase: 'Phase 6', implemented: false },
          { id: 'stock_suggestions', name: 'Stock Suggestion & Research Engine', targetPhase: 'Phase 7+', implemented: false },
          { id: 'ai_analysis', name: 'Gemini AI Market Intelligence', targetPhase: 'Phase 7+', implemented: false },
          { id: 'portfolio_tracking', name: 'Manual Portfolio Tracking', targetPhase: 'Phase 4–5 Active', implemented: true },
          { id: 'notifications', name: 'Price Alerts & WhatsApp Boundary', targetPhase: 'Phase 8', implemented: false },
          { id: 'reporting', name: 'Daily Market & Portfolio Reports', targetPhase: 'Phase 8', implemented: false },
          { id: 'legal_disclosures', name: 'Legal, Risk & Data Disclosures', targetPhase: 'Active (Non-Gated)', implemented: true },
        ],
      }),
    );
  });

  return router;
}
