/**
 * @fileoverview Upstox API v2 adapter for NSE & BSE quotes and historical OHLCV candles.
 * Requires UPSTOX_ACCESS_TOKEN. Commercial third-party redistribution requires separate exchange approval.
 */

import type { AppEnvConfig, DataFeedMode } from '../../../config/env';
import type { ChartInterval, Exchange } from '../../../schemas/market.schema';
import {
  assertProvenanceIntegrity,
  buildProvenance,
  evaluateDataFreshness,
  MarketProviderError,
} from '../base.provider';
import { fetchProviderJsonWithResilience, ProviderRateLimiter, type FetchLike } from '../resilience';
import {
  makeInstrumentId,
  normalizeAndValidateCandles,
  normalizeExchangeTimestampToIso,
  toNonNegativeIntOrNull,
  toPositivePriceOrNull,
  type RawCandleInput,
} from '../schemas/providerResponse.schema';
import type {
  HistoricalCandleSeries,
  InstrumentDirectoryRecord,
  InstrumentSearchResponse,
  MarketDataProvider,
  NormalizedIndexQuote,
  NormalizedMarketQuote,
  ProviderCapabilities,
  ProviderHealthStatus,
} from '../types';

export interface UpstoxAdapterOptions {
  apiKey: string | null;
  accessToken: string | null;
  baseUrl?: string;
  timeoutMs: number;
  rateLimitPerMinute: number;
  rateLimiter?: ProviderRateLimiter;
  fetchImpl?: FetchLike;
  explicitFeedMode?: DataFeedMode | null;
  freshThresholdSeconds?: number;
  staleThresholdSeconds?: number;
}

const UPSTOX_INTERVAL_MAP: Partial<Record<ChartInterval, string>> = {
  '1m': '1minute',
  '30m': '30minute',
  '1D': 'day',
  '1W': 'week',
  '1M': 'month',
};

const UPSTOX_SUPPORTED_INTERVALS: ChartInterval[] = ['1m', '30m', '1D', '1W', '1M'];

interface UpstoxQuoteEnvelope {
  status?: string;
  errors?: Array<{ errorCode?: string; message?: string }>;
  data?: Record<
    string,
    {
      instrument_token?: string;
      symbol?: string;
      last_price?: number;
      volume?: number;
      timestamp?: string;
      ohlc?: {
        open?: number;
        high?: number;
        low?: number;
        close?: number;
      };
    }
  >;
}

interface UpstoxCandleEnvelope {
  status?: string;
  errors?: Array<{ errorCode?: string; message?: string }>;
  data?: {
    candles?: Array<[string, number, number, number, number, number, number?]>;
  };
}

interface UpstoxInstrumentEntry {
  segment?: string;
  name?: string;
  exchange?: string;
  isin?: string;
  instrument_type?: string;
  instrument_key?: string;
  trading_symbol?: string;
  exchange_token?: string;
}

function toUpstoxInstrumentKey(exchange: Exchange, symbol: string): string {
  const clean = symbol.trim().toUpperCase();
  if (clean.includes('|')) return clean;
  if (clean === 'NIFTY50' && exchange === 'NSE') return 'NSE_INDEX|Nifty 50';
  if (clean === 'BANKNIFTY' && exchange === 'NSE') return 'NSE_INDEX|Nifty Bank';
  if (clean === 'SENSEX' && exchange === 'BSE') return 'BSE_INDEX|SENSEX';
  return `${exchange}_EQ|${clean}`;
}

export class UpstoxV2MarketDataProvider implements MarketDataProvider {
  static readonly PROVIDER_ID = 'upstox-v2';
  private readonly baseUrl: string;
  private lastSuccessAt: string | null = null;
  private lastErrorCode: string | null = null;

  constructor(private readonly options: UpstoxAdapterOptions) {
    this.baseUrl = (options.baseUrl ?? 'https://api.upstox.com').replace(/\/+$/, '');
  }

