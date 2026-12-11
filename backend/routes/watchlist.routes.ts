/**
 * @fileoverview Authenticated Watchlist CRUD and Watchlist Symbol management routes.
 * Enforces IDOR ownership verification, NSE/BSE symbol format validation,
 * duplicate symbol prevention, server-side EntitlementService quotas, and
 * best-effort verified market quote enrichment (never breaking CRUD on feed failure).
 */

import { Router } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createSuccessResponse } from '../schemas/common.schema';
import {
  parseExchangeCode,
  parseLabelName,
  parseStockSymbol,
} from '../schemas/phase4.schema';
import type { MarketDataService } from '../services/market_data/marketData.service';
import type { ScreenerService } from '../services/screener/screener.service';
import {
  validateWatchlistItemNotes,
  validateWatchlistQueryParams,
} from '../schemas/screener.schema';
import type { ComparisonPeriod } from '../services/screener/screener.types';
import { EntitlementService } from '../services/subscription/entitlement.service';

export function createWatchlistRouter(
  env: AppEnvConfig,
  authService: AuthService,
  repository: PersistenceRepository,
  marketDataService?: MarketDataService,
  screenerService?: ScreenerService,
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const entitlements = new EntitlementService(env);

  async function requireOwnedWatchlist(watchlistId: string, userId: string) {
    const watchlist = await repository.getWatchlistById(watchlistId);
    if (!watchlist) {
      throw new HttpApiError(404, 'WATCHLIST_NOT_FOUND', 'Watchlist does not exist.');
    }
    if (watchlist.userId !== userId) {
      throw new HttpApiError(403, 'FORBIDDEN_RESOURCE_OWNERSHIP', 'You do not have permission to access this watchlist.');
    }
    return watchlist;
  }

  router.get('/watchlists', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const queryParams = validateWatchlistQueryParams({
        sortBy: req.query.sortBy,
        sortDir: req.query.sortDir,
        q: req.query.q,
      });

      const watchlists = await repository.listUserWatchlists(req.auth!.userId);
      const quota = entitlements.checkQuota(req.auth!.tier, 'watchlists', watchlists.length);

      const allItems = watchlists.flatMap((wl) =>
        wl.items.map((item) => ({ exchange: item.exchange, symbol: item.symbol })),
      );
      const feed = marketDataService
        ? await marketDataService.getVerifiedQuotesMap(allItems)
        : {
            feedConfigured: false,
            feedMode: 'UNCONFIGURED' as const,
            providerName: null,
            lastUpdatedAt: null,
            staleWarning: null,
            message: 'Market data provider is not configured.',
            quotesByKey: {},
            pricesByKey: {},
          };

      const searchLower = queryParams.searchQuery.toLowerCase();
      const sortFactor = queryParams.sortDir === 'asc' ? 1 : -1;

      const enrichedWatchlists = watchlists.map((wl) => {
        const enrichedItems = wl.items.map((item) => {
          const quote = feed.quotesByKey[`${item.exchange}:${item.symbol.toUpperCase()}`] ?? null;
          return {
            ...item,
            notes: item.notes ?? '',
            quote,
          };
        });

        const filteredItems = searchLower
          ? enrichedItems.filter(
              (item) =>
                item.symbol.toLowerCase().includes(searchLower) ||
                item.exchange.toLowerCase().includes(searchLower) ||
                item.notes.toLowerCase().includes(searchLower) ||
                (item.quote?.companyName?.toLowerCase().includes(searchLower) ?? false),
            )
          : enrichedItems;

        const sortedItems = [...filteredItems].sort((a, b) => {
          if (queryParams.sortBy === 'symbol') {
            return a.symbol.localeCompare(b.symbol) * sortFactor;
          }
          if (queryParams.sortBy === 'exchange') {
            const exCmp = a.exchange.localeCompare(b.exchange);
            return exCmp !== 0 ? exCmp * sortFactor : a.symbol.localeCompare(b.symbol);
          }
          if (queryParams.sortBy === 'lastPrice') {
            const va = a.quote?.lastPrice ?? null;
            const vb = b.quote?.lastPrice ?? null;
            if (va === null && vb === null) return a.symbol.localeCompare(b.symbol);
            if (va === null) return 1;
            if (vb === null) return -1;
            return (va - vb) * sortFactor;
          }
          if (queryParams.sortBy === 'changePercent') {
            const va = a.quote?.changePercent ?? null;
            const vb = b.quote?.changePercent ?? null;
            if (va === null && vb === null) return a.symbol.localeCompare(b.symbol);
            if (va === null) return 1;
            if (vb === null) return -1;
            return (va - vb) * sortFactor;
          }
          return (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * sortFactor;
        });

        return {
          ...wl,
          totalItemCount: wl.items.length,
          items: sortedItems,
        };
      });

      res.status(200).json(
        createSuccessResponse({
          watchlists: enrichedWatchlists,
          quotes: feed.quotesByKey,
          appliedQuery: queryParams,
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
            maxWatchlists: quota.limit,
            remainingWatchlists: quota.remaining,
            maxSymbolsPerWatchlist: entitlements.getPlan(req.auth!.tier).limits.maxSymbolsPerWatchlist,
            maxComparisonInstruments: entitlements.getPlan(req.auth!.tier).limits.maxComparisonInstruments,
          },
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/watchlists', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const name = parseLabelName(req.body?.name, 'Watchlist name');
      const existingCount = await repository.countUserWatchlists(req.auth!.userId);
      const quota = entitlements.checkQuota(req.auth!.tier, 'watchlists', existingCount);

      if (!quota.allowed) {
        throw new HttpApiError(
          403,
          'SUBSCRIPTION_QUOTA_EXCEEDED',
          `Your ${req.auth!.tier} tier allows up to ${quota.limit} watchlists.`,
          { resource: 'watchlists', limit: quota.limit, currentUsage: existingCount },
        );
      }

      const created = await repository.createWatchlist(req.auth!.userId, name);
      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'WATCHLIST_CREATED',
        resourceType: 'WATCHLIST',
        resourceId: created.id,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: { name },
      });

      res.status(201).json(createSuccessResponse({ watchlist: created }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/watchlists/:watchlistId', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const watchlist = await requireOwnedWatchlist(req.params.watchlistId, req.auth!.userId);
      const feed = marketDataService
        ? await marketDataService.getVerifiedQuotesMap(
            watchlist.items.map((item) => ({ exchange: item.exchange, symbol: item.symbol })),
          )
        : {
            feedConfigured: false,
            feedMode: 'UNCONFIGURED' as const,
            providerName: null,
            lastUpdatedAt: null,
            staleWarning: null,
            message: 'Market data provider is not configured.',
            quotesByKey: {},
            pricesByKey: {},
          };

      res.status(200).json(
        createSuccessResponse({
          watchlist: {
            ...watchlist,
            items: watchlist.items.map((item) => ({
              ...item,
              notes: item.notes ?? '',
              quote: feed.quotesByKey[`${item.exchange}:${item.symbol.toUpperCase()}`] ?? null,
            })),
          },
          feedStatus: {
            configured: feed.feedConfigured,
            feedMode: feed.feedMode,
            providerName: feed.providerName,
            lastUpdatedAt: feed.lastUpdatedAt,
            staleWarning: feed.staleWarning,
            message: feed.message,
          },
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  router.patch('/watchlists/:watchlistId', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      await requireOwnedWatchlist(req.params.watchlistId, req.auth!.userId);
      const name = parseLabelName(req.body?.name, 'Watchlist name');
      const updated = await repository.renameWatchlist(req.params.watchlistId, req.auth!.userId, name);
      if (!updated) {
        throw new HttpApiError(404, 'WATCHLIST_NOT_FOUND', 'Watchlist does not exist.');
      }

      res.status(200).json(createSuccessResponse({ watchlist: updated }));
    } catch (error) {
      next(error);
    }
  });

  router.delete('/watchlists/:watchlistId', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      await requireOwnedWatchlist(req.params.watchlistId, req.auth!.userId);
      await repository.deleteWatchlist(req.params.watchlistId, req.auth!.userId);
      await repository.createAuditLog({
        actorUserId: req.auth!.userId,
        action: 'WATCHLIST_DELETED',
        resourceType: 'WATCHLIST',
        resourceId: req.params.watchlistId,
        ipAddress: req.ip || 'unknown',
        outcome: 'SUCCESS',
        metadata: {},
      });

      res.status(200).json(createSuccessResponse({ deleted: true, watchlistId: req.params.watchlistId }));
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/watchlists/:watchlistId/items',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const watchlist = await requireOwnedWatchlist(req.params.watchlistId, req.auth!.userId);
        const exchange = parseExchangeCode(req.body?.exchange);
        const parsedSymbol = parseStockSymbol(req.body?.symbol);
        const notes = validateWatchlistItemNotes(req.body?.notes);

        const itemCount = await repository.countWatchlistItems(watchlist.id);
        const quota = entitlements.checkQuota(req.auth!.tier, 'symbolsPerWatchlist', itemCount);
        if (!quota.allowed) {
          throw new HttpApiError(
            403,
            'SUBSCRIPTION_QUOTA_EXCEEDED',
            `Your ${req.auth!.tier} tier allows up to ${quota.limit} symbols per watchlist.`,
            { resource: 'symbolsPerWatchlist', limit: quota.limit, currentUsage: itemCount },
          );
        }

        let exchangeListingVerified = false;
        let symbolValidationMode: 'FORMAT_VALIDATED_ONLY' | 'PROVIDER_DIRECTORY_VERIFIED' =
          'FORMAT_VALIDATED_ONLY';
        let validationNotice =
          'Symbol format and NSE/BSE exchange code validated. Live exchange master verification activates when market feeds are connected.';

        if (marketDataService) {
          try {
            const instrument = await marketDataService.getInstrument(exchange, parsedSymbol.symbol);
            if (instrument) {
              exchangeListingVerified = true;
              symbolValidationMode = 'PROVIDER_DIRECTORY_VERIFIED';
              validationNotice = `Verified ${instrument.exchange}:${instrument.symbol} (${instrument.companyName}) via ${instrument.provenance.sourceName}.`;
            }
          } catch {
            // Fall back cleanly to format-only validation when provider is unconfigured or directory unsupported
          }
        }

        const item = await repository.addWatchlistItem(watchlist.id, {
          exchange,
          symbol: parsedSymbol.symbol,
          notes,
        });

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'WATCHLIST_ITEM_ADDED',
          resourceType: 'WATCHLIST_ITEM',
          resourceId: item.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { watchlistId: watchlist.id, exchange, symbol: parsedSymbol.symbol },
        });

        res.status(201).json(
          createSuccessResponse({
            item,
            validation: {
              symbolValidationMode,
              exchangeListingVerified,
              notice: validationNotice,
            },
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/watchlists/:watchlistId/items/:itemId',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const watchlist = await requireOwnedWatchlist(req.params.watchlistId, req.auth!.userId);
        const notes = validateWatchlistItemNotes(req.body?.notes);
        const updated = await repository.updateWatchlistItemNotes(
          watchlist.id,
          req.params.itemId,
          notes,
        );
        if (!updated) {
          throw new HttpApiError(404, 'WATCHLIST_ITEM_NOT_FOUND', 'Watchlist symbol entry not found.');
        }

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'WATCHLIST_ITEM_NOTES_UPDATED',
          resourceType: 'WATCHLIST_ITEM',
          resourceId: updated.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { watchlistId: watchlist.id, symbol: updated.symbol },
        });

        res.status(200).json(createSuccessResponse({ item: updated }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    '/watchlists/:watchlistId/items/:itemId',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const watchlist = await requireOwnedWatchlist(req.params.watchlistId, req.auth!.userId);
        const removed = await repository.removeWatchlistItem(watchlist.id, req.params.itemId);
        if (!removed) {
          throw new HttpApiError(404, 'WATCHLIST_ITEM_NOT_FOUND', 'Watchlist symbol entry not found.');
        }

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'WATCHLIST_ITEM_REMOVED',
          resourceType: 'WATCHLIST_ITEM',
          resourceId: req.params.itemId,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { watchlistId: watchlist.id },
        });

        res.status(200).json(
          createSuccessResponse({
            deleted: true,
            watchlistId: watchlist.id,
            itemId: req.params.itemId,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/watchlists/:watchlistId/compare',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!screenerService) {
          throw new HttpApiError(503, 'COMPARISON_UNAVAILABLE', 'Stock comparison service is unavailable.');
        }
        const watchlist = await requireOwnedWatchlist(req.params.watchlistId, req.auth!.userId);
        const rawPeriod = req.body?.period ? String(req.body.period).trim().toUpperCase() : '3M';
        if (rawPeriod !== '1M' && rawPeriod !== '3M' && rawPeriod !== '6M' && rawPeriod !== '1Y') {
          throw new HttpApiError(400, 'VALIDATION_ERROR', 'period must be one of 1M, 3M, 6M, or 1Y.');
        }
        const period = rawPeriod as ComparisonPeriod;

        const maxAllowed = entitlements.getPlan(req.auth!.tier).limits.maxComparisonInstruments;
        let selectedItems = watchlist.items;

        if (Array.isArray(req.body?.itemIds) && req.body.itemIds.length > 0) {
          const requestedIds = new Set(req.body.itemIds.map((id: unknown) => String(id)));
          selectedItems = watchlist.items.filter((item) => requestedIds.has(item.id));
        } else {
          selectedItems = watchlist.items.slice(0, maxAllowed);
        }

        if (selectedItems.length < 2) {
          throw new HttpApiError(
            400,
            'VALIDATION_ERROR',
            'At least 2 watchlist symbols are required to run a watchlist comparison.',
          );
        }

        const comparison = await screenerService.compareStocks(
          selectedItems.map((item) => ({ exchange: item.exchange, symbol: item.symbol })),
          period,
          req.auth!.tier,
        );

        res.status(200).json(
          createSuccessResponse({
            watchlistId: watchlist.id,
            watchlistName: watchlist.name,
            comparison,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
