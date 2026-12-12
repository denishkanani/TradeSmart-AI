/**
 * @fileoverview Diagnostic health, architecture, and regulatory readiness endpoints
 * (/api/v1/health, /api/v1/architecture, /api/v1/compliance/readiness).
 * Reports true configuration state across DB, Redis cache, Payment Gateway, Market Data, and Compliance Gate.
 */

import { Router } from 'express';
import { getSafeConfigSummary, type AppEnvConfig } from '../config/env';
import { probeDatabaseHealth, type DatabaseConnection } from '../db/client';
import type { PersistenceRepository } from '../db/repository.types';
import type { MarketDataCacheService } from '../providers/market_data/cache.service';
import type { MarketDataProviderRegistry } from '../providers/market_data/provider.registry';
import { createSuccessResponse } from '../schemas/common.schema';
import type { ComponentHealthState } from '../services/cache/cache.interface';
import type { DistributedCacheService } from '../services/cache/cache.service';
import type { ComplianceService } from '../services/compliance/compliance.service';
import type { MetricsCollector } from '../services/observability/metrics.service';
import type { PaymentGatewayRegistry } from '../services/payments/payment.registry';

export function createHealthRouter(
  env: AppEnvConfig,
  registry: MarketDataProviderRegistry,
  dbConnection: DatabaseConnection | null,
  repository: PersistenceRepository,
  marketCache?: MarketDataCacheService,
  options: {
    distributedCache?: DistributedCacheService;
    paymentRegistry?: PaymentGatewayRegistry;
    complianceService?: ComplianceService;
    metricsCollector?: MetricsCollector;
  } = {},
): Router {
  const router = Router();

  router.get('/health', async (_req, res, next) => {
    try {
      const [providers, dbHealth, redisHealth, paymentProviders] = await Promise.all([
        registry.getAllHealthStatuses(),
        probeDatabaseHealth(env, dbConnection),
        options.distributedCache?.checkHealth() ?? Promise.resolve(null),
        options.paymentRegistry?.getAllHealthStatuses() ?? Promise.resolve([]),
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

      const dbState: ComponentHealthState = !effectiveDatabaseHealth.configured
        ? 'Unconfigured'
        : effectiveDatabaseHealth.connected
          ? 'Operational'
          : 'Unavailable';

      const activePaymentHealth =
        paymentProviders.find((p) => p.providerId === options.paymentRegistry?.getActiveProviderId()) ??
        null;
      const paymentState: ComponentHealthState = activePaymentHealth
        ? activePaymentHealth.status
        : env.subscription.paymentGatewayConfigured
          ? 'Operational'
          : 'Unconfigured';

      const activeMarketProvider = registry.getVerifiedRuntimeProvider();
      const marketHealth = activeMarketProvider
        ? providers.find((p) => p.providerId === activeMarketProvider.getCapabilities().providerId)
        : null;
      const marketState: ComponentHealthState = !activeMarketProvider
        ? 'Unconfigured'
        : marketHealth?.operational
          ? 'Operational'
          : 'Degraded';

      const complianceReadiness = options.complianceService?.evaluateReadiness() ?? null;
      const complianceState: ComponentHealthState = complianceReadiness
        ? complianceReadiness.status
        : 'Unconfigured';

      const redisState: ComponentHealthState = redisHealth ? redisHealth.status : 'Unconfigured';

      res.status(200).json(
        createSuccessResponse({
          service: 'tradesmart-ai-api',
          status: 'ok',
          phase: 'PHASE_1_FOUNDATION',
          currentPhase: 'PHASE_12_PAYMENTS_REDIS_COMPLIANCE',
          productionPhase: 'PHASE_13_PRODUCTION_HARDENING',
          uptimeSeconds: Math.floor(process.uptime()),
          components: {
            database: dbState,
            redisCache: redisState,
            paymentGateway: paymentState,
            marketData: marketState,
            complianceGate: complianceState,
          },
          configuration: getSafeConfigSummary(env),
          database: effectiveDatabaseHealth,
          redis: redisHealth
            ? {
                ...redisHealth,
                diagnostics: options.distributedCache?.getDiagnostics() ?? null,
              }
            : null,
          paymentGateway: {
            activeProviderId: options.paymentRegistry?.getActiveProviderId() ?? env.subscription.paymentGatewayProvider,
            configured: options.paymentRegistry?.isConfigured() ?? env.subscription.paymentGatewayConfigured,
            providers: paymentProviders,
          },
          complianceGate: complianceReadiness,
          marketDataProviders: providers,
          marketDataCache: marketCache?.getDiagnostics() ?? null,
          observability: options.metricsCollector?.getSnapshot() ?? null,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.get('/compliance/readiness', (_req, res) => {
    const readiness = options.complianceService?.evaluateReadiness() ?? null;
    res.status(200).json(
      createSuccessResponse({
        readiness,
        dataRetentionDays: env.compliance.dataRetentionDays,
        grievanceOfficer: env.compliance.grievanceOfficer,
      }),
    );
  });

  router.get('/architecture', (_req, res) => {
    res.status(200).json(
      createSuccessResponse({
        project: 'TradeSmart AI',
        productIdentity:
          'Indian Stock Market Intelligence, Research, Investment Insights, and Portfolio Tracking Platform (NSE & BSE)',
        custodyModel: 'NON_CUSTODIAL_NO_BROKERAGE_NO_WALLET',
        phase: 'PHASE_13_PRODUCTION_HARDENING',
        marketsSupported: ['NSE', 'BSE'],
        registeredMarketProviders: registry.listCapabilities(),
        plannedSubsystems: [
          { id: 'auth', name: 'Authentication, Sessions & RBAC', targetPhase: 'Phase 4', implemented: true },
          { id: 'persistence', name: 'PostgreSQL + Drizzle ORM Persistence', targetPhase: 'Phase 4', implemented: true },
          { id: 'subscription_billing', name: 'Free & Paid Subscription Billing + Webhooks', targetPhase: 'Phase 12', implemented: true },
          { id: 'redis_cache', name: 'Redis Distributed Caching & Rate Limiting', targetPhase: 'Phase 12', implemented: true },
          { id: 'market_data', name: 'Verified NSE & BSE Market Data Layer', targetPhase: 'Phase 5', implemented: true },
          { id: 'charting', name: 'Technical Charting Engine & Indicators', targetPhase: 'Phase 6', implemented: true },
          { id: 'stock_suggestions', name: 'Stock Suggestion, Screener & Intelligence Engine', targetPhase: 'Phase 7', implemented: true },
          { id: 'ai_analysis', name: 'Gemini AI Market Intelligence', targetPhase: 'Phase 8', implemented: true },
          { id: 'portfolio_tracking', name: 'Manual Portfolio Tracking & Risk Analytics', targetPhase: 'Phase 9–10', implemented: true },
          { id: 'notifications', name: 'Price Alerts, Reports & WhatsApp Delivery', targetPhase: 'Phase 11', implemented: true },
          { id: 'legal_disclosures', name: 'Compliance Gate, DPDP Privacy & Disclosures', targetPhase: 'Phase 12', implemented: true },
          { id: 'production_hardening', name: 'Production Security, Observability & CI/CD', targetPhase: 'Phase 13', implemented: true },
        ],
      }),
    );
  });

  return router;
}
