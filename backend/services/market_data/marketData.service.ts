/**
 * @fileoverview Orchestration service for verified NSE & BSE market quotes, indices,
 * instrument directory search, historical OHLCV data, IST market calendar, TTL caching,
 * and watchlist/portfolio price enrichment with honest fallback behavior.
 */

import type { AppEnvConfig, DataFeedMode } from '../../config/env';
import { HttpApiError } from '../../middleware/errorHandler';
import {
  assertProvenanceIntegrity,
  evaluateDataFreshness,
  MarketProviderError,
} from '../../providers/market_data/base.provider';
import {
  buildMarketCacheKey,
  type CacheDiagnostics,
  type MarketDataCacheService,
} from '../../providers/market_data/cache.service';
import {
  evaluateIndianMarketCalendar,
  type IndianMarketCalendarEvaluation,
} from '../../providers/market_data/marketCalendar';
import type { MarketDataProviderRegistry } from '../../providers/market_data/provider.registry';
import type {
  FeedFreshness,
  HistoricalCandleSeries,
  InstrumentDirectoryRecord,
  InstrumentSearchResponse,
  MarketDataProvenance,
  MarketDataProvider,
  NormalizedIndexQuote,
  NormalizedMarketQuote,
  ProviderCapabilities,
  ProviderHealthStatus,
} from '../../providers/market_data/types';
import type { ChartInterval, Exchange } from '../../schemas/market.schema';

export interface MarketOverviewPayload {
  session: IndianMarketCalendarEvaluation;
  feed: {
    configured: boolean;
    operational: boolean;
    providerId: string | null;
    providerName: string | null;
    feedMode: DataFeedMode | 'UNCONFIGURED';
    freshness: FeedFreshness;
    isCached: boolean;
    cachedAt: string | null;
    lastUpdatedAt: string | null;
    message: string;
    staleWarning: string | null;
  };
  indices: NormalizedIndexQuote[];
  provenance: MarketDataProvenance | null;
}

export interface BatchQuotesResult {
  items: NormalizedMarketQuote[];
  unavailable: Array<{ exchange: Exchange; symbol: string; reason: string }>;
  feedConfigured: boolean;
  message: string | null;
}

export interface VerifiedPortfolioWatchlistFeed {
  feedConfigured: boolean;
  feedMode: DataFeedMode | 'UNCONFIGURED';
  providerName: string | null;
  lastUpdatedAt: string | null;
  staleWarning: string | null;
  message: string;
  quotesByKey: Record<string, NormalizedMarketQuote | null>;
  pricesByKey: Record<string, number | undefined>;
}

function mapProviderErrorToHttp(err: unknown): HttpApiError {
  if (err instanceof HttpApiError) return err;
  if (err instanceof MarketProviderError) {
    switch (err.code) {
      case 'PROVIDER_NOT_CONFIGURED':
        return new HttpApiError(503, 'PROVIDER_NOT_CONFIGURED', err.message);
      case 'MODE_NOT_ALLOWED':
        return new HttpApiError(403, 'MODE_NOT_ALLOWED', err.message);
      case 'SYMBOL_NOT_FOUND':
        return new HttpApiError(404, 'SYMBOL_NOT_FOUND', err.message);
      case 'RATE_LIMITED':
        return new HttpApiError(429, 'RATE_LIMITED', err.message, {
          retryAfterSeconds: err.retryAfterSeconds ?? 60,
        });
      case 'TIMEOUT':
        return new HttpApiError(504, 'PROVIDER_TIMEOUT', err.message);
      case 'INVALID_RESPONSE':
      case 'PROVENANCE_VIOLATION':
        return new HttpApiError(502, err.code, err.message);
      case 'CAPABILITY_NOT_SUPPORTED':
        return new HttpApiError(501, 'CAPABILITY_NOT_SUPPORTED', err.message);
      default:
        return new HttpApiError(503, 'UPSTREAM_UNAVAILABLE', err.message);
    }
  }
  return new HttpApiError(500, 'MARKET_DATA_INTERNAL_ERROR', 'Unexpected market data service failure.');
}

