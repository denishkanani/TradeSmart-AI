/**
 * @fileoverview Deterministic MOCK market data provider for automated unit tests and offline contract validation.
 * NEVER exposed as live NSE/BSE prices; always tagged feedMode='MOCK' and isLive=false.
 */

import type { ChartInterval, Exchange } from '../../schemas/market.schema';
import {
  assertProvenanceIntegrity,
  buildProvenance,
  evaluateDataFreshness,
  MarketProviderError,
} from './base.provider';
import { makeInstrumentId, normalizeAndValidateCandles } from './schemas/providerResponse.schema';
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
} from './types';

interface FixtureInstrument {
  exchange: Exchange;
  symbol: string;
  companyName: string;
  instrumentType: InstrumentType;
  isin: string | null;
  sector: string | null;
  basePrice: number;
  previousClose: number;
}

const DETERMINISTIC_TEST_FIXTURES: FixtureInstrument[] = [
  {
    exchange: 'NSE',
    symbol: 'NIFTY50',
    companyName: 'NIFTY 50 Index (Test Fixture)',
    instrumentType: 'INDEX',
    isin: null,
    sector: 'Index',
    basePrice: 24150.0,
    previousClose: 24100.0,
  },
  {
    exchange: 'BSE',
    symbol: 'SENSEX',
    companyName: 'S&P BSE SENSEX Index (Test Fixture)',
    instrumentType: 'INDEX',
    isin: null,
    sector: 'Index',
    basePrice: 79820.0,
    previousClose: 79650.0,
  },
  {
    exchange: 'NSE',
    symbol: 'BANKNIFTY',
    companyName: 'NIFTY Bank Index (Test Fixture)',
    instrumentType: 'INDEX',
    isin: null,
    sector: 'Index',
    basePrice: 51420.0,
    previousClose: 51290.0,
  },
  {
    exchange: 'NSE',
    symbol: 'TCS',
    companyName: 'Tata Consultancy Services Limited (Mock Fixture)',
    instrumentType: 'EQUITY',
    isin: 'INE467B01029',
    sector: 'Information Technology',
    basePrice: 3920.5,
    previousClose: 3895.0,
  },
  {
    exchange: 'NSE',
    symbol: 'RELIANCE',
    companyName: 'Reliance Industries Limited (Mock Fixture)',
    instrumentType: 'EQUITY',
    isin: 'INE002A01018',
    sector: 'Oil, Gas & Consumable Fuels',
    basePrice: 1285.4,
    previousClose: 1278.0,
  },
  {
    exchange: 'BSE',
    symbol: '500325',
    companyName: 'Reliance Industries Limited (BSE Fixture)',
    instrumentType: 'EQUITY',
    isin: 'INE002A01018',
    sector: 'Oil, Gas & Consumable Fuels',
    basePrice: 1285.1,
    previousClose: 1278.0,
  },
];

export class MockMarketDataProvider implements MarketDataProvider {
  static readonly PROVIDER_ID = 'mock-deterministic';

  private buildMockProvenance(marketTs = '2026-01-01T09:15:00.000Z') {
    return buildProvenance({
      sourceId: MockMarketDataProvider.PROVIDER_ID,
      sourceName: 'Deterministic Contract Fixture',
      feedMode: 'MOCK',
      isLive: false,
      isDelayed: false,
      delayMinutes: null,
      exchangeTimestamp: marketTs,
      disclaimer: 'SIMULATED MOCK DATA for automated contract verification only — NOT real NSE/BSE prices.',
    });
  }

  getCapabilities(): ProviderCapabilities {
    return {
      providerId: MockMarketDataProvider.PROVIDER_ID,
      displayName: 'Deterministic Mock Fixture Provider (Dev/Test Only)',
      supportedExchanges: ['NSE', 'BSE'],
      supportedModes: ['MOCK'],
      supportedIntervals: ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'],
      requiresPaidLicenseForLive: false,
      commercialRedistributionAllowed: false,
      isConfigured: true,
      supportsQuotes: true,
      supportsHistorical: true,
      supportsIndices: true,
      supportsInstruments: true,
      supportsNews: false,
      rateLimitPerMinute: 1000,
      notes: 'Used solely for deterministic contract testing. Never represents live NSE/BSE market prices.',
    };
  }

  async getQuote(exchange: Exchange, symbol: string): Promise<NormalizedMarketQuote> {
    const normalizedSymbol = symbol.trim().toUpperCase();
    const match = DETERMINISTIC_TEST_FIXTURES.find(
      (item) => item.exchange === exchange && item.symbol === normalizedSymbol,
    );

    if (!match) {
      throw new MarketProviderError(
        'SYMBOL_NOT_FOUND',
        `Symbol ${exchange}:${normalizedSymbol} does not exist in deterministic mock fixtures.`,
      );
    }

    const change = Number((match.basePrice - match.previousClose).toFixed(2));
    const changePercent = Number(((change / match.previousClose) * 100).toFixed(2));
    const provenance = this.buildMockProvenance();

    const quote: NormalizedMarketQuote = {
      instrumentId: makeInstrumentId(exchange, normalizedSymbol),
      exchange,
      symbol: normalizedSymbol,
      companyName: match.companyName,
      instrumentType: match.instrumentType,
      currency: 'INR',
      lastPrice: match.basePrice,
      previousClose: match.previousClose,
      change,
      changePercent,
      open: match.previousClose,
      high: Math.max(match.basePrice, match.previousClose),
      low: Math.min(match.basePrice, match.previousClose),
      volume: 0,
      freshness: evaluateDataFreshness(provenance),
      isCached: false,
      cachedAt: null,
      provenance,
    };

    assertProvenanceIntegrity(quote.provenance);
    return quote;
  }