  static fromEnv(env: AppEnvConfig, deps?: { fetchImpl?: FetchLike; rateLimiter?: ProviderRateLimiter }) {
    return new UpstoxV2MarketDataProvider({
      apiKey: env.marketData.providerCredentials.upstoxApiKey,
      accessToken: env.marketData.providerCredentials.upstoxAccessToken,
      baseUrl: env.marketData.baseUrlOverride ?? 'https://api.upstox.com',
      timeoutMs: env.marketData.timeoutMs,
      rateLimitPerMinute: env.marketData.rateLimitPerMinute,
      rateLimiter: deps?.rateLimiter,
      fetchImpl: deps?.fetchImpl,
      explicitFeedMode: env.marketData.explicitFeedMode,
      freshThresholdSeconds: env.marketData.freshThresholdSeconds,
      staleThresholdSeconds: env.marketData.staleThresholdSeconds,
    });
  }

  private assertConfigured(): string {
    if (!this.options.accessToken) {
      this.lastErrorCode = 'PROVIDER_NOT_CONFIGURED';
      throw new MarketProviderError(
        'PROVIDER_NOT_CONFIGURED',
        'Upstox API v2 requires an authenticated UPSTOX_ACCESS_TOKEN.',
      );
    }
    return this.options.accessToken;
  }

  private resolveQuoteMode(): DataFeedMode {
    if (this.options.explicitFeedMode === 'DELAYED' || this.options.explicitFeedMode === 'HISTORICAL') {
      return this.options.explicitFeedMode;
    }
    return 'LIVE';
  }

  getCapabilities(): ProviderCapabilities {
    const configured = Boolean(this.options.accessToken);
    return {
      providerId: UpstoxV2MarketDataProvider.PROVIDER_ID,
      displayName: 'Upstox API v2 (NSE & BSE)',
      supportedExchanges: ['NSE', 'BSE'],
      supportedModes: ['LIVE', 'HISTORICAL'],
      supportedIntervals: [...UPSTOX_SUPPORTED_INTERVALS],
      requiresPaidLicenseForLive: true,
      commercialRedistributionAllowed: false,
      isConfigured: configured,
      supportsQuotes: true,
      supportsHistorical: true,
      supportsIndices: true,
      supportsInstruments: true,
      supportsNews: false,
      rateLimitPerMinute: this.options.rateLimitPerMinute,
      notes:
        'Requires Upstox developer OAuth access token. Upstox terms restrict third-party public redistribution without exchange clearance.',
    };
  }

  async getQuote(exchange: Exchange, symbol: string): Promise<NormalizedMarketQuote> {
    const quotes = await this.getBatchQuotes([{ exchange, symbol }]);
    if (quotes.length === 0) {
      throw new MarketProviderError(
        'SYMBOL_NOT_FOUND',
        `Instrument ${exchange}:${symbol} was not returned by Upstox API v2.`,
      );
    }
    return quotes[0];
  }

