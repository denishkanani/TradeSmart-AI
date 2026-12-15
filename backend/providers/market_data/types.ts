/**
 * @fileoverview Provider-independent NSE/BSE market data contracts with mandatory provenance,
 * freshness classification, instrument reference metadata, and historical OHLCV structures.
 * Ensures LIVE, DELAYED, HISTORICAL, and MOCK data are strictly separated and never mislabeled.
 */

import type { DataFeedMode } from '../../config/env';
import type { ChartInterval, Exchange } from '../../schemas/market.schema';

export type InstrumentType = 'EQUITY' | 'INDEX' | 'ETF';
export type FeedFreshness = 'FRESH' | 'DELAYED' | 'STALE' | 'UNAVAILABLE';

export interface MarketDataProvenance {
  sourceId: string;
  sourceName: string;
  feedMode: DataFeedMode;
  isLive: boolean;
  isDelayed: boolean;
  delayMinutes: number | null;
  marketTimestamp: string;
  exchangeTimestamp?: string;
  sourceTimestamp?: string;
  fetchedAt: string;
  receivedAt?: string;
  timezone?: string;
  disclaimer: string;
}

export interface NormalizedMarketQuote {
  instrumentId?: string;
  exchange: Exchange;
  symbol: string;
  companyName?: string | null;
  instrumentType: InstrumentType;
  currency: 'INR';
  lastPrice: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  freshness?: FeedFreshness;
  isCached?: boolean;
  cachedAt?: string | null;
  provenance: MarketDataProvenance;
}

export interface NormalizedIndexQuote {
  indexId: string;
  name: string;
  exchange: Exchange;
  symbol: string;
  lastPrice: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  freshness: FeedFreshness;
  isCached: boolean;
  cachedAt: string | null;
  provenance: MarketDataProvenance;
}

export interface InstrumentDirectoryRecord {
  instrumentId: string; // Strictly exchange-qualified e.g. NSE:TCS or BSE:500325
  exchange: Exchange;
  symbol: string;
  companyName: string;
  instrumentType: InstrumentType;
  isin: string | null;
  exchangeToken: string | null;
  tradingStatus: string | null;
  sector: string | null;
  directoryUpdatedAt: string;
  provenance: MarketDataProvenance;
}

export interface InstrumentSearchResponse {
  items: InstrumentDirectoryRecord[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  isCached: boolean;
  provenance: MarketDataProvenance;
}

export interface NormalizedOhlcvBar {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface HistoricalCandleSeries {
  instrumentId?: string;
  exchange: Exchange;
  symbol: string;
  interval: ChartInterval;
  currency: 'INR';
  candles: NormalizedOhlcvBar[];
  freshness?: FeedFreshness;
  isCached?: boolean;
  cachedAt?: string | null;
  duplicateCountRemoved?: number;
  missingIntervalsNote?: string | null;
  provenance: MarketDataProvenance;
}

export interface MarketNewsHeadline {
  id: string;
  title: string;
  source: string;
  publishedAt: string;
  category: 'ALL' | 'MARKETS' | 'EQUITIES' | 'MACRO';
  url: string | null;
  provenance: MarketDataProvenance;
}

export interface ProviderCapabilities {
  providerId: string;
  displayName: string;
  supportedExchanges: Exchange[];
  supportedModes: DataFeedMode[];
  supportedIntervals?: ChartInterval[];
  requiresPaidLicenseForLive: boolean;
  commercialRedistributionAllowed: boolean;
  isConfigured: boolean;
  supportsQuotes: boolean;
  supportsHistorical: boolean;
  supportsIndices: boolean;
  supportsInstruments: boolean;
  supportsNews: boolean;
  rateLimitPerMinute: number;
  notes: string;
}

export interface ProviderHealthStatus {
  providerId: string;
  displayName?: string;
  configured: boolean;
  operational: boolean;
  feedMode: DataFeedMode | 'UNCONFIGURED';
  checkedAt: string;
  latencyMs?: number | null;
  lastSuccessAt?: string | null;
  lastErrorCode?: string | null;
  message: string;
}

export interface MarketDataProvider {
  getCapabilities(): ProviderCapabilities;
  getQuote(exchange: Exchange, symbol: string): Promise<NormalizedMarketQuote>;
  getBatchQuotes?(requests: Array<{ exchange: Exchange; symbol: string }>): Promise<NormalizedMarketQuote[]>;
  getIndices?(): Promise<NormalizedIndexQuote[]>;
  searchInstruments?(params: {
    query?: string;
    exchange?: Exchange | 'ALL';
    page?: number;
    limit?: number;
  }): Promise<InstrumentSearchResponse>;
  getInstrument?(exchange: Exchange, symbol: string): Promise<InstrumentDirectoryRecord>;
  getHistoricalCandles(
    exchange: Exchange,
    symbol: string,
    interval: ChartInterval,
    limit: number,
    options?: { from?: string; to?: string },
  ): Promise<HistoricalCandleSeries>;
  getMarketNews?(category?: string, limit?: number): Promise<MarketNewsHeadline[]>;
  healthCheck(): Promise<ProviderHealthStatus>;
}