export class MarketDataService {
  constructor(
    private readonly env: AppEnvConfig,
    private readonly registry: MarketDataProviderRegistry,
    private readonly cache: MarketDataCacheService,
  ) {}

  private get freshnessThresholds() {
    return {
      freshThresholdSeconds: this.env.marketData.freshThresholdSeconds,
      staleThresholdSeconds: this.env.marketData.staleThresholdSeconds,
    };
  }

  private assertModeAllowed(mode: DataFeedMode): void {
    if (!this.registry.isModeAllowed(mode)) {
      throw new MarketProviderError(
        'MODE_NOT_ALLOWED',
        `Feed mode "${mode}" is disabled by MARKET_DATA_ALLOWED_MODES.`,
      );
    }
  }

  private resolveActiveRuntimeProviderOrThrow(): MarketDataProvider {
    const provider = this.registry.getVerifiedRuntimeProvider();
    if (!provider) {
      throw new MarketProviderError(
        'PROVIDER_NOT_CONFIGURED',
        'Market data provider is not configured.',
      );
    }
    return provider;
  }

  private refreshQuoteFreshness(quote: NormalizedMarketQuote, isCached: boolean, cachedAt: string | null): NormalizedMarketQuote {
    assertProvenanceIntegrity(quote.provenance);
    return {
      ...quote,
      freshness: evaluateDataFreshness(quote.provenance, this.freshnessThresholds),
      isCached,
      cachedAt,
    };
  }

  private buildStaleWarning(freshness: FeedFreshness, lastUpdatedAt: string | null): string | null {
    if (freshness !== 'STALE' || !lastUpdatedAt) return null;
    return `Data may be stale. Last verified update: ${lastUpdatedAt}.`;
  }

  getMarketCalendarStatus(referenceDate: Date = new Date()): IndianMarketCalendarEvaluation {
    const provider = this.registry.getVerifiedRuntimeProvider();
    const caps = provider?.getCapabilities();
    const primaryMode: DataFeedMode | 'UNCONFIGURED' = caps
      ? caps.supportedModes[0] ?? 'UNCONFIGURED'
      : 'UNCONFIGURED';

    return evaluateIndianMarketCalendar(this.env, {
      referenceDate,
      providerConfigured: Boolean(provider),
      providerId: caps?.providerId ?? 'unconfigured',
      feedMode: primaryMode,
    });
  }

  async getMarketOverview(options: { bypassCache?: boolean; referenceDate?: Date } = {}): Promise<MarketOverviewPayload> {
    const session = this.getMarketCalendarStatus(options.referenceDate);
    const provider = this.registry.getVerifiedRuntimeProvider();

    if (!provider) {
      return {
        session,
        feed: {
          configured: false,
          operational: false,
          providerId: null,
          providerName: null,
          feedMode: 'UNCONFIGURED',
          freshness: 'UNAVAILABLE',
          isCached: false,
          cachedAt: null,
          lastUpdatedAt: null,
          message: 'Market data provider is not configured.',
          staleWarning: null,
        },
        indices: [],
        provenance: null,
      };
    }

    const caps = provider.getCapabilities();
    try {
      const indices = await this.getIndices({ bypassCache: options.bypassCache });
      const first = indices[0];
      const provenance = first?.provenance ?? null;
      const freshness: FeedFreshness = first?.freshness ?? 'UNAVAILABLE';
      const lastUpdatedAt = provenance?.exchangeTimestamp ?? provenance?.marketTimestamp ?? null;
      const feedMode = provenance?.feedMode ?? caps.supportedModes[0] ?? 'UNCONFIGURED';

      return {
        session: evaluateIndianMarketCalendar(this.env, {
          referenceDate: options.referenceDate,
          providerConfigured: true,
          providerId: caps.providerId,
          feedMode,
        }),
        feed: {
          configured: true,
          operational: indices.length > 0,
          providerId: caps.providerId,
          providerName: caps.displayName,
          feedMode,
          freshness,
          isCached: Boolean(first?.isCached),
          cachedAt: first?.cachedAt ?? null,
          lastUpdatedAt,
          message:
            feedMode === 'DELAYED'
              ? `${caps.displayName} connected (Delayed / EOD market feed).`
              : `${caps.displayName} connected.`,
          staleWarning: this.buildStaleWarning(freshness, lastUpdatedAt),
        },
        indices,
        provenance,
      };
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : 'Verified NSE/BSE benchmark feed temporarily unavailable.';
      return {
        session,
        feed: {
          configured: true,
          operational: false,
          providerId: caps.providerId,
          providerName: caps.displayName,
          feedMode: caps.supportedModes[0] ?? 'UNCONFIGURED',
          freshness: 'UNAVAILABLE',
          isCached: false,
          cachedAt: null,
          lastUpdatedAt: null,
          message: reason,
          staleWarning: null,
        },
        indices: [],
        provenance: null,
      };
    }
  }