  async getBatchQuotes(
    requests: Array<{ exchange: Exchange; symbol: string }>,
  ): Promise<NormalizedMarketQuote[]> {
    if (requests.length === 0) return [];
    const token = this.assertConfigured();
    const keys = requests.map((r) => toUpstoxInstrumentKey(r.exchange, r.symbol));
    const url = `${this.baseUrl}/v2/market-quote/quotes?instrument_key=${encodeURIComponent(keys.join(','))}`;

    const payload = await fetchProviderJsonWithResilience<UpstoxQuoteEnvelope>({
      providerId: UpstoxV2MarketDataProvider.PROVIDER_ID,
      url,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      timeoutMs: this.options.timeoutMs,
      rateLimitPerMinute: this.options.rateLimitPerMinute,
      rateLimiter: this.options.rateLimiter,
      fetchImpl: this.options.fetchImpl,
    });

    if (payload.status !== 'success' || !payload.data) {
      throw new MarketProviderError(
        'INVALID_RESPONSE',
        payload.errors?.[0]?.message || 'Upstox quote payload missing data.',
      );
    }

    const feedMode = this.resolveQuoteMode();
    const isLive = feedMode === 'LIVE';
    const isDelayed = feedMode === 'DELAYED';
    const results: NormalizedMarketQuote[] = [];

    for (const req of requests) {
      const expectedKey = toUpstoxInstrumentKey(req.exchange, req.symbol);
      const colonKey = expectedKey.replace('|', ':');
      const item = payload.data[expectedKey] ?? payload.data[colonKey];
      if (!item) continue;

      const lastPrice = toPositivePriceOrNull(item.last_price);
      if (lastPrice === null) continue;
      const exchangeTimestamp = normalizeExchangeTimestampToIso(item.timestamp ?? new Date().toISOString());
      const previousClose = toPositivePriceOrNull(item.ohlc?.close);
      const change = previousClose !== null ? Number((lastPrice - previousClose).toFixed(2)) : null;
      const changePercent =
        change !== null && previousClose !== null && previousClose > 0
          ? Number(((change / previousClose) * 100).toFixed(2))
          : null;

      const provenance = buildProvenance({
        sourceId: UpstoxV2MarketDataProvider.PROVIDER_ID,
        sourceName: 'Upstox API v2',
        feedMode,
        isLive,
        isDelayed,
        delayMinutes: isDelayed ? 15 : null,
        exchangeTimestamp,
        disclaimer:
          'Upstox API v2 NSE/BSE market quote. Subject to exchange vendor licensing for public display.',
      });

      const cleanSym = req.symbol.trim().toUpperCase();
      const quote: NormalizedMarketQuote = {
        instrumentId: makeInstrumentId(req.exchange, cleanSym),
        exchange: req.exchange,
        symbol: cleanSym,
        companyName: null,
        instrumentType: cleanSym.includes('NIFTY') || cleanSym === 'SENSEX' ? 'INDEX' : 'EQUITY',
        currency: 'INR',
        lastPrice,
        previousClose,
        change,
        changePercent,
        open: toPositivePriceOrNull(item.ohlc?.open),
        high: toPositivePriceOrNull(item.ohlc?.high),
        low: toPositivePriceOrNull(item.ohlc?.low),
        volume: toNonNegativeIntOrNull(item.volume),
        freshness: evaluateDataFreshness(provenance, {
          freshThresholdSeconds: this.options.freshThresholdSeconds ?? 60,
          staleThresholdSeconds: this.options.staleThresholdSeconds ?? 1800,
        }),
        isCached: false,
        cachedAt: null,
        provenance,
      };
      assertProvenanceIntegrity(quote.provenance);
      results.push(quote);
    }

    this.lastSuccessAt = new Date().toISOString();
    this.lastErrorCode = null;
    return results;
  }

  async getIndices(): Promise<NormalizedIndexQuote[]> {
    const quotes = await this.getBatchQuotes([
      { exchange: 'NSE', symbol: 'NIFTY50' },
      { exchange: 'BSE', symbol: 'SENSEX' },
      { exchange: 'NSE', symbol: 'BANKNIFTY' },
    ]);
    const names: Record<string, string> = {
      NIFTY50: 'NIFTY 50',
      SENSEX: 'SENSEX',
      BANKNIFTY: 'BANK NIFTY',
    };
    return quotes.map((q) => ({
      indexId: q.symbol.toLowerCase(),
      name: names[q.symbol] ?? q.symbol,
      exchange: q.exchange,
      symbol: q.symbol,
      lastPrice: q.lastPrice,
      previousClose: q.previousClose,
      change: q.change,
      changePercent: q.changePercent,
      open: q.open,
      high: q.high,
      low: q.low,
      freshness: q.freshness ?? 'FRESH',
      isCached: false,
      cachedAt: null,
      provenance: q.provenance,
    }));
  }

