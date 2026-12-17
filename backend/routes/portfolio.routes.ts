/**
 * @fileoverview Authenticated Manual Portfolio Intelligence, Holdings, Non-Executable
 * Transaction Ledger, Performance Analytics, Benchmark Comparison, Informational Alerts,
 * and AI Portfolio Explanation REST API routes (Phases 4 + 10).
 *
 * Strictly non-custodial: tracks user-entered holdings and historical records only.
 * Never executes trades, never holds funds, never fabricates prices or benchmarks.
 */

import { Router } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import { RepositoryError, type PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createRateLimiterMiddleware } from '../middleware/rateLimiter';
import { createSuccessResponse } from '../schemas/common.schema';
import {
  parseCreateHoldingBody,
  parseLabelName,
  parseUpdateHoldingBody,
} from '../schemas/phase4.schema';
import {
  assertSafePortfolioPayload,
  parseCreatePortfolioAlertRuleBody,
  parseCreatePortfolioTransactionBody,
  parseHoldingTags,
  parsePortfolioAiExplanationBody,
  parsePortfolioAnalyticsPeriod,
  parsePortfolioBenchmarkCode,
  parsePortfolioDescription,
  parseUpdatePortfolioAlertRuleBody,
  parseUpdatePortfolioTransactionBody,
} from '../schemas/portfolio.schema';
import type { PortfolioTransactionType } from '../models/entities';
import { AiServiceError } from '../services/ai/ai.errors';
import type { MarketDataService } from '../services/market_data/marketData.service';
import type { NotificationService } from '../services/notifications/notification.service';
import { calculatePortfolioTrackingSummary } from '../services/portfolio/portfolio.calculator';
import type { PortfolioIntelligenceService } from '../services/portfolio/portfolio.intelligence.service';
import { MANDATORY_PORTFOLIO_DISCLAIMER } from '../services/portfolio/portfolio.intelligence.types';
import { replayPortfolioLedger } from '../services/portfolio/portfolio.ledger';
import { EntitlementService } from '../services/subscription/entitlement.service';

const MANUAL_TRACKING_NOTICE =
  'Manual Portfolio Tracking — No trading, no brokerage execution, and no fund custody.';

const PAID_ONLY_PERIODS = new Set(['6M', '1Y', 'ALL']);