  async getQuote(
    exchange: Exchange,
    symbol: string,
    options: { bypassCache?: boolean } = {},
  ): Promise<NormalizedMarketQuote> {
    try {
      const provider = this.resolveActiveRuntimeProviderOrThrow();
      const caps = provider.getCapabilities();
      const cleanSymbol = symbol.trim().toUpperCase();
      const key = buildMarketCacheKey({
        providerId: caps.providerId,
        dataType: 'quote',
        exchange,
        symbol: cleanSymbol,
      });

      const result = await this.cache.getOrLoad<NormalizedMarketQuote>(
        key,
        async () => {
          const quote = await provider.getQuote(exchange, cleanSymbol);
          assertProvenanceIntegrity(quote.provenance);
          this.assertModeAllowed(quote.provenance.feedMode);
          return quote;
        },
        {
          bypassCache: options.bypassCache,
          decorateCached: (cached, cachedAt) => this.refreshQuoteFreshness(cached, true, cachedAt),
        },
      );

      this.assertModeAllowed(result.value.provenance.feedMode);
      return this.refreshQuoteFreshness(result.value, result.isCached, result.cachedAt);
    } catch (err) {
      throw mapProviderErrorToHttp(err);
    }
  }

  async getBatchQuotes(
    requests: Array<{ exchange: Exchange; symbol: string }>,
    options: { bypassCache?: boolean } = {},
  ): Promise<BatchQuotesResult> {
    const provider = this.registry.getVerifiedRuntimeProvider();
    if (!provider) {
      throw new HttpApiError(503, 'PROVIDER_NOT_CONFIGURED', 'Market data provider is not configured.');
    }

    const caps = provider.getCapabilities();
    const dedupedMap = new Map<string, { exchange: Exchange; symbol: string }>();
    for (const r of requests) {
      const cleanSym = r.symbol.trim().toUpperCase();
      dedupedMap.set(`${r.exchange}:${cleanSym}`, { exchange: r.exchange, symbol: cleanSym });
    }
    const uniqueRequests = Array.from(dedupedMap.values());

    const items: NormalizedMarketQuote[] = [];
    const unavailable: Array<{ exchange: Exchange; symbol: string; reason: string }> = [];
    const missingFromCache: Array<{ exchange: Exchange; symbol: string }> = [];

    if (!options.bypassCache) {
      for (const req of uniqueRequests) {
        const key = buildMarketCacheKey({
          providerId: caps.providerId,
          dataType: 'quote',
          exchange: req.exchange,
          symbol: req.symbol,
        });
        const hit = await this.cache.getAsync<NormalizedMarketQuote>(key);
        if (hit) {
          this.assertModeAllowed(hit.value.provenance.feedMode);
          items.push(this.refreshQuoteFreshness(hit.value, true, hit.cachedAt));
        } else {
          missingFromCache.push(req);
        }
      }
    } else {
      missingFromCache.push(...uniqueRequests);
    }

    if (missingFromCache.length > 0) {
      if (provider.getBatchQuotes) {
        try {
          const fetched = await provider.getBatchQuotes(missingFromCache);
          const returnedKeys = new Set<string>();
          for (const q of fetched) {
            assertProvenanceIntegrity(q.provenance);
            this.assertModeAllowed(q.provenance.feedMode);
            const normalized = this.refreshQuoteFreshness(q, false, null);
            const cacheKey = buildMarketCacheKey({
              providerId: caps.providerId,
              dataType: 'quote',
              exchange: q.exchange,
              symbol: q.symbol,
            });
            await this.cache.setAsync(cacheKey, normalized);
            items.push(normalized);
            returnedKeys.add(`${q.exchange}:${q.symbol}`);
          }
          for (const req of missingFromCache) {
            if (!returnedKeys.has(`${req.exchange}:${req.symbol}`)) {
              unavailable.push({
                exchange: req.exchange,
                symbol: req.symbol,
                reason: 'Price unavailable.',
              });
            }
          }
        } catch (err) {
          if (err instanceof MarketProviderError && (err.code === 'PROVIDER_NOT_CONFIGURED' || err.code === 'MODE_NOT_ALLOWED')) {
            throw mapProviderErrorToHttp(err);
          }
          for (const req of missingFromCache) {
            unavailable.push({
              exchange: req.exchange,
              symbol: req.symbol,
              reason: err instanceof Error ? err.message : 'Price unavailable.',
            });
          }
        }
      } else {
        await Promise.all(
          missingFromCache.map(async (req) => {
            try {
              const q = await this.getQuote(req.exchange, req.symbol, { bypassCache: options.bypassCache });
              items.push(q);
            } catch (err) {
              unavailable.push({
                exchange: req.exchange,
                symbol: req.symbol,
                reason: err instanceof Error ? err.message : 'Price unavailable.',
              });
            }
          }),
        );
      }
    }

    return {
      items,
      unavailable,
      feedConfigured: true,
      message: unavailable.length > 0 ? 'Some requested instruments have unavailable prices.' : null,
    };
  }

