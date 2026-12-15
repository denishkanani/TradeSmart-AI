/**
 * @fileoverview Zerodha Kite Connect v3 adapter for NSE & BSE quotes, daily instrument master CSV,
 * and historical OHLCV candles.
 * Requires both KITE_API_KEY and an authenticated user KITE_ACCESS_TOKEN.
 * Note: Standard retail Kite Connect licenses do not authorize public commercial SaaS data redistribution.
 */

import type { AppEnvConfig, DataFeedMode } from '../../../config/env';
import type { ChartInterval, Exchange } from '../../../schemas/market.schema';
import {
  assertProvenanceIntegrity,
  buildProvenance,
  evaluateDataFreshness,
  MarketProviderError,
} from '../base.provider';
import {
  fetchProviderJsonWithResilience,
  fetchProviderTextWithResilience,
  ProviderRateLimiter,
  type FetchLike,
} from '../resilience';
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
  InstrumentType,
  MarketDataProvider,
  NormalizedIndexQuote,
  NormalizedMarketQuote,
  ProviderCapabilities,
  ProviderHealthStatus,
} from '../types';

export interface KiteAdapterOptions {
  apiKey: string | null;
  apiSecret: string | null;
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

const KITE_INTERVAL_MAP: Partial<Record<ChartInterval, string>> = {
  '1m': 'minute',
  '5m': '5minute',
  '15m': '15minute',
  '30m': '30minute',
  '1h': '60minute',
  '1D': 'day',
  '1W': 'week',
  '1M': 'month',
};

const KITE_SUPPORTED_INTERVALS: ChartInterval[] = ['1m', '5m', '15m', '30m', '1h', '1D', '1W', '1M'];

interface KiteQuoteEnvelope {
  status?: string;
  message?: string;
  error_type?: string;
  data?: Record<
    string,
    {
      instrument_token?: number;
      timestamp?: string;
      last_trade_time?: string;
      last_price?: number;
      volume?: number;
      ohlc?: {
        open?: number;
        high?: number;
        low?: number;
        close?: number;
      };
    }
  >;
}

interface KiteHistoricalEnvelope {
  status?: string;
  message?: string;
  data?: {
    candles?: Array<[string, number, number, number, number, number]>;
  };
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function mapKiteInstrumentType(rawType: string, segment: string): InstrumentType {
  const upperType = rawType.toUpperCase();
  const upperSegment = segment.toUpperCase();
  if (upperSegment.includes('INDICES') || upperType === 'INDEX') return 'INDEX';
  if (upperType === 'ETF') return 'ETF';
  return 'EQUITY';
}

export class KiteConnectMarketDataProvider implements MarketDataProvider {
  static readonly PROVIDER_ID = 'kite-connect';
  private readonly baseUrl: string;
  private instrumentDirectoryCache: { fetchedAtMs: number; records: InstrumentDirectoryRecord[] } | null = null;
  private lastSuccessAt: string | null = null;
  private lastErrorCode: string | null = null;

  constructor(private readonly options: KiteAdapterOptions) {
    this.baseUrl = (options.baseUrl ?? 'https://api.kite.trade').replace(/\/+$/, '');
  }

  static fromEnv(env: AppEnvConfig, deps?: { fetchImpl?: FetchLike; rateLimiter?: ProviderRateLimiter }) {
    return new KiteConnectMarketDataProvider({
      apiKey: env.marketData.providerCredentials.kiteApiKey,
      apiSecret: env.marketData.providerCredentials.kiteApiSecret,
      accessToken: env.marketData.providerCredentials.kiteAccessToken,
      baseUrl: env.marketData.baseUrlOverride ?? 'https://api.kite.trade',
      timeoutMs: env.marketData.timeoutMs,
      rateLimitPerMinute: Math.min(env.marketData.rateLimitPerMinute, 55),
      rateLimiter: deps?.rateLimiter,
      fetchImpl: deps?.fetchImpl,
      explicitFeedMode: env.marketData.explicitFeedMode,
      freshThresholdSeconds: env.marketData.freshThresholdSeconds,
      staleThresholdSeconds: env.marketData.staleThresholdSeconds,
    });
  }

  private assertConfigured(): { authHeader: string } {
    if (!this.options.apiKey || !this.options.accessToken) {
      this.lastErrorCode = 'PROVIDER_NOT_CONFIGURED';
      throw new MarketProviderError(
        'PROVIDER_NOT_CONFIGURED',
        'Zerodha Kite Connect requires KITE_API_KEY and an authenticated session KITE_ACCESS_TOKEN.',
      );
    }
    return {
      authHeader: `token ${this.options.apiKey}:${this.options.accessToken}`,
    };
  }