export function createPortfolioRouter(
  env: AppEnvConfig,
  authService: AuthService,
  repository: PersistenceRepository,
  marketDataService?: MarketDataService,
  portfolioIntelligence?: PortfolioIntelligenceService,
  notificationService?: NotificationService,
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const entitlements = new EntitlementService(env);

  const computeRateLimiter = createRateLimiterMiddleware({
    windowMs: env.rateLimit.windowMs,
    maxRequests: Math.min(env.rateLimit.maxRequests, 60),
  });

  async function requireOwnedPortfolio(portfolioId: string, userId: string) {
    const portfolio = await repository.getPortfolioById(portfolioId);
    if (!portfolio) {
      throw new HttpApiError(404, 'PORTFOLIO_NOT_FOUND', 'Portfolio tracker does not exist.');
    }
    if (portfolio.userId !== userId) {
      throw new HttpApiError(
        403,
        'FORBIDDEN_RESOURCE_OWNERSHIP',
        'You do not have permission to access this portfolio tracker.',
      );
    }
    return portfolio;
  }

  function requireIntelligenceService(): PortfolioIntelligenceService {
    if (!portfolioIntelligence) {
      throw new HttpApiError(
        503,
        'PORTFOLIO_INTELLIGENCE_UNAVAILABLE',
        'Portfolio intelligence service is not initialized.',
      );
    }
    return portfolioIntelligence;
  }

  async function resolveHoldingPrices(
    holdings: Array<{ exchange: 'NSE' | 'BSE'; symbol: string }>,
    userId: string,
  ) {
    if (!portfolioIntelligence || holdings.length === 0) {
      return {
        feedConfigured: false,
        feedMode: 'UNCONFIGURED' as const,
        providerName: null,
        lastUpdatedAt: null,
        staleWarning: null,
        message: 'Angel One portfolio market data is unavailable.',
        quotesByKey: {},
        pricesByKey: {} as Record<string, number | undefined>,
      };
    }

    return portfolioIntelligence.getPortfolioHoldingQuoteFeed(
      holdings,
      userId,
    );
  }
  // Portfolio CRUD
  // ---------------------------------------------------------------------------

  router.get('/portfolios', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const portfolios = await repository.listUserPortfolios(req.auth!.userId);
      const limits = entitlements.getPlan(req.auth!.tier).limits;
      const quota = entitlements.checkQuota(req.auth!.tier, 'trackedPortfolios', portfolios.length);

      const holdingsPerPortfolio = await Promise.all(
        portfolios.map((p) => repository.listPortfolioHoldings(p.id)),
      );
      const allHoldings = holdingsPerPortfolio.flat();
      const feed = await resolveHoldingPrices(allHoldings, req.auth!.userId);

      const enriched = portfolios.map((p, idx) => {
        const holdings = holdingsPerPortfolio[idx];
        const summary = calculatePortfolioTrackingSummary(p.id, holdings, feed.pricesByKey);
        return {
          ...p,
          holdingsCount: holdings.length,
          summary,
        };
      });

      res.status(200).json(
        createSuccessResponse({
          trackingPolicy: MANUAL_TRACKING_NOTICE,
          portfolios: enriched,
          feedStatus: {
            configured: feed.feedConfigured,
            feedMode: feed.feedMode,
            providerName: feed.providerName,
            lastUpdatedAt: feed.lastUpdatedAt,
            staleWarning: feed.staleWarning,
            message: feed.message,
          },
          quota: {
            tier: req.auth!.tier,
            maxTrackedPortfolios: quota.limit,
            remainingPortfolios: quota.remaining,
            maxHoldingsPerPortfolio: limits.maxHoldingsPerPortfolio,
            maxTransactionsPerPortfolio: limits.maxTransactionsPerPortfolio,
            maxPortfolioAlerts: limits.maxPortfolioAlerts,
            benchmarkComparisonEnabled: entitlements.hasFeatureAccess(
              req.auth!.tier,
              'benchmarkComparison',
            ),
            advancedPortfolioAnalyticsEnabled: entitlements.hasFeatureAccess(
              req.auth!.tier,
              'advancedPortfolioAnalytics',
            ),
          },
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/portfolios', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = assertSafePortfolioPayload(req.body);
      const name = parseLabelName(body.name, 'Portfolio name');
      const description = parsePortfolioDescription(body.description);
      const existingCount = await repository.countUserPortfolios(req.auth!.userId);
      const quota = entitlements.checkQuota(req.auth!.tier, 'trackedPortfolios', existingCount);

      if (!quota.allowed) {
        throw new HttpApiError(
          403,
          'SUBSCRIPTION_QUOTA_EXCEEDED',
          `Your ${req.auth!.tier} tier allows up to ${quota.limit} tracked portfolio(s).`,
          { resource: 'trackedPortfolios', limit: quota.limit, currentUsage: existingCount },
        );
      }

      const created = await repository.createPortfolio(req.auth!.userId, name, description);
      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'PORTFOLIO_CREATED',
        resourceType: 'PORTFOLIO_TRACKER',
        resourceId: created.id,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: { name, hasDescription: description.length > 0 },
      });

      res.status(201).json(
        createSuccessResponse({
          portfolio: created,
          trackingPolicy: MANUAL_TRACKING_NOTICE,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.get('/portfolios/:portfolioId', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
      const holdings = await repository.listPortfolioHoldings(portfolio.id);
      const feed = await resolveHoldingPrices(holdings, req.auth!.userId);
      const summary = calculatePortfolioTrackingSummary(portfolio.id, holdings, feed.pricesByKey);

      const valuationReason = !feed.feedConfigured
        ? 'Live NSE/BSE price valuation is unavailable until verified exchange feeds are integrated. Estimated market values remain null.'
        : summary.valuationComplete
          ? `Portfolio valued using verified ${feed.feedMode} quotes from ${feed.providerName}.`
          : holdings.length === 0
            ? 'Add manual holdings to view valuation and allocation breakdown.'
            : 'Some holdings have unavailable market quotes; aggregate estimated market value remains null.';

      res.status(200).json(
        createSuccessResponse({
          portfolio,
          holdings,
          summary,
          quotes: feed.quotesByKey,
          trackingPolicy: MANUAL_TRACKING_NOTICE,
          liveValuationStatus: {
            available: summary.valuationComplete,
            feedConfigured: feed.feedConfigured,
            feedMode: feed.feedMode,
            providerName: feed.providerName,
            lastUpdatedAt: feed.lastUpdatedAt,
            staleWarning: feed.staleWarning,
            reason: valuationReason,
          },
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.patch('/portfolios/:portfolioId', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const existing = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
      const body = assertSafePortfolioPayload(req.body);
      const name =
        body.name !== undefined ? parseLabelName(body.name, 'Portfolio name') : existing.name;
      const description =
        body.description !== undefined ? parsePortfolioDescription(body.description) : undefined;
      const updated = await repository.renamePortfolio(
        req.params.portfolioId,
        req.auth!.userId,
        name,
        description,
      );
      if (!updated) {
        throw new HttpApiError(404, 'PORTFOLIO_NOT_FOUND', 'Portfolio tracker does not exist.');
      }

      portfolioIntelligence?.invalidatePortfolioCache(existing.id);

      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'PORTFOLIO_UPDATED',
        resourceType: 'PORTFOLIO_TRACKER',
        resourceId: updated.id,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: { name: updated.name },
      });

      res.status(200).json(createSuccessResponse({ portfolio: updated }));
    } catch (error) {
      next(error);
    }
  });

  router.delete('/portfolios/:portfolioId', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
      await repository.deletePortfolio(req.params.portfolioId, req.auth!.userId);
      portfolioIntelligence?.invalidatePortfolioCache(req.params.portfolioId);
      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'PORTFOLIO_DELETED',
        resourceType: 'PORTFOLIO_TRACKER',
        resourceId: req.params.portfolioId,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: {},
      });

      res.status(200).json(
        createSuccessResponse({
          deleted: true,
          portfolioId: req.params.portfolioId,
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  // ---------------------------------------------------------------------------
  // Tracked Holdings CRUD
  // ---------------------------------------------------------------------------

  router.get(
    '/portfolios/:portfolioId/holdings',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const holdings = await repository.listPortfolioHoldings(portfolio.id);
        const feed = await resolveHoldingPrices(holdings, req.auth!.userId);
        const summary = calculatePortfolioTrackingSummary(portfolio.id, holdings, feed.pricesByKey);

        res.status(200).json(
          createSuccessResponse({
            portfolioId: portfolio.id,
            holdings,
            summary,
            quotes: feed.quotesByKey,
            trackingPolicy: MANUAL_TRACKING_NOTICE,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/portfolios/:portfolioId/holdings',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const body = assertSafePortfolioPayload(req.body);
        const input = parseCreateHoldingBody(body);
        const tags = parseHoldingTags(body.tags);

        const existingCount = await repository.countPortfolioHoldings(portfolio.id);
        const quota = entitlements.checkQuota(req.auth!.tier, 'holdingsPerPortfolio', existingCount);
        if (!quota.allowed) {
          throw new HttpApiError(
            403,
            'SUBSCRIPTION_QUOTA_EXCEEDED',
            `Your ${req.auth!.tier} tier allows up to ${quota.limit} holdings per tracked portfolio.`,
            { resource: 'holdingsPerPortfolio', limit: quota.limit, currentUsage: existingCount },
          );
        }

        const holding = await repository.addTrackedHolding({
          portfolioId: portfolio.id,
          ...input,
          tags,
        });

        portfolioIntelligence?.invalidatePortfolioCache(portfolio.id);

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'HOLDING_ADDED',
          resourceType: 'TRACKED_HOLDING',
          resourceId: holding.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { portfolioId: portfolio.id, exchange: holding.exchange, symbol: holding.symbol },
        });

        const holdings = await repository.listPortfolioHoldings(portfolio.id);
        const feed = await resolveHoldingPrices(holdings, req.auth!.userId);
        const summary = calculatePortfolioTrackingSummary(portfolio.id, holdings, feed.pricesByKey);

        res.status(201).json(
          createSuccessResponse({
            holding,
            summary,
            trackingPolicy: MANUAL_TRACKING_NOTICE,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/portfolios/:portfolioId/holdings/:holdingId',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const existingHolding = await repository.getHoldingById(req.params.holdingId);
        if (!existingHolding || existingHolding.portfolioId !== portfolio.id) {
          throw new HttpApiError(404, 'HOLDING_NOT_FOUND', 'Tracked holding not found in this portfolio.');
        }

        const body = assertSafePortfolioPayload(req.body);
        const tags = parseHoldingTags(body.tags);
        const hasBaseFields =
          body.quantity !== undefined ||
          body.averagePurchasePriceInr !== undefined ||
          body.purchaseDate !== undefined ||
          body.sector !== undefined ||
          body.notes !== undefined;

        const basePatch = hasBaseFields ? parseUpdateHoldingBody(body) : {};
        const patch = { ...basePatch, ...(tags !== undefined ? { tags } : {}) };
        if (Object.keys(patch).length === 0) {
          throw new HttpApiError(
            400,
            'VALIDATION_ERROR',
            'Provide at least one holding field to update.',
          );
        }

        const updated = await repository.updateTrackedHolding(existingHolding.id, portfolio.id, patch);
        if (!updated) {
          throw new HttpApiError(404, 'HOLDING_NOT_FOUND', 'Tracked holding not found.');
        }

        portfolioIntelligence?.invalidatePortfolioCache(portfolio.id);

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'HOLDING_UPDATED',
          resourceType: 'TRACKED_HOLDING',
          resourceId: updated.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { portfolioId: portfolio.id },
        });

        const holdings = await repository.listPortfolioHoldings(portfolio.id);
        const feed = await resolveHoldingPrices(holdings, req.auth!.userId);
        const summary = calculatePortfolioTrackingSummary(portfolio.id, holdings, feed.pricesByKey);

        res.status(200).json(createSuccessResponse({ holding: updated, summary }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    '/portfolios/:portfolioId/holdings/:holdingId',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const existingHolding = await repository.getHoldingById(req.params.holdingId);
        if (!existingHolding || existingHolding.portfolioId !== portfolio.id) {
          throw new HttpApiError(404, 'HOLDING_NOT_FOUND', 'Tracked holding not found in this portfolio.');
        }

        await repository.deleteTrackedHolding(existingHolding.id, portfolio.id);
        portfolioIntelligence?.invalidatePortfolioCache(portfolio.id);
        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'HOLDING_DELETED',
          resourceType: 'TRACKED_HOLDING',
          resourceId: existingHolding.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { portfolioId: portfolio.id },
        });

        const holdings = await repository.listPortfolioHoldings(portfolio.id);
        const feed = await resolveHoldingPrices(holdings, req.auth!.userId);
        const summary = calculatePortfolioTrackingSummary(portfolio.id, holdings, feed.pricesByKey);

        res.status(200).json(
          createSuccessResponse({
            deleted: true,
            holdingId: existingHolding.id,
            summary,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Phase 10: Non-Executable Historical Transaction Ledger
  // ---------------------------------------------------------------------------

  router.get(
    '/portfolios/:portfolioId/transactions',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const limitRaw = req.query.limit ? Number(req.query.limit) : 200;
        const offsetRaw = req.query.offset ? Number(req.query.offset) : 0;
        const symbol = typeof req.query.symbol === 'string' && req.query.symbol.trim()
          ? req.query.symbol.trim().toUpperCase()
          : undefined;
        const entryType =
          typeof req.query.entryType === 'string' && req.query.entryType.trim()
            ? (req.query.entryType.trim().toUpperCase() as PortfolioTransactionType)
            : undefined;

        const [transactions, allTransactions, holdings, totalCount] = await Promise.all([
          repository.listPortfolioTransactions(portfolio.id, {
            limit: Number.isFinite(limitRaw) ? limitRaw : 200,
            offset: Number.isFinite(offsetRaw) ? offsetRaw : 0,
            symbol,
            entryType,
          }),
          repository.listPortfolioTransactions(portfolio.id, { limit: 500 }),
          repository.listPortfolioHoldings(portfolio.id),
          repository.countPortfolioTransactions(portfolio.id),
        ]);

        const ledger = replayPortfolioLedger(allTransactions, holdings);
        const { cashFlows: _cf, ...ledgerSummary } = ledger;
        const quota = entitlements.checkQuota(
          req.auth!.tier,
          'portfolioTransactions',
          totalCount,
        );

        res.status(200).json(
          createSuccessResponse({
            portfolioId: portfolio.id,
            transactions,
            totalCount,
            ledgerSummary,
            quota: {
              limit: quota.limit,
              remaining: quota.remaining,
            },
            trackingPolicy: MANUAL_TRACKING_NOTICE,
            disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/portfolios/:portfolioId/transactions',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const input = parseCreatePortfolioTransactionBody(req.body);

        const existingCount = await repository.countPortfolioTransactions(portfolio.id);
        const quota = entitlements.checkQuota(
          req.auth!.tier,
          'portfolioTransactions',
          existingCount,
        );
        if (!quota.allowed) {
          throw new HttpApiError(
            403,
            'SUBSCRIPTION_QUOTA_EXCEEDED',
            `Your ${req.auth!.tier} tier allows up to ${quota.limit} manual transaction ledger records per portfolio.`,
            { resource: 'portfolioTransactions', limit: quota.limit, currentUsage: existingCount },
          );
        }

        const created = await repository.withTransaction(async (txRepo) => {
          const txRecord = await txRepo.createPortfolioTransaction({
            portfolioId: portfolio.id,
            userId: req.auth!.userId,
            entryType: input.entryType,
            entryDate: input.entryDate,
            exchange: input.exchange,
            symbol: input.symbol,
            quantity: input.quantity,
            recordedPriceInr: input.recordedPriceInr.toFixed(2),
            chargesInr: input.chargesInr.toFixed(2),
            cashAmountInr: input.cashAmountInr !== null ? input.cashAmountInr.toFixed(2) : null,
            splitRatio: input.splitRatio,
            notes: input.notes,
            referenceKey: input.referenceKey,
            metadata: {
              nonExecutable: true,
              recordedVia: 'MANUAL_LEDGER_API',
            },
          });

          await txRepo.createAuditLog({
            actorUserId: req.auth!.userId,
            action: 'PORTFOLIO_TRANSACTION_RECORDED',
            resourceType: 'PORTFOLIO_TRANSACTION',
            resourceId: txRecord.id,
            ipAddress: req.ip || 'unknown',
            outcome: 'SUCCESS',
            metadata: {
              portfolioId: portfolio.id,
              entryType: txRecord.entryType,
              exchange: txRecord.exchange,
              symbol: txRecord.symbol,
              entryDate: txRecord.entryDate,
            },
          });

          return txRecord;
        });

        portfolioIntelligence?.invalidatePortfolioCache(portfolio.id);

        const [allTx, holdings] = await Promise.all([
          repository.listPortfolioTransactions(portfolio.id, { limit: 500 }),
          repository.listPortfolioHoldings(portfolio.id),
        ]);
        const { cashFlows: _cf, ...ledgerSummary } = replayPortfolioLedger(allTx, holdings);

        res.status(201).json(
          createSuccessResponse({
            transaction: created,
            ledgerSummary,
            trackingPolicy: MANUAL_TRACKING_NOTICE,
          }),
        );
      } catch (error) {
        if (error instanceof RepositoryError && error.code === 'CONFLICT') {
          next(
            new HttpApiError(
              409,
              'DUPLICATE_TRANSACTION_REFERENCE',
              'A historical transaction with this referenceKey already exists in this portfolio.',
            ),
          );
          return;
        }
        next(error);
      }
    },
  );

  router.patch(
    '/portfolios/:portfolioId/transactions/:transactionId',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const existing = await repository.getPortfolioTransactionById(req.params.transactionId);
        if (!existing || existing.portfolioId !== portfolio.id) {
          throw new HttpApiError(
            404,
            'TRANSACTION_NOT_FOUND',
            'Manual transaction ledger record not found in this portfolio.',
          );
        }

        const patch = parseUpdatePortfolioTransactionBody(req.body);
        const updated = await repository.updatePortfolioTransaction(existing.id, portfolio.id, {
          ...(patch.entryType !== undefined ? { entryType: patch.entryType } : {}),
          ...(patch.entryDate !== undefined ? { entryDate: patch.entryDate } : {}),
          ...(patch.quantity !== undefined ? { quantity: patch.quantity } : {}),
          ...(patch.recordedPriceInr !== undefined
            ? { recordedPriceInr: patch.recordedPriceInr.toFixed(2) }
            : {}),
          ...(patch.chargesInr !== undefined ? { chargesInr: patch.chargesInr.toFixed(2) } : {}),
          ...(patch.cashAmountInr !== undefined
            ? {
                cashAmountInr:
                  patch.cashAmountInr !== null ? patch.cashAmountInr.toFixed(2) : null,
              }
            : {}),
          ...(patch.splitRatio !== undefined ? { splitRatio: patch.splitRatio } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        });

        if (!updated) {
          throw new HttpApiError(
            404,
            'TRANSACTION_NOT_FOUND',
            'Manual transaction ledger record not found.',
          );
        }

        portfolioIntelligence?.invalidatePortfolioCache(portfolio.id);

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'PORTFOLIO_TRANSACTION_UPDATED',
          resourceType: 'PORTFOLIO_TRANSACTION',
          resourceId: updated.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { portfolioId: portfolio.id },
        });

        const [allTx, holdings] = await Promise.all([
          repository.listPortfolioTransactions(portfolio.id, { limit: 500 }),
          repository.listPortfolioHoldings(portfolio.id),
        ]);
        const { cashFlows: _cf, ...ledgerSummary } = replayPortfolioLedger(allTx, holdings);

        res.status(200).json(createSuccessResponse({ transaction: updated, ledgerSummary }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    '/portfolios/:portfolioId/transactions/:transactionId',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const existing = await repository.getPortfolioTransactionById(req.params.transactionId);
        if (!existing || existing.portfolioId !== portfolio.id) {
          throw new HttpApiError(
            404,
            'TRANSACTION_NOT_FOUND',
            'Manual transaction ledger record not found in this portfolio.',
          );
        }

        await repository.deletePortfolioTransaction(existing.id, portfolio.id);
        portfolioIntelligence?.invalidatePortfolioCache(portfolio.id);

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'PORTFOLIO_TRANSACTION_DELETED',
          resourceType: 'PORTFOLIO_TRANSACTION',
          resourceId: existing.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { portfolioId: portfolio.id },
        });

        const [allTx, holdings] = await Promise.all([
          repository.listPortfolioTransactions(portfolio.id, { limit: 500 }),
          repository.listPortfolioHoldings(portfolio.id),
        ]);
        const { cashFlows: _cf, ...ledgerSummary } = replayPortfolioLedger(allTx, holdings);

        res.status(200).json(
          createSuccessResponse({
            deleted: true,
            transactionId: existing.id,
            ledgerSummary,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Phase 10: Performance Analytics, Benchmark Comparison, and Allocation
  // ---------------------------------------------------------------------------

  router.get(
    '/portfolios/:portfolioId/performance',
    authGuard,
    computeRateLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const period = parsePortfolioAnalyticsPeriod(req.query.period);

        if (
          PAID_ONLY_PERIODS.has(period) &&
          !entitlements.hasFeatureAccess(req.auth!.tier, 'advancedPortfolioAnalytics')
        ) {
          throw new HttpApiError(
            403,
            'FEATURE_TIER_RESTRICTED',
            `Extended historical portfolio performance (${period}) requires a PAID subscription tier. Free tier supports 1M and 3M analytics.`,
            { requiredFeature: 'advancedPortfolioAnalytics', currentTier: req.auth!.tier },
          );
        }

        const intel = requireIntelligenceService();
        const report = await intel.getPortfolioPerformance({
          portfolio,
          userId: req.auth!.userId,
          period,
          persistSnapshot: true,
        });

        res.status(200).json(createSuccessResponse(report));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/portfolios/:portfolioId/benchmark',
    authGuard,
    computeRateLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);

        if (!entitlements.hasFeatureAccess(req.auth!.tier, 'benchmarkComparison')) {
          throw new HttpApiError(
            403,
            'FEATURE_TIER_RESTRICTED',
            'Portfolio benchmark comparison (NIFTY 50, SENSEX, BANK NIFTY) requires a PAID subscription tier.',
            { requiredFeature: 'benchmarkComparison', currentTier: req.auth!.tier },
          );
        }

        const period = parsePortfolioAnalyticsPeriod(req.query.period);
        const benchmarkCode = parsePortfolioBenchmarkCode(req.query.benchmark);
        const intel = requireIntelligenceService();
        const comparison = await intel.getPortfolioBenchmarkComparison({
          portfolio,
          userId: req.auth!.userId,
          benchmarkCode,
          period,
        });

        res.status(200).json(createSuccessResponse(comparison));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/portfolios/:portfolioId/allocation',
    authGuard,
    computeRateLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const intel = requireIntelligenceService();
        const report = await intel.getPortfolioPerformance({
          portfolio,
          userId: req.auth!.userId,
          period: '1M',
          persistSnapshot: false,
        });

        res.status(200).json(
          createSuccessResponse({
            portfolioId: portfolio.id,
            portfolioName: portfolio.name,
            valuedAt: report.valuedAt,
            allocation: report.allocation,
            freshness: report.freshness,
            disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Phase 10: Informational Portfolio Monitoring & Alerts
  // ---------------------------------------------------------------------------

  router.get(
    '/portfolios/:portfolioId/alerts',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const [rules, events] = await Promise.all([
          repository.listPortfolioAlertRules(portfolio.id),
          repository.listPortfolioAlertEvents(portfolio.id, 50),
        ]);
        const quota = entitlements.checkQuota(req.auth!.tier, 'portfolioAlerts', rules.length);

        res.status(200).json(
          createSuccessResponse({
            portfolioId: portfolio.id,
            rules,
            events,
            quota: {
              limit: quota.limit,
              remaining: quota.remaining,
            },
            evaluationArchitecture:
              'On-demand rule evaluation via POST /alerts/evaluate with cooldown and deterministic deduplication. No automated brokerage execution.',
            disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/portfolios/:portfolioId/alerts',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const input = parseCreatePortfolioAlertRuleBody(req.body);

        const existingCount = await repository.countPortfolioAlertRules(portfolio.id);
        const quota = entitlements.checkQuota(req.auth!.tier, 'portfolioAlerts', existingCount);
        if (!quota.allowed) {
          throw new HttpApiError(
            403,
            'SUBSCRIPTION_QUOTA_EXCEEDED',
            `Your ${req.auth!.tier} tier allows up to ${quota.limit} informational alert rule(s) per portfolio.`,
            { resource: 'portfolioAlerts', limit: quota.limit, currentUsage: existingCount },
          );
        }

        const rule = await repository.createPortfolioAlertRule({
          portfolioId: portfolio.id,
          userId: req.auth!.userId,
          ...input,
        });

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'PORTFOLIO_ALERT_RULE_CREATED',
          resourceType: 'PORTFOLIO_ALERT_RULE',
          resourceId: rule.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: {
            portfolioId: portfolio.id,
            alertType: rule.alertType,
            symbol: rule.symbol,
            thresholdValue: rule.thresholdValue,
          },
        });

        res.status(201).json(
          createSuccessResponse({
            rule,
            disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/portfolios/:portfolioId/alerts/:ruleId',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const existing = await repository.getPortfolioAlertRuleById(req.params.ruleId);
        if (!existing || existing.portfolioId !== portfolio.id) {
          throw new HttpApiError(
            404,
            'ALERT_RULE_NOT_FOUND',
            'Portfolio alert rule not found in this portfolio.',
          );
        }

        const patch = parseUpdatePortfolioAlertRuleBody(req.body);
        const updated = await repository.updatePortfolioAlertRule(existing.id, portfolio.id, patch);
        if (!updated) {
          throw new HttpApiError(404, 'ALERT_RULE_NOT_FOUND', 'Portfolio alert rule not found.');
        }

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'PORTFOLIO_ALERT_RULE_UPDATED',
          resourceType: 'PORTFOLIO_ALERT_RULE',
          resourceId: updated.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { portfolioId: portfolio.id },
        });

        res.status(200).json(createSuccessResponse({ rule: updated }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    '/portfolios/:portfolioId/alerts/:ruleId',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const existing = await repository.getPortfolioAlertRuleById(req.params.ruleId);
        if (!existing || existing.portfolioId !== portfolio.id) {
          throw new HttpApiError(
            404,
            'ALERT_RULE_NOT_FOUND',
            'Portfolio alert rule not found in this portfolio.',
          );
        }

        await repository.deletePortfolioAlertRule(existing.id, portfolio.id);
        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'PORTFOLIO_ALERT_RULE_DELETED',
          resourceType: 'PORTFOLIO_ALERT_RULE',
          resourceId: existing.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { portfolioId: portfolio.id },
        });

        res.status(200).json(
          createSuccessResponse({
            deleted: true,
            ruleId: existing.id,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/portfolios/:portfolioId/alerts/evaluate',
    authGuard,
    computeRateLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const intel = requireIntelligenceService();
        const evaluation = await intel.evaluateAlerts({
          portfolio,
          userId: req.auth!.userId,
        });

        if (notificationService && evaluation.newlyTriggeredEvents.length > 0) {
          await notificationService
            .dispatchPortfolioAlertNotification({
              userId: req.auth!.userId,
              tier: req.auth!.tier,
              portfolioName: portfolio.name,
              evaluation,
            })
            .catch(() => undefined);
        }

        res.status(200).json(createSuccessResponse(evaluation));
      } catch (error) {
        next(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Phase 10: Evidence-Grounded AI Portfolio Explanation
  // ---------------------------------------------------------------------------

  router.post(
    '/portfolios/:portfolioId/ai-explanation',
    authGuard,
    computeRateLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const body = parsePortfolioAiExplanationBody(req.body);
        const intel = requireIntelligenceService();

        const explanation = await intel.generateAiPortfolioExplanation({
          portfolio,
          userId: req.auth!.userId,
          tier: req.auth!.tier,
          period: body.period,
          benchmarkCode:
            body.benchmarkCode &&
            entitlements.hasFeatureAccess(req.auth!.tier, 'benchmarkComparison')
              ? body.benchmarkCode
              : undefined,
          focusPrompt: body.focusPrompt,
        });

        res.status(200).json(createSuccessResponse(explanation));
      } catch (error) {
        if (error instanceof AiServiceError && error.code === 'AI_PROMPT_INJECTION_DETECTED') {
          next(new HttpApiError(400, error.code, error.message));
          return;
        }
        next(error);
      }
    },
  );

  return router;
}
