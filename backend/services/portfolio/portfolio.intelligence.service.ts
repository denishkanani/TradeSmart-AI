import type { AngelOneMarketDataService } from '../angelone/angelone-market-data.service';
import type { AngelOneSessionService } from '../angelone/angelone-session.service';
/**
 * @fileoverview Unified Phase 10 Portfolio Intelligence Service.
 * Orchestrates verified Phase 5 market quotes & historical candles, Phase 9 exposure analysis,
 * Phase 10 transaction ledger accounting, deterministic performance metrics (constant-share historical return, XIRR),
 * benchmark comparisons (NIFTY 50, SENSEX, BANK NIFTY), informational alert evaluation,
 * performance snapshot persistence, and evidence-grounded AI portfolio explanations.
 */

import type { PersistenceRepository } from '../../db/repository.types';
import type {
  PortfolioTrackerEntity,
  SubscriptionTier,
  TrackedHoldingEntity,
} from '../../models/entities';
import type {
  InstrumentDirectoryRecord,
  MarketDataProvenance,
  NormalizedMarketQuote,
  NormalizedOhlcvBar,
} from '../../providers/market_data/types';
import type { AiIntelligenceService } from '../ai/ai.service';
import type { EvidenceReferenceItem } from '../ai/ai.types';
import type { MarketDataService } from '../market_data/marketData.service';
import { toIstDateString } from '../risk/risk.normalization';
import { evaluatePortfolioAlertRules } from './portfolio.alerts';
import {
  buildPortfolioBenchmarkComparison,
  resolveBenchmarkDefinition,
} from './portfolio.benchmark';
import {
  MANDATORY_PORTFOLIO_DISCLAIMER,
  type PortfolioAiExplanationResult,
  type PortfolioAlertEvaluationSummary,
  type PortfolioAnalyticsPeriod,
  type PortfolioBenchmarkCode,
  type PortfolioBenchmarkComparison,
  type PortfolioPerformanceReport,
} from './portfolio.intelligence.types';
import {
  buildPortfolioPerformanceReport,
  resolvePortfolioPeriodDays,
} from './portfolio.performance';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class PortfolioIntelligenceService {
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries = 200;

  constructor(
    private readonly repository: PersistenceRepository,
    private readonly marketData: MarketDataService,
    private readonly aiService?: AiIntelligenceService,
    cacheTtlSeconds = 60,
    private readonly angelOneMarketData?: AngelOneMarketDataService,
    private readonly angelOneSessionService?: AngelOneSessionService,
    // Explicit test-only bridge for legacy integration fixtures. Production callers
    // must use the authenticated Angel One session and never generic-provider fallback.
    private readonly allowLegacyProviderFallbackForTests = false,
  ) {
    this.cacheTtlMs = Math.max(5, cacheTtlSeconds) * 1000;
  }

  invalidatePortfolioCache(portfolioId: string): void {
    // Cache keys are user-scoped: <userId>:<portfolioId>:<kind>:<period>.
    // Match the delimited portfolio segment so mutations invalidate every
    // performance and benchmark entry for this portfolio without crossing IDs.
    const marker = `:${portfolioId}:`;
    for (const key of this.cache.keys()) {
      if (key.includes(marker)) {
        this.cache.delete(key);
      }
    }
  }

  private getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private setCached<T>(key: string, value: T): void {
    if (this.cache.size >= this.maxCacheEntries) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(key, { value, expiresAt: Date.now() + this.cacheTtlMs });
  }

  async getPortfolioHoldingQuoteFeed(
    holdings: Array<Pick<TrackedHoldingEntity, 'exchange' | 'symbol'>>,
    userId: string,
  ) {
    const emptyResult = {
      feedConfigured: false,
      feedMode: 'UNCONFIGURED' as const,
      providerName: null,
      lastUpdatedAt: null,
      staleWarning: null,
      message: 'Angel One market data is not configured for this user.',
      quotesByKey: {} as Record<string, NormalizedMarketQuote | null>,
      pricesByKey: {} as Record<string, number | undefined>,
    };

    // Production authenticated portfolio summaries never fall back to another provider.
    // A narrowly-scoped test-only bridge keeps legacy provider fixtures useful without
    // weakening the real authenticated Angel One boundary.
    const useLegacyTestFeed = async (message: string) => {
      if (!this.allowLegacyProviderFallbackForTests) {
        return { ...emptyResult, message };
      }
      const { quotesByKey } = await this.loadQuotesAndInstruments(holdings);
      const pricesByKey: Record<string, number | undefined> = {};
      for (const [key, quote] of Object.entries(quotesByKey)) {
        if (quote && typeof quote.lastPrice === 'number' && Number.isFinite(quote.lastPrice) && quote.lastPrice > 0) {
          pricesByKey[key] = quote.lastPrice;
        }
      }
      const quoteList = Object.values(quotesByKey).filter((quote): quote is NormalizedMarketQuote => quote !== null);
      const lastUpdatedAt = quoteList.reduce<string | null>((latest, quote) => {
        const timestamp = quote.provenance.exchangeTimestamp ?? quote.provenance.marketTimestamp;
        return timestamp && (!latest || timestamp > latest) ? timestamp : latest;
      }, null);
      return {
        feedConfigured: quoteList.length > 0,
        feedMode: quoteList[0]?.provenance.feedMode ?? 'UNCONFIGURED' as const,
        providerName: quoteList[0]?.provenance.sourceName ?? null,
        lastUpdatedAt,
        staleWarning: quoteList.some((quote) => quote.freshness === 'STALE' || quote.freshness === 'UNAVAILABLE')
          ? 'One or more legacy test-feed quotes are stale or unavailable.' : null,
        message: quoteList.length > 0 ? 'Legacy market-data fixture loaded for automated tests.' : message,
        quotesByKey,
        pricesByKey,
      };
    };

    if (!this.angelOneMarketData || !this.angelOneSessionService || !userId) {
      return useLegacyTestFeed('Angel One market data is not configured for this user.');
    }

    const activeSession = this.angelOneSessionService.getSafeSession(userId);

    if (!activeSession?.connected) {
      return useLegacyTestFeed('Angel One session is not connected or has expired. Reconnect to load portfolio quotes.');
    }

    const { quotesByKey } = await this.loadQuotesAndInstruments(holdings, userId);
    const pricesByKey: Record<string, number | undefined> = {};

    let lastUpdatedAt: string | null = null;
    let unavailableCount = 0;

    for (const [key, quote] of Object.entries(quotesByKey)) {
      if (!quote || quote.lastPrice === null) {
        unavailableCount++;
        continue;
      }

      pricesByKey[key] = quote.lastPrice;

      const timestamp =
        quote.provenance.exchangeTimestamp ??
        quote.provenance.marketTimestamp;

      if (timestamp && (!lastUpdatedAt || timestamp > lastUpdatedAt)) {
        lastUpdatedAt = timestamp;
      }
    }

    return {
      feedConfigured: true,
      feedMode: 'DELAYED' as const,
      providerName: 'Angel One SmartAPI',
      lastUpdatedAt,
      staleWarning:
        unavailableCount > 0
          ? `${unavailableCount} holding quote(s) are currently unavailable.`
          : null,
      message:
        unavailableCount === 0
          ? 'Angel One SmartAPI quotes loaded. Prices may be delayed.'
          : Object.keys(pricesByKey).length === 0
            ? 'Angel One session is connected, but no holding quotes were returned. Check instrument resolution and broker market-data access.'
            : `${unavailableCount} holding quote(s) are unavailable. Available Angel One quotes may be delayed.`,
      quotesByKey,
      pricesByKey,
    };
  }
  private async loadQuotesAndInstruments(
    holdings: Array<Pick<TrackedHoldingEntity, 'exchange' | 'symbol'>>,
    userId?: string,
  ): Promise<{
    quotesByKey: Record<string, NormalizedMarketQuote | null>;
    instrumentsByKey: Record<string, InstrumentDirectoryRecord | null>;
  }> {
    const uniqueInstruments = new Map<
      string,
      { exchange: 'NSE' | 'BSE'; symbol: string }
    >();

    for (const holding of holdings) {
      const exchange = holding.exchange;
      const symbol = holding.symbol.trim().toUpperCase().replace(/-EQ$/, '');
      if (exchange !== 'NSE' && exchange !== 'BSE') continue;
      if (!symbol) continue;

      uniqueInstruments.set(`${exchange}:${symbol}`, { exchange, symbol });
    }

    const list = [...uniqueInstruments.values()];
    const quotesByKey: Record<string, NormalizedMarketQuote | null> = {};
    const instrumentsByKey: Record<string, InstrumentDirectoryRecord | null> = {};

    if (list.length === 0) {
      return { quotesByKey, instrumentsByKey };
    }

    // Authenticated user-specific Angel One quotes take precedence.
    // Check the user's in-memory session BEFORE resolving the public instrument
    // master or making any broker request. A disconnected user must not trigger
    // network work, and production must never fall through to a shared provider.
    if (userId) {
      const activeSession = this.angelOneSessionService?.getSafeSession(userId);
      if (!activeSession?.connected) {
        if (!this.allowLegacyProviderFallbackForTests) {
          for (const item of list) {
            const key = `${item.exchange}:${item.symbol}`;
            quotesByKey[key] = null;
            instrumentsByKey[key] = null;
          }
          return { quotesByKey, instrumentsByKey };
        }
        // Test-only legacy fixture path: do not attempt Angel One instrument
        // resolution without a connected user session.
      } else if (this.angelOneMarketData) {
      for (const item of list) {
        const key = `${item.exchange}:${item.symbol}`;
        quotesByKey[key] = null;
        instrumentsByKey[key] = null;
      }

      let angelOneQuotesResolved = false;

      try {
        const resolved = await this.angelOneMarketData.resolveCashEquityInstruments(list);
        const tokenToInstrument = new Map<string, (typeof resolved.instruments)[number]>();
        const exchangeTokens: Record<string, string[]> = {};

        for (const instrument of resolved.instruments) {
          const exchange = instrument.exch_seg as 'NSE' | 'BSE';
          const symbol = instrument.symbol.trim().toUpperCase().replace(/-EQ$/, '');
          const key = `${exchange}:${symbol}`;

          tokenToInstrument.set(instrument.token, instrument);
          exchangeTokens[exchange] ??= [];
          exchangeTokens[exchange].push(instrument.token);

          const now = new Date().toISOString();
          const provenance: MarketDataProvenance = {
            sourceId: 'ANGEL_ONE',
            sourceName: 'Angel One SmartAPI Instrument Master',
            feedMode: 'DELAYED' as MarketDataProvenance['feedMode'],
            isLive: false,
            isDelayed: true,
            delayMinutes: null,
            marketTimestamp: now,
            fetchedAt: now,
            receivedAt: now,
            timezone: 'Asia/Kolkata',
            disclaimer: 'Instrument metadata from Angel One. Market prices are informational and not an execution quote.',
          };

          instrumentsByKey[key] = {
            instrumentId: key,
            exchange,
            symbol,
            companyName: instrument.name || symbol,
            instrumentType: 'EQUITY' as InstrumentDirectoryRecord['instrumentType'],
            isin: null,
            exchangeToken: instrument.token,
            tradingStatus: 'UNKNOWN',
            sector: null,
            directoryUpdatedAt: now,
            provenance,
          };
        }

        if (Object.keys(exchangeTokens).length > 0) {
          const raw = await this.angelOneMarketData.getQuotes(
            userId,
            'FULL',
            exchangeTokens,
          );

          const payload = raw as {
            fetched?: unknown[];
            data?: { fetched?: unknown[] };
          } | null;

          const rows = Array.isArray(payload)
            ? payload
            : Array.isArray(payload?.fetched)
              ? payload.fetched
              : Array.isArray(payload?.data?.fetched)
                ? payload.data.fetched
                : [];

          const toNumber = (value: unknown): number | null => {
            if (typeof value === 'number') {
              return Number.isFinite(value) ? value : null;
            }
            if (typeof value !== 'string' || value.trim() === '') return null;
            const parsed = Number(value);
            return Number.isFinite(parsed) ? parsed : null;
          };

          const now = new Date().toISOString();

          for (const rawRow of rows) {
            if (!rawRow || typeof rawRow !== 'object') continue;
            const row = rawRow as Record<string, unknown>;
            const token = String(row.symbolToken ?? row.token ?? '');
            const instrument = tokenToInstrument.get(token);
            if (!instrument) continue;

            const exchange = instrument.exch_seg as 'NSE' | 'BSE';
            const symbol = instrument.symbol.trim().toUpperCase().replace(/-EQ$/, '');
            const key = `${exchange}:${symbol}`;

            const lastPrice = toNumber(row.ltp);
            const previousClose = toNumber(row.close);
            const change = toNumber(row.netChange) ??
              (lastPrice !== null && previousClose !== null
                ? lastPrice - previousClose
                : null);
            const changePercent = toNumber(row.percentChange) ??
              (change !== null && previousClose !== null && previousClose !== 0
                ? (change / previousClose) * 100
                : null);

            const provenance: MarketDataProvenance = {
              sourceId: 'ANGEL_ONE',
              sourceName: 'Angel One SmartAPI FULL Quote',
              feedMode: 'DELAYED' as MarketDataProvenance['feedMode'],
              isLive: false,
              isDelayed: true,
              delayMinutes: null,
              marketTimestamp: now,
              fetchedAt: now,
              receivedAt: now,
              timezone: 'Asia/Kolkata',
              disclaimer: 'Angel One REST quote snapshot. Not a guaranteed real-time execution price.',
            };

            quotesByKey[key] = {
              instrumentId: key,
              exchange,
              symbol,
              companyName: instrument.name || symbol,
              instrumentType: 'EQUITY' as NormalizedMarketQuote['instrumentType'],
              currency: 'INR',
              lastPrice,
              previousClose,
              change,
              changePercent,
              open: toNumber(row.open),
              high: toNumber(row.high),
              low: toNumber(row.low),
              volume: toNumber(row.tradeVolume ?? row.totalTradedVolume),
              freshness: lastPrice === null ? 'UNAVAILABLE' : 'DELAYED',
              isCached: false,
              cachedAt: null,
              provenance,
            };
          }
        }

        angelOneQuotesResolved = Object.values(quotesByKey).some(
          (quote): quote is NormalizedMarketQuote => quote !== null,
        );
      } catch {
        // Keep unresolved quotes null. Never use another provider for this user.
      }

      // When Angel One cannot produce any quotes (session not connected,
      // instrument resolution failure, or broker API error), fall through to
      // the legacy provider path in test mode so legacy test fixtures remain
      // usable. Production authenticated callers never fall back: they get
      // honest null quotes instead of a silent demo-provider substitution.
      if (angelOneQuotesResolved || !this.allowLegacyProviderFallbackForTests) {
        return { quotesByKey, instrumentsByKey };
      }
      }
    }

    // Legacy generic provider path is retained only for callers without a user context,
    // plus the explicitly enabled test-only bridge above.
    try {
      const feed = await this.marketData.getVerifiedQuotesMap(list);
      for (const [key, quote] of Object.entries(feed.quotesByKey)) {
        quotesByKey[key] = quote;
      }
    } catch {
      // Honest null quotes when the provider is unavailable.
    }

    await Promise.all(
      list.map(async (item) => {
        const key = `${item.exchange}:${item.symbol}`;
        try {
          instrumentsByKey[key] = await this.marketData.getInstrument(
            item.exchange,
            item.symbol,
          );
        } catch {
          instrumentsByKey[key] = null;
        }
      }),
    );

    return { quotesByKey, instrumentsByKey };
  }
  private async loadHistoricalBars(
    holdings: TrackedHoldingEntity[],
    period: PortfolioAnalyticsPeriod,
    userId?: string,
  ): Promise<Record<string, NormalizedOhlcvBar[] | undefined>> {
    const unique = new Map<string, { exchange: 'NSE' | 'BSE'; symbol: string }>();

    for (const holding of holdings) {
      const symbol = holding.symbol.trim().toUpperCase();
      const key = `${holding.exchange}:${symbol}`;

      if (!unique.has(key)) {
        unique.set(key, {
          exchange: holding.exchange,
          symbol,
        });
      }
    }

    const barsByKey: Record<string, NormalizedOhlcvBar[] | undefined> = {};

    // Authenticated portfolio users must use their own Angel One session.
    // Never silently fall back to the generic market-data provider in production.
    // The explicitly enabled test-only bridge may use the deterministic fixture
    // provider when no Angel One session exists, matching the quote-feed test path.
    const userSession = userId
      ? this.angelOneSessionService?.getSafeSession(userId)
      : undefined;
    const hasConnectedAngelOneSession = Boolean(userId && userSession?.connected);

    if (
      userId &&
      !hasConnectedAngelOneSession &&
      !this.allowLegacyProviderFallbackForTests
    ) {
      return barsByKey;
    }

    if (userId && hasConnectedAngelOneSession) {
      if (!this.angelOneMarketData || !this.angelOneSessionService) {
        return barsByKey;
      }

      if (unique.size === 0) {
        return barsByKey;
      }

      try {
        const requested = [...unique.values()];
        const resolved = await this.angelOneMarketData.resolveCashEquityInstruments(
          requested,
        );

        const instrumentsByKey = new Map<string, (typeof resolved.instruments)[number]>();

        for (const instrument of resolved.instruments) {
          const symbol = instrument.symbol.trim().toUpperCase().replace(/-EQ$/, '');
          instrumentsByKey.set(`${instrument.exch_seg}:${symbol}`, instrument);
        }

        const days = resolvePortfolioPeriodDays(period);
        const rangeDays = days === null
          ? 2000
          : Math.min(2000, Math.max(45, days + 20));

        const formatIstDate = (date: Date): string => {
          const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).formatToParts(date);

          const year = parts.find((part) => part.type === 'year')?.value;
          const month = parts.find((part) => part.type === 'month')?.value;
          const day = parts.find((part) => part.type === 'day')?.value;

          return `${year}-${month}-${day}`;
        };

        const now = new Date();
        const from = new Date(now.getTime() - rangeDays * 24 * 60 * 60 * 1000);
        const fromDate = `${formatIstDate(from)} 09:15`;
        const toDate = `${formatIstDate(now)} 15:30`;

        await Promise.all(
          [...unique.entries()].map(async ([key, holding]) => {
            const instrumentKey = `${holding.exchange}:${holding.symbol.replace(/-EQ$/, '')}`;
            const instrument = instrumentsByKey.get(instrumentKey);

            if (!instrument?.token) {
              return;
            }

            try {
              const rawPayload: unknown =
                await this.angelOneMarketData!.getHistoricalCandles(userId, {
                  exchange: instrument.exch_seg,
                  symbolToken: instrument.token,
                  interval: 'ONE_DAY',
                  fromDate,
                  toDate,
                });

              if (!Array.isArray(rawPayload)) {
                return;
              }

              const parsed: NormalizedOhlcvBar[] = [];

              for (const row of rawPayload) {
                let rawTimestamp: unknown;
                let rawOpen: unknown;
                let rawHigh: unknown;
                let rawLow: unknown;
                let rawClose: unknown;
                let rawVolume: unknown;

                if (Array.isArray(row)) {
                  [rawTimestamp, rawOpen, rawHigh, rawLow, rawClose, rawVolume] = row;
                } else if (row && typeof row === 'object') {
                  const candle = row as Record<string, unknown>;
                  rawTimestamp = candle.timestamp ?? candle.time;
                  rawOpen = candle.open;
                  rawHigh = candle.high;
                  rawLow = candle.low;
                  rawClose = candle.close;
                  rawVolume = candle.volume;
                } else {
                  continue;
                }

                if (
                  typeof rawTimestamp !== 'string' &&
                  typeof rawTimestamp !== 'number'
                ) {
                  continue;
                }

                let timestampInput = String(rawTimestamp).trim();

                // Angel One candle timestamps without an offset are IST.
                if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(timestampInput)) {
                  timestampInput = timestampInput.replace(' ', 'T') + '+05:30';
                } else if (
                  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(timestampInput)
                ) {
                  timestampInput += '+05:30';
                }

                const timestampDate = new Date(timestampInput);
                const open = Number(rawOpen);
                const high = Number(rawHigh);
                const low = Number(rawLow);
                const close = Number(rawClose);
                const volume =
                  rawVolume === null ||
                  rawVolume === undefined ||
                  rawVolume === ''
                    ? null
                    : Number(rawVolume);

                if (
                  !Number.isFinite(timestampDate.getTime()) ||
                  !Number.isFinite(open) ||
                  !Number.isFinite(high) ||
                  !Number.isFinite(low) ||
                  !Number.isFinite(close) ||
                  open <= 0 ||
                  high <= 0 ||
                  low <= 0 ||
                  close <= 0 ||
                  (volume !== null && (!Number.isFinite(volume) || volume < 0)) ||
                  high < Math.max(open, close) ||
                  low > Math.min(open, close) ||
                  high < low
                ) {
                  continue;
                }

                parsed.push({
                  timestamp: timestampDate.toISOString(),
                  open: Number(open.toFixed(4)),
                  high: Number(high.toFixed(4)),
                  low: Number(low.toFixed(4)),
                  close: Number(close.toFixed(4)),
                  volume: volume === null ? null : Math.trunc(volume),
                });
              }

              parsed.sort(
                (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
              );

              const deduplicated = new Map<string, NormalizedOhlcvBar>();
              for (const candle of parsed) {
                deduplicated.set(candle.timestamp, candle);
              }

              const candles = [...deduplicated.values()];
              if (candles.length > 0) {
                barsByKey[key] = candles;
              }
            } catch {
              // Keep this holding's history unavailable; never fabricate candles.
            }
          }),
        );
      } catch {
        // Instrument resolution/session history failure remains explicitly unavailable.
      }

      return barsByKey;
    }

    // Legacy non-user-scoped callers retain the existing generic provider path.
    const days = resolvePortfolioPeriodDays(period);
    const limit = days !== null ? Math.min(400, Math.max(45, days + 20)) : 400;

    await Promise.all(
      [...unique.entries()].map(async ([key, instrument]) => {
        try {
          const result = await this.marketData.getHistoricalCandles(
            instrument.exchange,
            instrument.symbol,
            '1D',
            limit,
          );

          if (result.candles && result.candles.length > 0) {
            barsByKey[key] = result.candles;
          }
        } catch {
          // Honest unavailable historical candles remain undefined.
        }
      }),
    );

    return barsByKey;
  }
  async getPortfolioPerformance(input: {
    portfolio: PortfolioTrackerEntity;
    userId?: string;
    period: PortfolioAnalyticsPeriod;
    persistSnapshot?: boolean;
    bypassCache?: boolean;
  }): Promise<PortfolioPerformanceReport> {
    const cacheKey = `${input.userId ?? "anonymous"}:${input.portfolio.id}:perf:${input.period}`;
    if (!input.bypassCache) {
      const cached = this.getCached<PortfolioPerformanceReport>(cacheKey);
      if (cached) return cached;
    }

    const [holdings, transactions, snapshots] = await Promise.all([
      this.repository.listPortfolioHoldings(input.portfolio.id),
      this.repository.listPortfolioTransactions(input.portfolio.id, { limit: 500 }),
      this.repository.listPortfolioPerformanceSnapshots(input.portfolio.id, 90),
    ]);

    const [{ quotesByKey, instrumentsByKey }, historicalBarsByKey] = await Promise.all([
      this.loadQuotesAndInstruments(holdings, input.userId),
      this.loadHistoricalBars(holdings, input.period, input.userId),
    ]);

    const report = buildPortfolioPerformanceReport({
      portfolio: input.portfolio,
      holdings,
      transactions,
      quotesByKey,
      instrumentsByKey,
      historicalBarsByKey,
      snapshots,
      period: input.period,
    });

    // Optionally persist a daily snapshot for historical snapshot tracking
    if (input.persistSnapshot !== false && holdings.length > 0 && this.repository.isConfigured) {
      const snapshotDate = toIstDateString(report.valuedAt) ?? report.valuedAt.slice(0, 10);
      try {
        await this.repository.upsertPortfolioPerformanceSnapshot({
          portfolioId: input.portfolio.id,
          userId: input.portfolio.userId,
          snapshotDate,
          investedCapitalInr: report.summary.investedCapitalInr.toFixed(2),
          estimatedMarketValueInr:
            report.summary.estimatedMarketValueInr !== null
              ? report.summary.estimatedMarketValueInr.toFixed(2)
              : null,
          unrealizedPnlInr:
            report.summary.unrealizedPnlInr !== null
              ? report.summary.unrealizedPnlInr.toFixed(2)
              : null,
          realizedPnlInr: report.summary.realizedPnlInr.toFixed(2),
          dividendIncomeInr: report.summary.dividendIncomeInr.toFixed(2),
          valuationComplete: report.summary.valuationComplete,
          dataFreshness: report.freshness.overallStatus,
          metadata: {
            holdingCount: report.summary.holdingCount,
            pricedHoldingCount: report.summary.pricedHoldingCount,
            simpleReturnPct: report.summary.simpleReturnPct,
          },
        });
      } catch {
        // Never break read analytics if snapshot persistence fails
      }
    }

    this.setCached(cacheKey, report);
    return report;
  }

  async getPortfolioBenchmarkComparison(input: {
    portfolio: PortfolioTrackerEntity;
    userId?: string;
    benchmarkCode: PortfolioBenchmarkCode;
    period: PortfolioAnalyticsPeriod;
  }): Promise<PortfolioBenchmarkComparison> {
    const cacheKey = `${input.userId ?? "anonymous"}:${input.portfolio.id}:bench:${input.benchmarkCode}:${input.period}`;
    const cached = this.getCached<PortfolioBenchmarkComparison>(cacheKey);
    if (cached) return cached;

    const perf = await this.getPortfolioPerformance({
      portfolio: input.portfolio,
      period: input.period,
      persistSnapshot: false,
      userId: input.userId,
    });

    const def = resolveBenchmarkDefinition(input.benchmarkCode);
    const days = resolvePortfolioPeriodDays(input.period);
    const limit = days !== null ? Math.min(400, Math.max(45, days + 20)) : 400;

    let benchmarkBars: NormalizedOhlcvBar[] | null = null;
    let benchmarkProvenance: MarketDataProvenance | null = null;
    let resolvedSymbol = def.primarySymbol;
    let unavailableReason: string | null = null;

    for (const candidate of def.candidateSymbols) {
      try {
        const res = await this.marketData.getHistoricalCandles(
          def.exchange,
          candidate,
          '1D',
          limit,
        );
        if (res.candles && res.candles.length >= 2) {
          benchmarkBars = res.candles;
          benchmarkProvenance = res.provenance;
          resolvedSymbol = candidate;
          break;
        }
      } catch (err) {
        unavailableReason =
          err instanceof Error
            ? err.message
            : `Historical candles unavailable for ${def.label}.`;
      }
    }

    const comparison = buildPortfolioBenchmarkComparison({
      portfolioId: input.portfolio.id,
      portfolioName: input.portfolio.name,
      period: input.period,
      benchmarkCode: input.benchmarkCode,
      portfolioDailySeries: perf.dailySeries,
      benchmarkBars,
      benchmarkProvenance,
      resolvedBenchmarkSymbol: resolvedSymbol,
      unavailableReason,
    });

    this.setCached(cacheKey, comparison);
    return comparison;
  }

  async evaluateAlerts(input: {
    portfolio: PortfolioTrackerEntity;
    userId: string;
  }): Promise<PortfolioAlertEvaluationSummary> {
    const report = await this.getPortfolioPerformance({
      portfolio: input.portfolio,
      period: '1M',
      persistSnapshot: false,
      bypassCache: true,
      userId: input.userId,
    });

    return evaluatePortfolioAlertRules({
      repository: this.repository,
      userId: input.userId,
      report,
    });
  }

  async generateAiPortfolioExplanation(input: {
    portfolio: PortfolioTrackerEntity;
    userId: string;
    tier: SubscriptionTier;
    period: PortfolioAnalyticsPeriod;
    benchmarkCode?: PortfolioBenchmarkCode;
    focusPrompt?: string;
  }): Promise<PortfolioAiExplanationResult> {
    const report = await this.getPortfolioPerformance({
      portfolio: input.portfolio,
      period: input.period,
      persistSnapshot: false,
      userId: input.userId,
    });

    const evidenceSummary = {
      holdingCount: report.summary.holdingCount,
      pricedHoldingCount: report.summary.pricedHoldingCount,
      valuationComplete: report.summary.valuationComplete,
      dataCoveragePct: report.summary.dataCoveragePct,
      hasTransactions: report.summary.transactionCount > 0,
    };

    if (report.summary.holdingCount === 0) {
      return {
        status: 'INSUFFICIENT_DATA',
        providerId: 'none',
        modelId: 'none',
        portfolioId: input.portfolio.id,
        generatedAt: new Date().toISOString(),
        disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
        summary: null,
        performanceDrivers: [],
        concentrationAndExposureNotes: [],
        dataLimitationsAndCaveats: ['No manually tracked holdings are recorded in this portfolio.'],
        educationalTakeaways: [],
        citedMetrics: [],
        reason: 'Add at least one tracked holding before requesting an AI portfolio explanation.',
        evidenceSummary,
      };
    }

    if (!this.aiService) {
      return {
        status: 'UNCONFIGURED',
        providerId: 'unconfigured',
        modelId: 'unconfigured',
        portfolioId: input.portfolio.id,
        generatedAt: new Date().toISOString(),
        disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
        summary: null,
        performanceDrivers: [],
        concentrationAndExposureNotes: [],
        dataLimitationsAndCaveats: report.assumptionsAndLimitations,
        educationalTakeaways: [],
        citedMetrics: [],
        reason:
          'AI explanation service is not configured on this server. Deterministic portfolio metrics remain fully available.',
        evidenceSummary,
      };
    }

    let benchmarkSummary: Record<string, unknown> | null = null;
    if (input.benchmarkCode) {
      const bench = await this.getPortfolioBenchmarkComparison({
        portfolio: input.portfolio,
        benchmarkCode: input.benchmarkCode,
        period: input.period,
        userId: input.userId,
      });
      benchmarkSummary = {
        benchmarkLabel: bench.benchmarkLabel,
        status: bench.status,
        portfolioReturnPct: bench.portfolioReturnPct,
        benchmarkReturnPct: bench.benchmarkReturnPct,
        relativeDifferencePctPoints: bench.relativeDifferencePctPoints,
        alignedTradingDays: bench.alignedTradingDays,
      };
    }

    const validatedMetrics: Record<string, unknown> = {
      portfolioName: report.portfolio.name,
      period: report.period,
      holdingCount: report.summary.holdingCount,
      pricedHoldingCount: report.summary.pricedHoldingCount,
      unpricedHoldingCount: report.summary.unpricedHoldingCount,
      investedCapitalInr: report.summary.investedCapitalInr,
      estimatedMarketValueInr: report.summary.estimatedMarketValueInr,
      unrealizedPnlInr: report.summary.unrealizedPnlInr,
      unrealizedPnlPct: report.summary.unrealizedPnlPct,
      realizedPnlInr: report.summary.realizedPnlInr,
      dividendIncomeInr: report.summary.dividendIncomeInr,
      totalChargesInr: report.summary.totalChargesInr,
      totalGainLossInr: report.summary.totalGainLossInr,
      simpleReturnPct: report.summary.simpleReturnPct,
      constantShareHistoricalReturnPct: report.returnMetrics.timeWeightedReturn.valuePct,
      xirrPct: report.returnMetrics.moneyWeightedReturnXirr.valuePct,
      dataCoveragePct: report.summary.dataCoveragePct,
      concentration: {
        largestHoldingSymbol: report.allocation.concentration.largestHoldingSymbol,
        largestHoldingPct: report.allocation.concentration.largestHoldingPct,
        top5HoldingsPct: report.allocation.concentration.top5HoldingsPct,
        hhiScore: report.allocation.concentration.hhiScore,
        concentrationTier: report.allocation.concentration.concentrationTier,
      },
      topPerformers: report.topPerformers.map((h) => ({
        symbol: h.symbol,
        unrealizedPnlPct: h.unrealizedPnlPct,
        allocationPct: h.allocationPct,
      })),
      worstPerformers: report.worstPerformers.map((h) => ({
        symbol: h.symbol,
        unrealizedPnlPct: h.unrealizedPnlPct,
        allocationPct: h.allocationPct,
      })),
      sectorAllocations: report.allocation.sectorAllocations.slice(0, 6).map((s) => ({
        sector: s.label,
        allocationPct: s.allocationPct,
      })),
      ...(benchmarkSummary ? { benchmarkComparison: benchmarkSummary } : {}),
      dataLimitations: report.assumptionsAndLimitations,
    };

    // Collect every deterministic number into verifiedNumberPool so the AI validator allows citing them accurately
    const verifiedNumberPool: number[] = [];
    const collectNumbers = (obj: unknown): void => {
      if (typeof obj === 'number' && Number.isFinite(obj)) {
        verifiedNumberPool.push(obj);
      } else if (Array.isArray(obj)) {
        for (const item of obj) collectNumbers(item);
      } else if (obj && typeof obj === 'object') {
        for (const val of Object.values(obj as Record<string, unknown>)) {
          collectNumbers(val);
        }
      }
    };
    collectNumbers(validatedMetrics);

    const evidenceItems: EvidenceReferenceItem[] = [
      {
        evidenceId: `EV-PORT-${input.portfolio.id.slice(0, 8)}`,
        sourceProvider: 'TradeSmart AI Deterministic Portfolio Engine',
        instrumentId: `PORTFOLIO:${input.portfolio.id}`,
        exchange: 'ALL',
        dataType: 'DETERMINISTIC_PORTFOLIO_METRICS',
        observationTimestamp: report.valuedAt,
        feedMode: 'CALCULATED',
        isLive: false,
        isDelayed:
          report.freshness.overallStatus === 'DELAYED' || report.freshness.staleSymbols.length > 0,
        candleDateRange:
          report.dailySeries.length > 0
            ? {
                from: report.dailySeries[0].date,
                to: report.dailySeries[report.dailySeries.length - 1].date,
                count: report.dailySeries.length,
              }
            : null,
        freshness: 'CALCULATED',
        summary: `Deterministic portfolio valuation for ${report.portfolio.name}: ${report.summary.holdingCount} holdings, invested ₹${report.summary.investedCapitalInr}, coverage ${report.summary.dataCoveragePct}%.`,
        verifiedNumbers: verifiedNumberPool.slice(0, 40),
      },
    ];

    const allowedInstrumentIds = report.holdings.map((h) => h.instrumentId);

    const aiRes = await this.aiService.explainValidatedPortfolioIntelligence({
      userId: input.userId,
      tier: input.tier,
      portfolioId: input.portfolio.id,
      portfolioName: input.portfolio.name,
      validatedMetrics,
      evidenceReferences: evidenceItems,
      allowedInstrumentIds,
      verifiedNumberPool,
      focusPrompt: input.focusPrompt,
    });

    const citedMetrics: Array<{ label: string; value: string }> = [
      { label: 'Invested Capital', value: `₹${report.summary.investedCapitalInr.toLocaleString('en-IN')}` },
      {
        label: 'Estimated Market Value',
        value:
          report.summary.estimatedMarketValueInr !== null
            ? `₹${report.summary.estimatedMarketValueInr.toLocaleString('en-IN')}`
            : 'Unavailable (partial quotes)',
      },
      {
        label: 'Unrealized P&L',
        value:
          report.summary.unrealizedPnlInr !== null
            ? `₹${report.summary.unrealizedPnlInr.toLocaleString('en-IN')} (${report.summary.unrealizedPnlPct ?? 0}%)`
            : 'Unavailable',
      },
      {
        label: 'Realized P&L',
        value: `₹${report.summary.realizedPnlInr.toLocaleString('en-IN')}`,
      },
      {
        label: 'Dividend Income',
        value: `₹${report.summary.dividendIncomeInr.toLocaleString('en-IN')}`,
      },
      {
        label: 'HHI Concentration',
        value:
          report.allocation.concentration.hhiScore !== null
            ? `${report.allocation.concentration.hhiScore} (${report.allocation.concentration.concentrationLabel})`
            : 'Unavailable',
      },
    ];

    if (aiRes.status === 'GENERATED') {
      return {
        status: 'AVAILABLE',
        providerId: aiRes.providerId,
        modelId: aiRes.modelId,
        portfolioId: input.portfolio.id,
        generatedAt: aiRes.generatedAt ?? new Date().toISOString(),
        disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
        summary: aiRes.summary,
        performanceDrivers: aiRes.performanceDrivers,
        concentrationAndExposureNotes: aiRes.concentrationAndExposureNotes,
        dataLimitationsAndCaveats: aiRes.dataLimitationsAndCaveats,
        educationalTakeaways: aiRes.educationalTakeaways,
        citedMetrics,
        reason: null,
        evidenceSummary,
      };
    }

    return {
      status: aiRes.status === 'UNCONFIGURED' ? 'UNCONFIGURED' : 'PROVIDER_UNAVAILABLE',
      providerId: aiRes.providerId,
      modelId: aiRes.modelId,
      portfolioId: input.portfolio.id,
      generatedAt: new Date().toISOString(),
      disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
      summary: null,
      performanceDrivers: [],
      concentrationAndExposureNotes: [],
      dataLimitationsAndCaveats: report.assumptionsAndLimitations,
      educationalTakeaways: [],
      citedMetrics,
      reason: aiRes.message,
      evidenceSummary,
    };
  }
}