  private resolveQuoteMode(): DataFeedMode {
    if (this.options.explicitFeedMode === 'DELAYED' || this.options.explicitFeedMode === 'HISTORICAL') {
      return this.options.explicitFeedMode;
    }
    return 'LIVE';
  }

  private mapKiteQuoteItem(
    exchange: Exchange,
    symbol: string,
    item: NonNullable<KiteQuoteEnvelope['data']>[string],
    instrumentType: InstrumentType = 'EQUITY',
  ): NormalizedMarketQuote {
    const lastPrice = toPositivePriceOrNull(item.last_price);
    if (lastPrice === null) {
      throw new MarketProviderError(
        'INVALID_RESPONSE',
        `Kite Connect quote for ${exchange}:${symbol} missing valid last_price.`,
      );
    }

    const exchangeTimestamp = normalizeExchangeTimestampToIso(item.timestamp ?? item.last_trade_time);
    const previousClose = toPositivePriceOrNull(item.ohlc?.close);
    const change =
      previousClose !== null ? Number((lastPrice - previousClose).toFixed(2)) : null;
    const changePercent =
      change !== null && previousClose !== null && previousClose > 0
        ? Number(((change / previousClose) * 100).toFixed(2))
        : null;

    const feedMode = this.resolveQuoteMode();
    const isLive = feedMode === 'LIVE';
    const isDelayed = feedMode === 'DELAYED';

    const provenance = buildProvenance({
      sourceId: KiteConnectMarketDataProvider.PROVIDER_ID,
      sourceName: 'Zerodha Kite Connect v3',
      feedMode,
      isLive,
      isDelayed,
      delayMinutes: isDelayed ? 15 : null,
      exchangeTimestamp,
      sourceTimestamp: exchangeTimestamp,
      disclaimer:
        'Zerodha Kite Connect market data. Public SaaS redistribution requires separate exchange-authorized data vendor licensing.',
    });

    const quote: NormalizedMarketQuote = {
      instrumentId: makeInstrumentId(exchange, symbol),
      exchange,
      symbol: symbol.trim().toUpperCase(),
      companyName: null,
      instrumentType,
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
    this.lastSuccessAt = new Date().toISOString();
    this.lastErrorCode = null;
    return quote;
  }

  getCapabilities(): ProviderCapabilities {
    const hasSessionToken = Boolean(this.options.apiKey && this.options.accessToken);
    return {
      providerId: KiteConnectMarketDataProvider.PROVIDER_ID,
      displayName: 'Zerodha Kite Connect v3 (NSE & BSE)',
      supportedExchanges: ['NSE', 'BSE'],
      supportedModes: ['LIVE', 'HISTORICAL'],
      supportedIntervals: [...KITE_SUPPORTED_INTERVALS],
      requiresPaidLicenseForLive: true,
      commercialRedistributionAllowed: false,
      isConfigured: hasSessionToken,
      supportsQuotes: true,
      supportsHistorical: true,
      supportsIndices: true,
      supportsInstruments: true,
      supportsNews: false,
      rateLimitPerMinute: this.options.rateLimitPerMinute,
      notes:
        'Authenticated Kite Connect session required (KITE_API_KEY + KITE_ACCESS_TOKEN). Standard tier prohibits multi-user commercial redistribution.',
    };
  }

  async getQuote(exchange: Exchange, symbol: string): Promise<NormalizedMarketQuote> {
    const quotes = await this.getBatchQuotes([{ exchange, symbol }]);
    if (quotes.length === 0) {
      throw new MarketProviderError(
        'SYMBOL_NOT_FOUND',
        `Instrument ${exchange}:${symbol} was not returned by Kite Connect.`,
      );
    }
    return quotes[0];
  }

  async getBatchQuotes(
    requests: Array<{ exchange: Exchange; symbol: string }>,
  ): Promise<NormalizedMarketQuote[]> {
    if (requests.length === 0) return [];
    const { authHeader } = this.assertConfigured();
    const queryParams = requests
      .map((r) => `i=${encodeURIComponent(`${r.exchange}:${r.symbol.trim().toUpperCase()}`)}`)
      .join('&');
    const url = `${this.baseUrl}/quote?${queryParams}`;

    try {
      const payload = await fetchProviderJsonWithResilience<KiteQuoteEnvelope>({
        providerId: KiteConnectMarketDataProvider.PROVIDER_ID,
        url,
        headers: {
          Authorization: authHeader,
          'X-Kite-Version': '3',
        },
        timeoutMs: this.options.timeoutMs,
        rateLimitPerMinute: this.options.rateLimitPerMinute,
        rateLimiter: this.options.rateLimiter,
        fetchImpl: this.options.fetchImpl,
      });

      if (payload.status !== 'success' || !payload.data) {
        throw new MarketProviderError(
          'INVALID_RESPONSE',
          payload.message || 'Kite Connect quote response did not contain status="success".',
        );
      }

      const quotes: NormalizedMarketQuote[] = [];
      for (const req of requests) {
        const cleanSym = req.symbol.trim().toUpperCase();
        const key = `${req.exchange}:${cleanSym}`;
        const item = payload.data[key];
        if (!item) continue;
        quotes.push(this.mapKiteQuoteItem(req.exchange, cleanSym, item));
      }
      return quotes;
    } catch (err) {
      this.lastErrorCode = err instanceof MarketProviderError ? err.code : 'UPSTREAM_UNAVAILABLE';
      throw err;
    }
  }

  async getIndices(): Promise<NormalizedIndexQuote[]> {
    const { authHeader } = this.assertConfigured();
    const defs: Array<{
      indexId: string;
      name: string;
      exchange: Exchange;
      canonicalSymbol: string;
      kiteKey: string;
    }> = [
      { indexId: 'nifty50', name: 'NIFTY 50', exchange: 'NSE', canonicalSymbol: 'NIFTY50', kiteKey: 'NSE:NIFTY 50' },
      { indexId: 'sensex', name: 'SENSEX', exchange: 'BSE', canonicalSymbol: 'SENSEX', kiteKey: 'BSE:SENSEX' },
      { indexId: 'banknifty', name: 'BANK NIFTY', exchange: 'NSE', canonicalSymbol: 'BANKNIFTY', kiteKey: 'NSE:NIFTY BANK' },
    ];

    const queryParams = defs.map((d) => `i=${encodeURIComponent(d.kiteKey)}`).join('&');
    const url = `${this.baseUrl}/quote?${queryParams}`;
    const payload = await fetchProviderJsonWithResilience<KiteQuoteEnvelope>({
      providerId: KiteConnectMarketDataProvider.PROVIDER_ID,
      url,
      headers: {
        Authorization: authHeader,
        'X-Kite-Version': '3',
      },
      timeoutMs: this.options.timeoutMs,
      rateLimitPerMinute: this.options.rateLimitPerMinute,
      rateLimiter: this.options.rateLimiter,
      fetchImpl: this.options.fetchImpl,
    });

    if (payload.status !== 'success' || !payload.data) {
      throw new MarketProviderError('INVALID_RESPONSE', payload.message || 'Kite indices payload invalid.');
    }

    const indices: NormalizedIndexQuote[] = [];
    for (const def of defs) {
      const item = payload.data[def.kiteKey];
      if (!item) continue;
      const q = this.mapKiteQuoteItem(def.exchange, def.canonicalSymbol, item, 'INDEX');
      indices.push({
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
        freshness: q.freshness ?? 'FRESH',
        isCached: false,
        cachedAt: null,
        provenance: q.provenance,
      });
    }

    if (indices.length === 0) {
      throw new MarketProviderError('UPSTREAM_UNAVAILABLE', 'No NSE/BSE indices returned by Kite Connect.');
    }
    return indices;
  }

  private async loadInstrumentDirectory(): Promise<InstrumentDirectoryRecord[]> {
    const nowMs = Date.now();
    // Exchange BOD CSV directory refreshes once per day; retain up to 15 min in adapter memory
    if (this.instrumentDirectoryCache && nowMs - this.instrumentDirectoryCache.fetchedAtMs < 15 * 60_000) {
      return this.instrumentDirectoryCache.records;
    }

    const { authHeader } = this.assertConfigured();
    const nowIso = new Date(nowMs).toISOString();
    const provenance = buildProvenance({
      sourceId: KiteConnectMarketDataProvider.PROVIDER_ID,
      sourceName: 'Zerodha Kite Instruments Master',
      feedMode: 'HISTORICAL',
      isLive: false,
      isDelayed: false,
      delayMinutes: null,
      exchangeTimestamp: nowIso,
      disclaimer:
        'Exchange instrument master CSV from Zerodha Kite Connect. Verify exchange trading permissions separately.',
    });

    const records: InstrumentDirectoryRecord[] = [];
    for (const exchange of ['NSE', 'BSE'] as Exchange[]) {
      const csv = await fetchProviderTextWithResilience({
        providerId: KiteConnectMarketDataProvider.PROVIDER_ID,
        url: `${this.baseUrl}/instruments/${exchange}`,
        headers: {
          Authorization: authHeader,
          'X-Kite-Version': '3',
        },
        timeoutMs: this.options.timeoutMs,
        rateLimitPerMinute: this.options.rateLimitPerMinute,
        rateLimiter: this.options.rateLimiter,
        fetchImpl: this.options.fetchImpl,
      });

      const lines = csv.split(/\r?\n/).filter(Boolean);
      if (lines.length < 2) continue;
      const headers = splitCsvLine(lines[0]);
      const idxToken = headers.indexOf('instrument_token');
      const idxSym = headers.indexOf('tradingsymbol');
      const idxName = headers.indexOf('name');
      const idxType = headers.indexOf('instrument_type');
      const idxSeg = headers.indexOf('segment');

      for (let i = 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        const sym = (cols[idxSym] ?? '').trim().toUpperCase();
        const token = (cols[idxToken] ?? '').trim();
        if (!sym || !token) continue;
        const companyName = (cols[idxName] ?? sym).trim() || sym;
        const seg = cols[idxSeg] ?? '';
        const rawType = cols[idxType] ?? '';

        records.push({
          instrumentId: makeInstrumentId(exchange, sym),
          exchange,
          symbol: sym,
          companyName,
          instrumentType: mapKiteInstrumentType(rawType, seg),
          isin: null,
          exchangeToken: token,
          tradingStatus: 'ACTIVE',
          sector: null,
          directoryUpdatedAt: nowIso,
          provenance,
        });
      }
    }

    this.instrumentDirectoryCache = { fetchedAtMs: nowMs, records };
    return records;
  }

  async searchInstruments(params: {
    query?: string;
    exchange?: Exchange | 'ALL';
    page?: number;
    limit?: number;
  }): Promise<InstrumentSearchResponse> {
    const records = await this.loadInstrumentDirectory();
    const q = (params.query ?? '').trim().toLowerCase();
    const exchangeFilter = params.exchange ?? 'ALL';
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(Math.max(1, params.limit ?? 20), 100);

    const filtered = records.filter((rec) => {
      if (exchangeFilter !== 'ALL' && rec.exchange !== exchangeFilter) return false;
      if (!q) return true;
      return (
        rec.symbol.toLowerCase().includes(q) ||
        rec.companyName.toLowerCase().includes(q) ||
        rec.instrumentId.toLowerCase().includes(q)
      );
    });

    const start = (page - 1) * limit;
    const paged = filtered.slice(start, start + limit);
    const provenance =
      paged[0]?.provenance ??
      buildProvenance({
        sourceId: KiteConnectMarketDataProvider.PROVIDER_ID,
        sourceName: 'Zerodha Kite Instruments Master',
        feedMode: 'HISTORICAL',
        isLive: false,
        isDelayed: false,
        delayMinutes: null,
        exchangeTimestamp: new Date().toISOString(),
        disclaimer: 'Exchange instrument master CSV from Zerodha Kite Connect.',
      });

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
    const cleanSym = symbol.trim().toUpperCase();
    const records = await this.loadInstrumentDirectory();
    const match = records.find((r) => r.exchange === exchange && r.symbol === cleanSym);
    if (!match) {
      throw new MarketProviderError(
        'SYMBOL_NOT_FOUND',
        `Instrument ${exchange}:${cleanSym} not found in Kite instrument directory.`,
      );
    }
    return match;
  }

  async getHistoricalCandles(
    exchange: Exchange,
    symbol: string,
    interval: ChartInterval,
    limit: number,
    options?: { from?: string; to?: string },
  ): Promise<HistoricalCandleSeries> {
    const { authHeader } = this.assertConfigured();
    const instrument = await this.getInstrument(exchange, symbol);
    if (!instrument.exchangeToken) {
      throw new MarketProviderError(
        'SYMBOL_NOT_FOUND',
        `Instrument token missing for ${exchange}:${symbol} in Kite directory.`,
      );
    }

    const toDate = options?.to ? options.to.slice(0, 10) : new Date().toISOString().slice(0, 10);
    const defaultLookbackDays = interval === '1m' || interval === '5m' ? 5 : interval === '15m' || interval === '1h' ? 30 : 365;
    const fromDate =
      options?.from
        ? options.from.slice(0, 10)
        : new Date(Date.now() - defaultLookbackDays * 86_400_000).toISOString().slice(0, 10);

    const kiteInterval = KITE_INTERVAL_MAP[interval];
    if (!kiteInterval) {
      throw new MarketProviderError(
        'CAPABILITY_NOT_SUPPORTED',
        `Zerodha Kite Connect does not natively support the "${interval}" historical candle interval.`,
      );
    }
    const url = `${this.baseUrl}/instruments/historical/${encodeURIComponent(instrument.exchangeToken)}/${encodeURIComponent(kiteInterval)}?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`;

    const payload = await fetchProviderJsonWithResilience<KiteHistoricalEnvelope>({
      providerId: KiteConnectMarketDataProvider.PROVIDER_ID,
      url,
      headers: {
        Authorization: authHeader,
        'X-Kite-Version': '3',
      },
      timeoutMs: this.options.timeoutMs,
      rateLimitPerMinute: this.options.rateLimitPerMinute,
      rateLimiter: this.options.rateLimiter,
      fetchImpl: this.options.fetchImpl,
    });

    if (payload.status !== 'success' || !payload.data?.candles) {
      throw new MarketProviderError(
        'INVALID_RESPONSE',
        payload.message || `Invalid Kite historical candles response for ${exchange}:${symbol}.`,
      );
    }

    const rawBars: RawCandleInput[] = payload.data.candles.map((row) => ({
      timestamp: row[0],
      open: row[1],
      high: row[2],
      low: row[3],
      close: row[4],
      volume: row[5] ?? null,
    }));

    const normalized = normalizeAndValidateCandles(rawBars, interval);
    const latestTs =
      normalized.candles.length > 0
        ? normalized.candles[normalized.candles.length - 1].timestamp
        : new Date().toISOString();

    const provenance = buildProvenance({
      sourceId: KiteConnectMarketDataProvider.PROVIDER_ID,
      sourceName: 'Zerodha Kite Historical API',
      feedMode: 'HISTORICAL',
      isLive: false,
      isDelayed: false,
      delayMinutes: null,
      exchangeTimestamp: latestTs,
      disclaimer:
        'Historical OHLCV candles from Zerodha Kite Connect. Non-custodial research reference only.',
    });

    return {
      instrumentId: instrument.instrumentId,
      exchange,
      symbol: instrument.symbol,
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
    const configured = Boolean(this.options.apiKey && this.options.accessToken);
    if (!configured) {
      return {
        providerId: KiteConnectMarketDataProvider.PROVIDER_ID,
        displayName: 'Zerodha Kite Connect v3 (NSE & BSE)',
        configured: false,
        operational: false,
        feedMode: 'UNCONFIGURED',
        checkedAt,
        latencyMs: null,
        lastSuccessAt: this.lastSuccessAt,
        lastErrorCode: 'PROVIDER_NOT_CONFIGURED',
        message: 'Requires KITE_API_KEY and authenticated KITE_ACCESS_TOKEN.',
      };
    }

    const startedAt = Date.now();
    try {
      await this.getQuote('NSE', 'TCS');
      return {
        providerId: KiteConnectMarketDataProvider.PROVIDER_ID,
        displayName: 'Zerodha Kite Connect v3 (NSE & BSE)',
        configured: true,
        operational: true,
        feedMode: this.resolveQuoteMode(),
        checkedAt,
        latencyMs: Date.now() - startedAt,
        lastSuccessAt: this.lastSuccessAt,
        lastErrorCode: null,
        message: 'Kite Connect market quote connectivity verified.',
      };
    } catch (err) {
      return {
        providerId: KiteConnectMarketDataProvider.PROVIDER_ID,
        displayName: 'Zerodha Kite Connect v3 (NSE & BSE)',
        configured: true,
        operational: false,
        feedMode: this.resolveQuoteMode(),
        checkedAt,
        latencyMs: Date.now() - startedAt,
        lastSuccessAt: this.lastSuccessAt,
        lastErrorCode: err instanceof MarketProviderError ? err.code : 'UPSTREAM_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Kite Connect health probe failed.',
      };
    }
  }
}