  async searchInstruments(params: {
    query?: string;
    exchange?: Exchange | 'ALL';
    page?: number;
    limit?: number;
  }): Promise<InstrumentSearchResponse> {
    const token = this.assertConfigured();
    const q = (params.query ?? '').trim().toLowerCase();
    const exchangeFilter = params.exchange ?? 'ALL';
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(Math.max(1, params.limit ?? 20), 100);

    const url = `${this.baseUrl}/v2/instruments`;
    const rawList = await fetchProviderJsonWithResilience<UpstoxInstrumentEntry[] | { data?: UpstoxInstrumentEntry[] }>({
      providerId: UpstoxV2MarketDataProvider.PROVIDER_ID,
      url,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      timeoutMs: this.options.timeoutMs,
      rateLimitPerMinute: this.options.rateLimitPerMinute,
      rateLimiter: this.options.rateLimiter,
      fetchImpl: this.options.fetchImpl,
    });

    const rows = Array.isArray(rawList) ? rawList : rawList.data ?? [];
    const nowIso = new Date().toISOString();
    const provenance = buildProvenance({
      sourceId: UpstoxV2MarketDataProvider.PROVIDER_ID,
      sourceName: 'Upstox Instrument Directory',
      feedMode: 'HISTORICAL',
      isLive: false,
      isDelayed: false,
      delayMinutes: null,
      exchangeTimestamp: nowIso,
      disclaimer: 'Upstox NSE/BSE instrument master reference.',
    });

    const filtered: InstrumentDirectoryRecord[] = [];
    for (const row of rows) {
      const exch = (row.exchange ?? '').trim().toUpperCase();
      if (exch !== 'NSE' && exch !== 'BSE') continue;
      if (exchangeFilter !== 'ALL' && exch !== exchangeFilter) continue;
      const sym = (row.trading_symbol ?? '').trim().toUpperCase();
      const companyName = (row.name ?? sym).trim();
      if (!sym) continue;
      if (q && !sym.toLowerCase().includes(q) && !companyName.toLowerCase().includes(q)) continue;

      filtered.push({
        instrumentId: makeInstrumentId(exch, sym),
        exchange: exch,
        symbol: sym,
        companyName,
        instrumentType: (row.instrument_type ?? '').toUpperCase().includes('INDEX') ? 'INDEX' : 'EQUITY',
        isin: row.isin ?? null,
        exchangeToken: row.instrument_key ?? row.exchange_token ?? null,
        tradingStatus: 'ACTIVE',
        sector: null,
        directoryUpdatedAt: nowIso,
        provenance,
      });
    }

    const start = (page - 1) * limit;
    const paged = filtered.slice(start, start + limit);
    return {
      items: paged,
      total: filtered.length,
      page,
      limit,
      hasMore: start + paged.length < filtered.length,
      isCached: false,
      provenance,
    };
  }

  async getHistoricalCandles(
    exchange: Exchange,
    symbol: string,
    interval: ChartInterval,
    limit: number,
    options?: { from?: string; to?: string },
  ): Promise<HistoricalCandleSeries> {
    const token = this.assertConfigured();
    const cleanSym = symbol.trim().toUpperCase();
    const instrumentKey = toUpstoxInstrumentKey(exchange, cleanSym);
    const upstoxInterval = UPSTOX_INTERVAL_MAP[interval];
    if (!upstoxInterval) {
      throw new MarketProviderError(
        'CAPABILITY_NOT_SUPPORTED',
        `Upstox API v2 does not natively support the "${interval}" historical candle interval.`,
      );
    }
    const toDate = options?.to ? options.to.slice(0, 10) : new Date().toISOString().slice(0, 10);
    const fromDate =
      options?.from
        ? options.from.slice(0, 10)
        : new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);

    const url = `${this.baseUrl}/v2/historical-candle/${encodeURIComponent(instrumentKey)}/${encodeURIComponent(upstoxInterval)}/${encodeURIComponent(toDate)}/${encodeURIComponent(fromDate)}`;

