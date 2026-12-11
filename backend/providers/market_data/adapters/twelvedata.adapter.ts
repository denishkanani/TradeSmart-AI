/**
 * @fileoverview Twelve Data REST API adapter for NSE & BSE delayed/EOD quotes, indices,
 * instrument directory search, and historical OHLCV candles.
 * Never claims LIVE real-time NSE/BSE licensing on delayed/free plans.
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
  toFiniteNumberOrNull,
  toNonNegativeIntOrNull,
  toPositivePriceOrNull,
  type RawCandleInput,
} from '../schemas/providerResponse.schema';
import type {
  HistoricalCandleSeries,
  InstrumentDirectoryRecord,
  InstrumentSearchResponse,
  InstrumentType,
  MarketDataProvider,
  NormalizedIndexQuote,
  NormalizedMarketQuote,
  ProviderCapabilities,
  ProviderHealthStatus,
} from '../types';

export interface TwelveDataAdapterOptions {
  apiKey: string | null;
  baseUrl?: string;
  timeoutMs: number;
  rateLimitPerMinute: number;
  rateLimiter?: ProviderRateLimiter;
  fetchImpl?: FetchLike;
  defaultQuoteMode?: 'DELAYED' | 'HISTORICAL';
  delayMinutes?: number;
  freshThresholdSeconds?: number;
  staleThresholdSeconds?: number;
}

const TWELVEDATA_INTERVAL_MAP: Record<ChartInterval, string> = {
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1h',
  '4h': '4h',
  '1D': '1day',
  '1W': '1week',
  '1M': '1month',
};

interface TwelveDataQuotePayload {
  status?: string;
  code?: number;
  message?: string;
  symbol?: string;
  name?: string;
  exchange?: string;
  currency?: string;
  datetime?: string;
  timestamp?: number;
  open?: string | number;
  high?: string | number;
  low?: string | number;
  close?: string | number;
  volume?: string | number;
  previous_close?: string | number;
  change?: string | number;
  percent_change?: string | number;
}

interface TwelveDataTimeSeriesPayload {
  status?: string;
  code?: number;
  message?: string;
  meta?: {
    symbol?: string;
    exchange?: string;
    exchange_timezone?: string;
    currency?: string;
  };
  values?: Array<{
    datetime?: string;
    open?: string | number;
    high?: string | number;
    low?: string | number;
    close?: string | number;
    volume?: string | number;
  }>;
}

interface TwelveDataSymbolSearchPayload {
  status?: string;
  code?: number;
  message?: string;
  data?: Array<{
    symbol?: string;
    instrument_name?: string;
    exchange?: string;
    mic_code?: string;
    exchange_timezone?: string;
    instrument_type?: string;
    country?: string;
    currency?: string;
  }>;
}

function classifyTwelveDataError(code: number | undefined, message: string | undefined): MarketProviderError {
  const msg = message || 'Twelve Data request rejected.';
  if (code === 401 || code === 403 || /api key|unauthorized/i.test(msg)) {
    return new MarketProviderError('PROVIDER_NOT_CONFIGURED', msg);
  }
  if (code === 429 || /limit|credits/i.test(msg)) {
    return new MarketProviderError('RATE_LIMITED', msg, 60);
  }
  if (code === 404 || /not found|symbol.*invalid|figi/i.test(msg)) {
    return new MarketProviderError('SYMBOL_NOT_FOUND', msg);
  }
  return new MarketProviderError('INVALID_RESPONSE', msg);
}

function mapTwelveDataInstrumentType(raw?: string): InstrumentType {
  const upper = (raw ?? '').toUpperCase();
  if (upper.includes('INDEX')) return 'INDEX';
  if (upper.includes('ETF')) return 'ETF';
  return 'EQUITY';
}

export class TwelveDataMarketDataProvider implements MarketDataProvider {
  static readonly PROVIDER_ID = 'twelvedata-delayed';
  private readonly baseUrl: string;
  private lastSuccessAt: string | null = null;
  private lastErrorCode: string | null = null;

  constructor(private readonly options: TwelveDataAdapterOptions) {
    this.baseUrl = (options.baseUrl ?? 'https://api.twelvedata.com').replace(/\/+$/, '');
  }

  static fromEnv(env: AppEnvConfig, deps?: { fetchImpl?: FetchLike; rateLimiter?: ProviderRateLimiter }) {
    const apiKey =
      env.marketData.providerCredentials.twelveDataApiKey ??
      (env.marketData.activeProviderId === TwelveDataMarketDataProvider.PROVIDER_ID
        ? env.marketData.apiKey
        : null);

    return new TwelveDataMarketDataProvider({
      apiKey,
      baseUrl: env.marketData.baseUrlOverride ?? 'https://api.twelvedata.com',
      timeoutMs: env.marketData.timeoutMs,
      rateLimitPerMinute: env.marketData.rateLimitPerMinute,
      rateLimiter: deps?.rateLimiter,
      fetchImpl: deps?.fetchImpl,
      defaultQuoteMode: env.marketData.explicitFeedMode === 'HISTORICAL' ? 'HISTORICAL' : 'DELAYED',
      delayMinutes: 15,
      freshThresholdSeconds: env.marketData.freshThresholdSeconds,
      staleThresholdSeconds: env.marketData.staleThresholdSeconds,
    });
  }

  private assertConfigured(): string {
    if (!this.options.apiKey) {
      this.lastErrorCode = 'PROVIDER_NOT_CONFIGURED';
      throw new MarketProviderError(
        'PROVIDER_NOT_CONFIGURED',
        'Twelve Data API key (TWELVEDATA_API_KEY) is not configured.',
      );
    }
    return this.options.apiKey;
  }

  private buildDisclaimer(mode: DataFeedMode): string {
    if (mode === 'HISTORICAL') {
      return 'Historical OHLCV market data via Twelve Data. Not real-time NSE/BSE tick data; for research only.';
    }
    return 'Delayed NSE/BSE market data via Twelve Data (15+ min delayed / EOD). Not licensed real-time exchange redistribution.';
  }

  private mapQuotePayload(
    payload: TwelveDataQuotePayload,
    exchange: Exchange,
    requestedSymbol: string,
    instrumentTypeOverride?: InstrumentType,
  ): NormalizedMarketQuote {
    if (payload.status === 'error') {
      throw classifyTwelveDataError(payload.code, payload.message);
    }

    const lastPrice = toPositivePriceOrNull(payload.close);
    if (lastPrice === null) {
      throw new MarketProviderError(
        'INVALID_RESPONSE',
        `Twelve Data quote payload for ${exchange}:${requestedSymbol} missing valid close/last price.`,
      );
    }

    const rawTimestamp = payload.timestamp ?? payload.datetime;
    const exchangeTimestamp = normalizeExchangeTimestampToIso(rawTimestamp);
    const previousClose = toPositivePriceOrNull(payload.previous_close);
    let change = toFiniteNumberOrNull(payload.change);
    let changePercent = toFiniteNumberOrNull(payload.percent_change);

    if (change === null && previousClose !== null) {
      change = Number((lastPrice - previousClose).toFixed(2));
    }
    if (changePercent === null && change !== null && previousClose !== null && previousClose > 0) {
      changePercent = Number(((change / previousClose) * 100).toFixed(2));
    }

    const feedMode: DataFeedMode = this.options.defaultQuoteMode ?? 'DELAYED';
    const isDelayed = feedMode === 'DELAYED';
    const provenance = buildProvenance({
      sourceId: TwelveDataMarketDataProvider.PROVIDER_ID,
      sourceName: 'Twelve Data Market API',
      feedMode,
      isLive: false,
      isDelayed,
      delayMinutes: isDelayed ? (this.options.delayMinutes ?? 15) : null,
      exchangeTimestamp,
      sourceTimestamp: exchangeTimestamp,
      disclaimer: this.buildDisclaimer(feedMode),
    });

    const symbol = (payload.symbol ?? requestedSymbol).trim().toUpperCase();
    const quote: NormalizedMarketQuote = {
      instrumentId: makeInstrumentId(exchange, symbol),
      exchange,
      symbol,
      companyName: payload.name?.trim() || null,
      instrumentType: instrumentTypeOverride ?? 'EQUITY',
      currency: 'INR',
      lastPrice,
      previousClose,
      change: change !== null ? Number(change.toFixed(2)) : null,
      changePercent: changePercent !== null ? Number(changePercent.toFixed(2)) : null,
      open: toPositivePriceOrNull(payload.open),
      high: toPositivePriceOrNull(payload.high),
      low: toPositivePriceOrNull(payload.low),
      volume: toNonNegativeIntOrNull(payload.volume),
      freshness: evaluateDataFreshness(provenance, {
        freshThresholdSeconds: this.options.freshThresholdSeconds ?? 60,
        staleThresholdSeconds: this.options.staleThresholdSeconds ?? 1800,
      }),
      isCached: false,
      cachedAt: null,
      provenance,
    };

    assertProvenanceIntegrity(quote.provenance);
    this.lastSuccessAt = new Date().toISOString();
    this.lastErrorCode = null;
    return quote;
  }

  getCapabilities(): ProviderCapabilities {
    const configured = Boolean(this.options.apiKey);
    return {
      providerId: TwelveDataMarketDataProvider.PROVIDER_ID,
      displayName: 'Twelve Data (Delayed / EOD NSE & BSE)',
      supportedExchanges: ['NSE', 'BSE'],
      supportedModes: ['DELAYED', 'HISTORICAL'],
      supportedIntervals: ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'],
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
        'Uses REST API with delayed/EOD India equity semantics by default. Real-time NSE/BSE redistribution requires exchange approvals.',
    };
  }

  async getQuote(exchange: Exchange, symbol: string): Promise<NormalizedMarketQuote> {
    const apiKey = this.assertConfigured();
    const cleanSymbol = symbol.trim().toUpperCase();
    const url = `${this.baseUrl}/quote?symbol=${encodeURIComponent(cleanSymbol)}&exchange=${encodeURIComponent(exchange)}&apikey=${encodeURIComponent(apiKey)}`;

    try {
      const payload = await fetchProviderJsonWithResilience<TwelveDataQuotePayload>({
        providerId: TwelveDataMarketDataProvider.PROVIDER_ID,
        url,
        timeoutMs: this.options.timeoutMs,
        rateLimitPerMinute: this.options.rateLimitPerMinute,
        rateLimiter: this.options.rateLimiter,
        fetchImpl: this.options.fetchImpl,
      });
      return this.mapQuotePayload(payload, exchange, cleanSymbol);
    } catch (err) {
      this.lastErrorCode = err instanceof MarketProviderError ? err.code : 'UPSTREAM_UNAVAILABLE';
      throw err;
    }
  }

  async getBatchQuotes(
    requests: Array<{ exchange: Exchange; symbol: string }>,
  ): Promise<NormalizedMarketQuote[]> {
    if (requests.length === 0) return [];
    const apiKey = this.assertConfigured();
    const symbolsParam = requests
      .map((r) => `${r.symbol.trim().toUpperCase()}:${r.exchange}`)
      .join(',');
    const url = `${this.baseUrl}/quote?symbol=${encodeURIComponent(symbolsParam)}&apikey=${encodeURIComponent(apiKey)}`;

    try {
      const payload = await fetchProviderJsonWithResilience<
        TwelveDataQuotePayload | Record<string, TwelveDataQuotePayload>
      >({
        providerId: TwelveDataMarketDataProvider.PROVIDER_ID,
        url,
        timeoutMs: this.options.timeoutMs,
        rateLimitPerMinute: this.options.rateLimitPerMinute,
        rateLimiter: this.options.rateLimiter,
        fetchImpl: this.options.fetchImpl,
      });

      if (requests.length === 1 && payload && typeof (payload as TwelveDataQuotePayload).close !== 'undefined') {
        const single = payload as TwelveDataQuotePayload;
        return [this.mapQuotePayload(single, requests[0].exchange, requests[0].symbol)];
      }

      if ((payload as TwelveDataQuotePayload).status === 'error') {
        throw classifyTwelveDataError(
          (payload as TwelveDataQuotePayload).code,
          (payload as TwelveDataQuotePayload).message,
        );
      }

      const mapPayload = payload as Record<string, TwelveDataQuotePayload>;
      const results: NormalizedMarketQuote[] = [];
      for (const req of requests) {
        const key = `${req.symbol.trim().toUpperCase()}:${req.exchange}`;
        const item = mapPayload[key];
        if (!item || item.status === 'error') {
          continue;
        }
        try {
          results.push(this.mapQuotePayload(item, req.exchange, req.symbol));
        } catch {
          // Skip invalid partial item without breaking valid sibling symbols
        }
      }
      return results;
    } catch (err) {
      this.lastErrorCode = err instanceof MarketProviderError ? err.code : 'UPSTREAM_UNAVAILABLE';
      throw err;
    }
  }

  async getIndices(): Promise<NormalizedIndexQuote[]> {
    const indexDefs: Array<{
      indexId: string;
      name: string;
      exchange: Exchange;
      canonicalSymbol: string;
      vendorSymbol: string;
    }> = [
      { indexId: 'nifty50', name: 'NIFTY 50', exchange: 'NSE', canonicalSymbol: 'NIFTY50', vendorSymbol: 'NIFTY' },
      { indexId: 'sensex', name: 'SENSEX', exchange: 'BSE', canonicalSymbol: 'SENSEX', vendorSymbol: 'SENSEX' },
      { indexId: 'banknifty', name: 'BANK NIFTY', exchange: 'NSE', canonicalSymbol: 'BANKNIFTY', vendorSymbol: 'BANKNIFTY' },
    ];

    const apiKey = this.assertConfigured();
    const results = await Promise.all(
      indexDefs.map(async (def): Promise<NormalizedIndexQuote | null> => {
        const url = `${this.baseUrl}/quote?symbol=${encodeURIComponent(def.vendorSymbol)}&exchange=${encodeURIComponent(def.exchange)}&apikey=${encodeURIComponent(apiKey)}`;
        try {
          const payload = await fetchProviderJsonWithResilience<TwelveDataQuotePayload>({
            providerId: TwelveDataMarketDataProvider.PROVIDER_ID,
            url,
            timeoutMs: this.options.timeoutMs,
            rateLimitPerMinute: this.options.rateLimitPerMinute,
            rateLimiter: this.options.rateLimiter,
            fetchImpl: this.options.fetchImpl,
          });
          const q = this.mapQuotePayload(payload, def.exchange, def.canonicalSymbol, 'INDEX');
          return {
            indexId: def.indexId,
            name: def.name,
            exchange: def.exchange,
            symbol: def.canonicalSymbol,
            lastPrice: q.lastPrice,
            previousClose: q.previousClose,
            change: q.change,
            changePercent: q.changePercent,
            open: q.open,
            high: q.high,
            low: q.low,
            freshness: q.freshness ?? 'DELAYED',
            isCached: false,
            cachedAt: null,
            provenance: q.provenance,
          };
        } catch (err) {
          if (err instanceof MarketProviderError && err.code === 'PROVIDER_NOT_CONFIGURED') {
            throw err;
          }
          return null;
        }
      }),
    );

    const valid = results.filter((item): item is NormalizedIndexQuote => item !== null);
    if (valid.length === 0) {
      throw new MarketProviderError(
        'UPSTREAM_UNAVAILABLE',
        'Unable to retrieve verified NSE/BSE index quotes from Twelve Data.',
      );
    }
    return valid;
  }

  async searchInstruments(params: {
    query?: string;
    exchange?: Exchange | 'ALL';
    page?: number;
    limit?: number;
  }): Promise<InstrumentSearchResponse> {
    const apiKey = this.assertConfigured();
    const query = (params.query ?? '').trim();
    const exchangeFilter = params.exchange ?? 'ALL';
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(Math.max(1, params.limit ?? 20), 100);

    // Twelve Data /symbol_search requires a query term; use broad 'India' query or prefix when blank
    const effectiveQuery = query || 'A';
    const exchangeParam = exchangeFilter === 'ALL' ? '' : `&exchange=${encodeURIComponent(exchangeFilter)}`;
    const url = `${this.baseUrl}/symbol_search?symbol=${encodeURIComponent(effectiveQuery)}${exchangeParam}&outputsize=100&apikey=${encodeURIComponent(apiKey)}`;

    const payload = await fetchProviderJsonWithResilience<TwelveDataSymbolSearchPayload>({
      providerId: TwelveDataMarketDataProvider.PROVIDER_ID,
      url,
      timeoutMs: this.options.timeoutMs,
      rateLimitPerMinute: this.options.rateLimitPerMinute,
      rateLimiter: this.options.rateLimiter,
      fetchImpl: this.options.fetchImpl,
    });

    if (payload.status === 'error') {
      throw classifyTwelveDataError(payload.code, payload.message);
    }

    const nowIso = new Date().toISOString();
    const provenance = buildProvenance({
      sourceId: TwelveDataMarketDataProvider.PROVIDER_ID,
      sourceName: 'Twelve Data Symbol Directory',
      feedMode: 'HISTORICAL',
      isLive: false,
      isDelayed: false,
      delayMinutes: null,
      exchangeTimestamp: nowIso,
      disclaimer: this.buildDisclaimer('HISTORICAL'),
    });

    const filtered: InstrumentDirectoryRecord[] = [];
    for (const row of payload.data ?? []) {
      const exch = (row.exchange ?? '').trim().toUpperCase();
      if (exch !== 'NSE' && exch !== 'BSE') continue;
      if (exchangeFilter !== 'ALL' && exch !== exchangeFilter) continue;

      const sym = (row.symbol ?? '').trim().toUpperCase();
      if (!sym) continue;
      const companyName = (row.instrument_name ?? sym).trim();

      filtered.push({
        instrumentId: makeInstrumentId(exch, sym),
        exchange: exch,
        symbol: sym,
        companyName,
        instrumentType: mapTwelveDataInstrumentType(row.instrument_type),
        isin: null,
        exchangeToken: null,
        tradingStatus: 'ACTIVE',
        sector: null,
        directoryUpdatedAt: nowIso,
        provenance,
      });
    }

    const start = (page - 1) * limit;
    const paged = filtered.slice(start, start + limit);
    this.lastSuccessAt = nowIso;
    this.lastErrorCode = null;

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

  async getInstrument(exchange: Exchange, symbol: string): Promise<InstrumentDirectoryRecord> {
    const cleanSymbol = symbol.trim().toUpperCase();
    const search = await this.searchInstruments({ query: cleanSymbol, exchange, page: 1, limit: 50 });
    const exact = search.items.find(
      (item) => item.exchange === exchange && item.symbol === cleanSymbol,
    );
    if (!exact) {
      throw new MarketProviderError(
        'SYMBOL_NOT_FOUND',
        `Instrument ${exchange}:${cleanSymbol} not found in Twelve Data NSE/BSE directory.`,
      );
    }
    return exact;
  }

  async getHistoricalCandles(
    exchange: Exchange,
    symbol: string,
    interval: ChartInterval,
    limit: number,
    options?: { from?: string; to?: string },
  ): Promise<HistoricalCandleSeries> {
    const apiKey = this.assertConfigured();
    const cleanSymbol = symbol.trim().toUpperCase();
    const tdInterval = TWELVEDATA_INTERVAL_MAP[interval];
    const params = new URLSearchParams({
      symbol: cleanSymbol,
      exchange,
      interval: tdInterval,
      outputsize: String(Math.min(Math.max(1, limit), 1000)),
      apikey: apiKey,
    });
    if (options?.from) params.set('start_date', options.from);
    if (options?.to) params.set('end_date', options.to);

    const url = `${this.baseUrl}/time_series?${params.toString()}`;

    try {
      const payload = await fetchProviderJsonWithResilience<TwelveDataTimeSeriesPayload>({
        providerId: TwelveDataMarketDataProvider.PROVIDER_ID,
        url,
        timeoutMs: this.options.timeoutMs,
        rateLimitPerMinute: this.options.rateLimitPerMinute,
        rateLimiter: this.options.rateLimiter,
        fetchImpl: this.options.fetchImpl,
      });

      if (payload.status === 'error') {
        throw classifyTwelveDataError(payload.code, payload.message);
      }

      const rawBars: RawCandleInput[] = (payload.values ?? []).map((bar) => ({
        timestamp: bar.datetime,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume ?? null,
      }));

      const normalized = normalizeAndValidateCandles(rawBars, interval);
      const latestTs =
        normalized.candles.length > 0
          ? normalized.candles[normalized.candles.length - 1].timestamp
          : new Date().toISOString();

      const provenance = buildProvenance({
        sourceId: TwelveDataMarketDataProvider.PROVIDER_ID,
        sourceName: 'Twelve Data Time Series API',
        feedMode: 'HISTORICAL',
        isLive: false,
        isDelayed: false,
        delayMinutes: null,
        exchangeTimestamp: latestTs,
        disclaimer: this.buildDisclaimer('HISTORICAL'),
      });

      const series: HistoricalCandleSeries = {
        instrumentId: makeInstrumentId(exchange, cleanSymbol),
        exchange,
        symbol: cleanSymbol,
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

      assertProvenanceIntegrity(series.provenance);
      this.lastSuccessAt = new Date().toISOString();
      this.lastErrorCode = null;
      return series;
    } catch (err) {
      this.lastErrorCode = err instanceof MarketProviderError ? err.code : 'UPSTREAM_UNAVAILABLE';
      throw err;
    }
  }

  async healthCheck(): Promise<ProviderHealthStatus> {
    const checkedAt = new Date().toISOString();
    if (!this.options.apiKey) {
      return {
        providerId: TwelveDataMarketDataProvider.PROVIDER_ID,
        displayName: 'Twelve Data (Delayed / EOD NSE & BSE)',
        configured: false,
        operational: false,
        feedMode: 'UNCONFIGURED',
        checkedAt,
        latencyMs: null,
        lastSuccessAt: this.lastSuccessAt,
        lastErrorCode: 'PROVIDER_NOT_CONFIGURED',
        message: 'Not configured. Set TWELVEDATA_API_KEY in server environment variables.',
      };
    }

    const startedAt = Date.now();
    try {
      await this.getQuote('NSE', 'TCS');
      return {
        providerId: TwelveDataMarketDataProvider.PROVIDER_ID,
        displayName: 'Twelve Data (Delayed / EOD NSE & BSE)',
        configured: true,
        operational: true,
        feedMode: this.options.defaultQuoteMode ?? 'DELAYED',
        checkedAt,
        latencyMs: Date.now() - startedAt,
        lastSuccessAt: this.lastSuccessAt,
        lastErrorCode: null,
        message: 'Twelve Data delayed/EOD connection verified.',
      };
    } catch (err) {
      const code = err instanceof MarketProviderError ? err.code : 'UPSTREAM_UNAVAILABLE';
      return {
        providerId: TwelveDataMarketDataProvider.PROVIDER_ID,
        displayName: 'Twelve Data (Delayed / EOD NSE & BSE)',
        configured: true,
        operational: false,
        feedMode: this.options.defaultQuoteMode ?? 'DELAYED',
        checkedAt,
        latencyMs: Date.now() - startedAt,
        lastSuccessAt: this.lastSuccessAt,
        lastErrorCode: code,
        message: err instanceof Error ? err.message : 'Twelve Data connectivity check failed.',
      };
    }
  }
}
