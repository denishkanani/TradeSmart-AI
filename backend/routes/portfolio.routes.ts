/**
 * @fileoverview Authenticated Manual Portfolio Tracker & Tracked Holdings API routes.
 * Strictly non-custodial: tracks user-entered holdings only. When verified NSE/BSE prices
 * are available from MarketDataService, calculates market valuation and unrealized P&L honestly;
 * when any holding's price is unavailable, valuation remains explicitly null.
 */

import { Router } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createSuccessResponse } from '../schemas/common.schema';
import {
  parseCreateHoldingBody,
  parseLabelName,
  parseUpdateHoldingBody,
} from '../schemas/phase4.schema';
import type { MarketDataService } from '../services/market_data/marketData.service';
import { calculatePortfolioTrackingSummary } from '../services/portfolio/portfolio.calculator';
import { EntitlementService } from '../services/subscription/entitlement.service';

const MANUAL_TRACKING_NOTICE =
  'Manual Portfolio Tracking — No trading, no brokerage execution, and no fund custody.';

export function createPortfolioRouter(
  env: AppEnvConfig,
  authService: AuthService,
  repository: PersistenceRepository,
  marketDataService?: MarketDataService,
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const entitlements = new EntitlementService(env);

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

  async function resolveHoldingPrices(
    holdings: Array<{ exchange: 'NSE' | 'BSE'; symbol: string }>,
  ) {
    if (!marketDataService || holdings.length === 0) {
      return {
        feedConfigured: false,
        feedMode: 'UNCONFIGURED' as const,
        providerName: null,
        lastUpdatedAt: null,
        staleWarning: null,
        message: 'Market data provider is not configured.',
        quotesByKey: {},
        pricesByKey: {} as Record<string, number | undefined>,
      };
    }
    return marketDataService.getVerifiedQuotesMap(
      holdings.map((h) => ({ exchange: h.exchange, symbol: h.symbol })),
    );
  }

  router.get('/portfolios', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const portfolios = await repository.listUserPortfolios(req.auth!.userId);
      const limits = entitlements.getPlan(req.auth!.tier).limits;
      const quota = entitlements.checkQuota(req.auth!.tier, 'trackedPortfolios', portfolios.length);

      const holdingsPerPortfolio = await Promise.all(
        portfolios.map((p) => repository.listPortfolioHoldings(p.id)),
      );
      const allHoldings = holdingsPerPortfolio.flat();
      const feed = await resolveHoldingPrices(allHoldings);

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
          },
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/portfolios', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const name = parseLabelName(req.body?.name, 'Portfolio name');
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

      const created = await repository.createPortfolio(req.auth!.userId, name);
      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'PORTFOLIO_CREATED',
        resourceType: 'PORTFOLIO_TRACKER',
        resourceId: created.id,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: { name },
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
      const feed = await resolveHoldingPrices(holdings);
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
      await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
      const name = parseLabelName(req.body?.name, 'Portfolio name');
      const updated = await repository.renamePortfolio(
        req.params.portfolioId,
        req.auth!.userId,
        name,
      );
      if (!updated) {
        throw new HttpApiError(404, 'PORTFOLIO_NOT_FOUND', 'Portfolio tracker does not exist.');
      }

      res.status(200).json(createSuccessResponse({ portfolio: updated }));
    } catch (error) {
      next(error);
    }
  });

  router.delete('/portfolios/:portfolioId', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
      await repository.deletePortfolio(req.params.portfolioId, req.auth!.userId);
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

  router.post(
    '/portfolios/:portfolioId/holdings',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const portfolio = await requireOwnedPortfolio(req.params.portfolioId, req.auth!.userId);
        const input = parseCreateHoldingBody(req.body);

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
        });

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
        const feed = await resolveHoldingPrices(holdings);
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

        const patch = parseUpdateHoldingBody(req.body);
        const updated = await repository.updateTrackedHolding(existingHolding.id, portfolio.id, patch);
        if (!updated) {
          throw new HttpApiError(404, 'HOLDING_NOT_FOUND', 'Tracked holding not found.');
        }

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
        const feed = await resolveHoldingPrices(holdings);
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
        const feed = await resolveHoldingPrices(holdings);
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

  return router;
}