  async getIndices(options: { bypassCache?: boolean } = {}): Promise<NormalizedIndexQuote[]> {
    try {
      const provider = this.resolveActiveRuntimeProviderOrThrow();
      if (!provider.getIndices) {
        throw new MarketProviderError(
          'CAPABILITY_NOT_SUPPORTED',
          `Active provider "${provider.getCapabilities().providerId}" does not support index snapshots.`,
        );
      }
      const caps = provider.getCapabilities();
      const key = buildMarketCacheKey({
        providerId: caps.providerId,
        dataType: 'indices',
        exchange: 'ALL',
        symbol: 'BENCHMARKS',
      });

      const result = await this.cache.getOrLoad<NormalizedIndexQuote[]>(
        key,
        async () => {
          const list = await provider.getIndices!();
          for (const item of list) {
            assertProvenanceIntegrity(item.provenance);
            this.assertModeAllowed(item.provenance.feedMode);
          }
          return list;
        },
        { bypassCache: options.bypassCache },
      );

      return result.value.map((item) => {
        assertProvenanceIntegrity(item.provenance);
        this.assertModeAllowed(item.provenance.feedMode);
        return {
          ...item,
          freshness: evaluateDataFreshness(item.provenance, this.freshnessThresholds),
          isCached: result.isCached,
          cachedAt: result.cachedAt,
        };
      });
    } catch (err) {
      throw mapProviderErrorToHttp(err);
    }
  }

  async searchInstruments(params: {
    query?: string;
    exchange?: Exchange | 'ALL';
    page?: number;
    limit?: number;
    bypassCache?: boolean;
  }): Promise<InstrumentSearchResponse> {
    try {
      const provider = this.resolveActiveRuntimeProviderOrThrow();
      if (!provider.searchInstruments) {
        throw new MarketProviderError(
          'CAPABILITY_NOT_SUPPORTED',
          `Active provider "${provider.getCapabilities().providerId}" does not support instrument search.`,
        );
      }
      const caps = provider.getCapabilities();
      const query = (params.query ?? '').trim();
      const exchange = params.exchange ?? 'ALL';
      const page = params.page ?? 1;
      const limit = params.limit ?? 20;

      const cacheKey = buildMarketCacheKey({
        providerId: caps.providerId,
        dataType: 'search',
        exchange,
        symbol: query || 'DEFAULT',
        extra: `p${page}_l${limit}`,
      });

      const result = await this.cache.getOrLoad<InstrumentSearchResponse>(
        cacheKey,
        async () => {
          const res = await provider.searchInstruments!({ query, exchange, page, limit });
          assertProvenanceIntegrity(res.provenance);
          return res;
        },
        {
          // Instrument directories change infrequently; cache longer (up to 300s) unless overridden
          ttlSeconds: Math.max(this.env.marketData.cacheTtlSeconds, 300),
          bypassCache: params.bypassCache,
        },
      );

      return {
        ...result.value,
        isCached: result.isCached,
      };
    } catch (err) {
      throw mapProviderErrorToHttp(err);
    }
  }