    const payload = await fetchProviderJsonWithResilience<UpstoxCandleEnvelope>({
      providerId: UpstoxV2MarketDataProvider.PROVIDER_ID,
      url,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      timeoutMs: this.options.timeoutMs,
      rateLimitPerMinute: this.options.rateLimitPerMinute,
      rateLimiter: this.options.rateLimiter,
      fetchImpl: this.options.fetchImpl,
    });

    if (payload.status !== 'success' || !payload.data?.candles) {
      throw new MarketProviderError(
        'INVALID_RESPONSE',
        payload.errors?.[0]?.message || 'Upstox historical candle payload invalid.',
      );
    }

    const rawBars: RawCandleInput[] = payload.data.candles.map((bar) => ({
      timestamp: bar[0],
      open: bar[1],
      high: bar[2],
      low: bar[3],
      close: bar[4],
      volume: bar[5] ?? null,
    }));

    const normalized = normalizeAndValidateCandles(rawBars, interval);
    const latestTs =
      normalized.candles.length > 0
        ? normalized.candles[normalized.candles.length - 1].timestamp
        : new Date().toISOString();

    const provenance = buildProvenance({
      sourceId: UpstoxV2MarketDataProvider.PROVIDER_ID,
      sourceName: 'Upstox Historical Candles v2',
      feedMode: 'HISTORICAL',
      isLive: false,
      isDelayed: false,
      delayMinutes: null,
      exchangeTimestamp: latestTs,
      disclaimer: 'Upstox API v2 historical OHLCV data for non-custodial research only.',
    });

    return {
      instrumentId: makeInstrumentId(exchange, cleanSym),
      exchange,
      symbol: cleanSym,
      interval,
      currency: 'INR',
      candles: normalized.candles.slice(-limit),
      freshness: evaluateDataFreshness(provenance, {
        freshThresholdSeconds: this.options.freshThresholdSeconds ?? 60,
        staleThresholdSeconds: this.options.staleThresholdSeconds ?? 1800,
      }),
      isCached: false,
      cachedAt: null,
      duplicateCountRemoved: normalized.duplicateCountDetected,
      missingIntervalsNote: normalized.missingIntervalsNote,
      provenance,
    };
  }

  async healthCheck(): Promise<ProviderHealthStatus> {
    const checkedAt = new Date().toISOString();
    if (!this.options.accessToken) {
      return {
        providerId: UpstoxV2MarketDataProvider.PROVIDER_ID,
        displayName: 'Upstox API v2 (NSE & BSE)',
        configured: false,
        operational: false,
        feedMode: 'UNCONFIGURED',
        checkedAt,
        latencyMs: null,
        lastSuccessAt: this.lastSuccessAt,
        lastErrorCode: 'PROVIDER_NOT_CONFIGURED',
        message: 'Requires UPSTOX_ACCESS_TOKEN.',
      };
    }

    const startedAt = Date.now();
    try {
      await this.getQuote('NSE', 'TCS');
      return {
        providerId: UpstoxV2MarketDataProvider.PROVIDER_ID,
        displayName: 'Upstox API v2 (NSE & BSE)',
        configured: true,
        operational: true,
        feedMode: this.resolveQuoteMode(),
        checkedAt,
        latencyMs: Date.now() - startedAt,
        lastSuccessAt: this.lastSuccessAt,
        lastErrorCode: null,
        message: 'Upstox API v2 quote connectivity verified.',
      };
    } catch (err) {
      return {
        providerId: UpstoxV2MarketDataProvider.PROVIDER_ID,
        displayName: 'Upstox API v2 (NSE & BSE)',
        configured: true,
        operational: false,
        feedMode: this.resolveQuoteMode(),
        checkedAt,
        latencyMs: Date.now() - startedAt,
        lastSuccessAt: this.lastSuccessAt,
        lastErrorCode: err instanceof MarketProviderError ? err.code : 'UPSTREAM_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Upstox API v2 health check failed.',
      };
    }
  }
}