  async getBatchQuotes(requests: Array<{ exchange: Exchange; symbol: string }>): Promise<NormalizedMarketQuote[]> {
    return Promise.all(requests.map((r) => this.getQuote(r.exchange, r.symbol)));
  }

  async getIndices(): Promise<NormalizedIndexQuote[]> {
    const indexDefs: Array<{ id: string; name: string; exchange: Exchange; symbol: string }> = [
      { id: 'nifty50', name: 'NIFTY 50', exchange: 'NSE', symbol: 'NIFTY50' },
      { id: 'sensex', name: 'SENSEX', exchange: 'BSE', symbol: 'SENSEX' },
      { id: 'banknifty', name: 'BANK NIFTY', exchange: 'NSE', symbol: 'BANKNIFTY' },
    ];
    return Promise.all(
      indexDefs.map(async (def) => {
        const q = await this.getQuote(def.exchange, def.symbol);
        return {
          indexId: def.id,
          name: def.name,
          exchange: def.exchange,
          symbol: def.symbol,
          lastPrice: q.lastPrice,
          previousClose: q.previousClose,
          change: q.change,
          changePercent: q.changePercent,
          open: q.open,
          high: q.high,
          low: q.low,
          freshness: q.freshness ?? 'STALE',
          isCached: false,
          cachedAt: null,
          provenance: q.provenance,
        };
      }),
    );
  }

  async searchInstruments(params: {
    query?: string;
    exchange?: Exchange | 'ALL';
    page?: number;
    limit?: number;
  }): Promise<InstrumentSearchResponse> {
    const q = (params.query ?? '').trim().toLowerCase();
    const exchange = params.exchange ?? 'ALL';
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(Math.max(1, params.limit ?? 20), 100);
    const provenance = this.buildMockProvenance();

    const filtered = DETERMINISTIC_TEST_FIXTURES.filter((item) => {
      if (exchange !== 'ALL' && item.exchange !== exchange) return false;
      if (!q) return true;
      return item.symbol.toLowerCase().includes(q) || item.companyName.toLowerCase().includes(q);
    }).map<InstrumentDirectoryRecord>((item) => ({
      instrumentId: makeInstrumentId(item.exchange, item.symbol),
      exchange: item.exchange,
      symbol: item.symbol,
      companyName: item.companyName,
      instrumentType: item.instrumentType,
      isin: item.isin,
      exchangeToken: null,
      tradingStatus: 'MOCK_FIXTURE',
      sector: item.sector,
      directoryUpdatedAt: provenance.exchangeTimestamp ?? provenance.marketTimestamp,
      provenance,
    }));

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

  async getInstrument(exchange: Exchange, symbol: string): Promise<InstrumentDirectoryRecord> {
    const normalizedSymbol = symbol.trim().toUpperCase();
    const match = DETERMINISTIC_TEST_FIXTURES.find(
      (item) => item.exchange === exchange && item.symbol === normalizedSymbol,
    );
    if (!match) {
      throw new MarketProviderError(
        'SYMBOL_NOT_FOUND',
        `Instrument ${exchange}:${normalizedSymbol} not found in mock fixtures.`,
      );
    }
    const provenance = this.buildMockProvenance();
    return {
      instrumentId: makeInstrumentId(exchange, normalizedSymbol),
      exchange,
      symbol: normalizedSymbol,
      companyName: match.companyName,
      instrumentType: match.instrumentType,
      isin: match.isin,
      exchangeToken: null,
      tradingStatus: 'MOCK_FIXTURE',
      sector: match.sector,
      directoryUpdatedAt: provenance.exchangeTimestamp ?? provenance.marketTimestamp,
      provenance,
    };
  }

  async getHistoricalCandles(
    exchange: Exchange,
    symbol: string,
    interval: ChartInterval,
    limit: number,
  ): Promise<HistoricalCandleSeries> {
    const quote = await this.getQuote(exchange, symbol);
    const count = Math.min(Math.max(limit, 1), 10);
    const rawBars = Array.from({ length: count }, (_, idx) => {
      const ts = new Date(Date.UTC(2026, 0, 1 + idx, 9, 15, 0)).toISOString();
      return {
        timestamp: ts,
        open: quote.previousClose ?? quote.lastPrice ?? 100,
        high: quote.high ?? quote.lastPrice ?? 100,
        low: quote.low ?? quote.lastPrice ?? 100,
        close: quote.lastPrice ?? 100,
        volume: 0,
      };
    });

    const normalized = normalizeAndValidateCandles(rawBars, interval);
    const provenance = this.buildMockProvenance();

    const series: HistoricalCandleSeries = {
      instrumentId: makeInstrumentId(exchange, quote.symbol),
      exchange,
      symbol: quote.symbol,
      interval,
      currency: 'INR',
      candles: normalized.candles,
      freshness: evaluateDataFreshness(provenance),
      isCached: false,
      cachedAt: null,
      duplicateCountRemoved: normalized.duplicateCountDetected,
      missingIntervalsNote: normalized.missingIntervalsNote,
      provenance,
    };

    assertProvenanceIntegrity(series.provenance);
    return series;
  }

  async healthCheck(): Promise<ProviderHealthStatus> {
    return {
      providerId: MockMarketDataProvider.PROVIDER_ID,
      displayName: 'Deterministic Mock Fixture Provider (Dev/Test Only)',
      configured: true,
      operational: true,
      feedMode: 'MOCK',
      checkedAt: new Date().toISOString(),
      latencyMs: 0,
      lastSuccessAt: new Date().toISOString(),
      lastErrorCode: null,
      message: 'Deterministic mock fixture provider active for contract testing (not a live NSE/BSE feed).',
    };
  }
}