  async getInstrument(exchange: Exchange, symbol: string): Promise<InstrumentDirectoryRecord> {
    try {
      const provider = this.resolveActiveRuntimeProviderOrThrow();
      if (!provider.getInstrument) {
        throw new MarketProviderError(
          'CAPABILITY_NOT_SUPPORTED',
          `Active provider "${provider.getCapabilities().providerId}" does not support instrument lookup.`,
        );
      }
      const cleanSymbol = symbol.trim().toUpperCase();
      const caps = provider.getCapabilities();
      const cacheKey = buildMarketCacheKey({
        providerId: caps.providerId,
        dataType: 'instrument',
        exchange,
        symbol: cleanSymbol,
      });

      const result = await this.cache.getOrLoad<InstrumentDirectoryRecord>(
        cacheKey,
        async () => {
          const record = await provider.getInstrument!(exchange, cleanSymbol);
          assertProvenanceIntegrity(record.provenance);
          return record;
        },
        { ttlSeconds: Math.max(this.env.marketData.cacheTtlSeconds, 300) },
      );

      return result.value;
    } catch (err) {
      throw mapProviderErrorToHttp(err);
    }
  }

  async getHistoricalCandles(
    exchange: Exchange,
    symbol: string,
    interval: ChartInterval,
    limit: number,
    options: { from?: string; to?: string; bypassCache?: boolean } = {},
  ): Promise<HistoricalCandleSeries> {
    try {
      const provider = this.resolveActiveRuntimeProviderOrThrow();
      const caps = provider.getCapabilities();
      if (caps.supportedIntervals && !caps.supportedIntervals.includes(interval)) {
        throw new MarketProviderError(
          'CAPABILITY_NOT_SUPPORTED',
          `Active provider "${caps.displayName}" does not support the "${interval}" timeframe.`,
        );
      }
      const cleanSymbol = symbol.trim().toUpperCase();
      const cacheKey = buildMarketCacheKey({
        providerId: caps.providerId,
        dataType: 'history',
        exchange,
        symbol: cleanSymbol,
        extra: `${interval}_${limit}_${options.from ?? ''}_${options.to ?? ''}`,
      });

      const result = await this.cache.getOrLoad<HistoricalCandleSeries>(
        cacheKey,
        async () => {
          const series = await provider.getHistoricalCandles(
            exchange,
            cleanSymbol,
            interval,
            limit,
            { from: options.from, to: options.to },
          );
          assertProvenanceIntegrity(series.provenance);
          this.assertModeAllowed(series.provenance.feedMode);
          return series;
        },
        { bypassCache: options.bypassCache },
      );

      assertProvenanceIntegrity(result.value.provenance);
      this.assertModeAllowed(result.value.provenance.feedMode);
      return {
        ...result.value,
        freshness: evaluateDataFreshness(result.value.provenance, this.freshnessThresholds),
        isCached: result.isCached,
        cachedAt: result.cachedAt,
      };
    } catch (err) {
      throw mapProviderErrorToHttp(err);
    }
  }

  /**
   * Best-effort batch valuation helper for Watchlist and Portfolio routes.
   * Never throws if the market data provider is unconfigured or partially fails;
   * unavailable instruments stay null/undefined so CRUD operations never break.
   */
  async getVerifiedQuotesMap(
    requests: Array<{ exchange: Exchange; symbol: string }>,
  ): Promise<VerifiedPortfolioWatchlistFeed> {
    const provider = this.registry.getVerifiedRuntimeProvider();
    if (!provider) {
      return {
        feedConfigured: false,
        feedMode: 'UNCONFIGURED',
        providerName: null,
        lastUpdatedAt: null,
        staleWarning: null,
        message: 'Market data provider is not configured.',
        quotesByKey: {},
        pricesByKey: {},
      };
    }

    const caps = provider.getCapabilities();
    if (requests.length === 0) {
      return {
        feedConfigured: true,
        feedMode: caps.supportedModes[0] ?? 'UNCONFIGURED',
        providerName: caps.displayName,
        lastUpdatedAt: null,
        staleWarning: null,
        message: `${caps.displayName} connected.`,
        quotesByKey: {},
        pricesByKey: {},
      };
    }

    try {
      const batch = await this.getBatchQuotes(requests);
      const quotesByKey: Record<string, NormalizedMarketQuote | null> = {};
      const pricesByKey: Record<string, number | undefined> = {};
      let latestIso: string | null = null;
      let anyStale = false;

      for (const req of requests) {
        const key = `${req.exchange}:${req.symbol.trim().toUpperCase()}`;
        quotesByKey[key] = null;
      }

      for (const quote of batch.items) {
        const key = `${quote.exchange}:${quote.symbol.trim().toUpperCase()}`;
        quotesByKey[key] = quote;
        if (quote.lastPrice !== null) {
          pricesByKey[key] = quote.lastPrice;
        }
        const ts = quote.provenance.exchangeTimestamp ?? quote.provenance.marketTimestamp;
        if (!latestIso || ts > latestIso) {
          latestIso = ts;
        }
        if (quote.freshness === 'STALE') {
          anyStale = true;
        }
      }

      const firstMode = batch.items[0]?.provenance.feedMode ?? caps.supportedModes[0] ?? 'UNCONFIGURED';
      return {
        feedConfigured: true,
        feedMode: firstMode,
        providerName: caps.displayName,
        lastUpdatedAt: latestIso,
        staleWarning: anyStale ? this.buildStaleWarning('STALE', latestIso) : null,
        message:
          batch.unavailable.length > 0
            ? 'Some holdings or watchlist symbols currently have unavailable quotes.'
            : `${caps.displayName} quotes synced.`,
        quotesByKey,
        pricesByKey,
      };
    } catch (err) {
      const quotesByKey: Record<string, NormalizedMarketQuote | null> = {};
      for (const req of requests) {
        quotesByKey[`${req.exchange}:${req.symbol.trim().toUpperCase()}`] = null;
      }
      return {
        feedConfigured: true,
        feedMode: caps.supportedModes[0] ?? 'UNCONFIGURED',
        providerName: caps.displayName,
        lastUpdatedAt: null,
        staleWarning: null,
        message: err instanceof Error ? err.message : 'Market data temporarily unavailable.',
        quotesByKey,
        pricesByKey: {},
      };
    }
  }

  async getProviderStatusReport(): Promise<{
    activeProviderId: string;
    runtimeFeedConfigured: boolean;
    allowedModes: DataFeedMode[];
    providers: Array<ProviderCapabilities & { health: ProviderHealthStatus }>;
    cache: CacheDiagnostics;
  }> {
    const [capabilities, healthList] = await Promise.all([
      Promise.resolve(this.registry.listCapabilities()),
      this.registry.getAllHealthStatuses(),
    ]);
    const healthById = new Map(healthList.map((h) => [h.providerId, h]));

    const providers = capabilities.map((cap) => ({
      ...cap,
      health: healthById.get(cap.providerId) ?? {
        providerId: cap.providerId,
        configured: cap.isConfigured,
        operational: false,
        feedMode: 'UNCONFIGURED' as const,
        checkedAt: new Date().toISOString(),
        message: 'Health status unavailable.',
      },
    }));

    return {
      activeProviderId: this.registry.getActiveProviderId(),
      runtimeFeedConfigured: Boolean(this.registry.getVerifiedRuntimeProvider()),
      allowedModes: this.registry.getAllowedModes(),
      providers,
      cache: this.cache.getDiagnostics(),
    };
  }
}
