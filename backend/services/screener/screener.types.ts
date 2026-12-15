/**
 * @fileoverview Core TypeScript contracts for Phase 7 — Advanced Stock Screener,
 * Stock Comparison, and Verified Fundamental Data Boundary.
 * Missing market, technical, or fundamental values remain strictly null and are never fabricated.
 */

import type { DataFeedMode } from '../../config/env';
import type {
  ScreenerExchangeScope,
  ScreenerLogicalOperator,
  SubscriptionTier,
} from '../../models/entities';
import type {
  FeedFreshness,
  MarketDataProvenance,
} from '../../providers/market_data/types';
import type { Exchange } from '../../schemas/market.schema';

export type ScreenerCategory = 'MARKET' | 'TECHNICAL' | 'FUNDAMENTAL';

export type ScreenerFilterField =
  // Market metrics (verified quotes / historical range)
  | 'lastPrice'
  | 'changePercent'
  | 'volume'
  | 'turnover'
  | 'marketCap'
  | 'high52Week'
  | 'low52Week'
  | 'pctFrom52WeekHigh'
  | 'pctFrom52WeekLow'
  // Technical metrics (computed from verified Phase 5 candles using Phase 6 math)
  | 'rsi14'
  | 'smaCrossover'
  | 'emaCrossover'
  | 'macdStatus'
  | 'bollingerPosition'
  | 'priceVsSma20'
  | 'priceVsSma50'
  | 'priceVsSma200'
  | 'volumeVsAvg20'
  // Fundamental metrics (only populated when a verified fundamental provider is connected)
  | 'peRatio'
  | 'pbRatio'
  | 'eps'
  | 'roe'
  | 'debtToEquity'
  | 'dividendYield'
  | 'revenueGrowth'
  | 'profitGrowth';

export type ScreenerOperator = 'gt' | 'gte' | 'lt' | 'lte' | 'between' | 'eq';

export interface ScreenerFilterRule {
  field: ScreenerFilterField;
  operator: ScreenerOperator;
  value?: number | string;
  valueTo?: number;
}

export interface ScreenerFilterOption {
  value: string;
  label: string;
}

export interface ScreenerFilterDefinition {
  field: ScreenerFilterField;
  label: string;
  category: ScreenerCategory;
  valueType: 'number' | 'enum';
  unit: string | null;
  operators: ScreenerOperator[];
  enumOptions?: ScreenerFilterOption[];
  minValue?: number;
  maxValue?: number;
  requiredTier: SubscriptionTier;
  requiresHistoricalCandles: boolean;
  requiresFundamentalProvider: boolean;
  description: string;
}

export interface ScreenerTemplateDefinition {
  id: string;
  name: string;
  category: ScreenerCategory;
  description: string;
  exchangeScope: ScreenerExchangeScope;
  logic: ScreenerLogicalOperator;
  filters: ScreenerFilterRule[];
  defaultSortBy: ScreenerSortField;
  defaultSortDir: 'asc' | 'desc';
  requiredTier: SubscriptionTier;
  requiresHistoricalCandles: boolean;
  requiresFundamentalProvider: boolean;
  nonAdvisoryNotice: string;
}

export type ScreenerSortField =
  | 'symbol'
  | 'companyName'
  | 'exchange'
  | 'lastPrice'
  | 'changePercent'
  | 'volume'
  | 'turnover'
  | 'marketCap'
  | 'rsi14'
  | 'volumeVsAvg20'
  | 'peRatio'
  | 'dividendYield'
  | 'debtToEquity';

export type CrossoverStatus = 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'ABOVE' | 'BELOW' | 'UNAVAILABLE';
export type MacdSignalStatus = 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'UNAVAILABLE';
export type BollingerPositionStatus =
  | 'ABOVE_UPPER'
  | 'UPPER_HALF'
  | 'LOWER_HALF'
  | 'BELOW_LOWER'
  | 'UNAVAILABLE';
export type PriceVsMaStatus = 'ABOVE' | 'BELOW' | 'UNAVAILABLE';

export interface CalculatedTechnicalMetrics {
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  ema20: number | null;
  ema50: number | null;
  macd: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  macdStatus: MacdSignalStatus;
  smaCrossover: CrossoverStatus;
  emaCrossover: CrossoverStatus;
  bollingerUpper: number | null;
  bollingerMiddle: number | null;
  bollingerLower: number | null;
  bollingerPosition: BollingerPositionStatus;
  priceVsSma20: PriceVsMaStatus;
  priceVsSma50: PriceVsMaStatus;
  priceVsSma200: PriceVsMaStatus;
  avgVolume20: number | null;
  volumeVsAvg20: number | null;
  high52Week: number | null;
  low52Week: number | null;
  pctFrom52WeekHigh: number | null;
  pctFrom52WeekLow: number | null;
  annualizedVolatilityPct: number | null;
  candleCount: number;
  calculatedFromInterval: '1D' | null;
}

export interface VerifiedFundamentalMetrics {
  marketCapInr: number | null;
  peRatio: number | null;
  pbRatio: number | null;
  epsInr: number | null;
  roePct: number | null;
  debtToEquity: number | null;
  dividendYieldPct: number | null;
  revenueGrowthPct: number | null;
  profitGrowthPct: number | null;
  asOf: string | null;
  sourceName: string | null;
}

export interface FundamentalDataProvider {
  readonly providerId: string;
  readonly displayName: string;
  readonly isConfigured: boolean;
  getBatchFundamentals(
    requests: Array<{ exchange: Exchange; symbol: string }>,
  ): Promise<Record<string, VerifiedFundamentalMetrics | null>>;
}

export interface ScreenerStockResult {
  instrumentId: string;
  exchange: Exchange;
  symbol: string;
  companyName: string;
  sector: string | null;
  // Raw market metrics from verified provider
  market: {
    lastPrice: number | null;
    previousClose: number | null;
    change: number | null;
    changePercent: number | null;
    open: number | null;
    high: number | null;
    low: number | null;
    volume: number | null;
    turnover: number | null;
    high52Week: number | null;
    low52Week: number | null;
    pctFrom52WeekHigh: number | null;
    pctFrom52WeekLow: number | null;
  };
  // Calculated technical signals clearly separated from raw market data
  technical: CalculatedTechnicalMetrics | null;
  // Fundamental ratios strictly from verified fundamental provider (null when unavailable)
  fundamentals: VerifiedFundamentalMetrics | null;
  freshness: FeedFreshness;
  provenance: MarketDataProvenance;
  dataLimitations: string[];
}

export interface ScreenerRunResult {
  items: ScreenerStockResult[];
  pagination: {
    page: number;
    limit: number;
    totalMatched: number;
    totalPages: number;
    totalCandidatesEvaluated: number;
    maxCandidatesPerScan: number;
  };
  appliedQuery: {
    exchangeScope: ScreenerExchangeScope;
    logic: ScreenerLogicalOperator;
    filters: ScreenerFilterRule[];
    templateId: string | null;
    sortBy: ScreenerSortField;
    sortDir: 'asc' | 'desc';
    searchQuery: string;
  };
  feedStatus: {
    configured: boolean;
    providerId: string | null;
    providerName: string | null;
    feedMode: DataFeedMode | 'UNCONFIGURED';
    freshness: FeedFreshness;
    lastUpdatedAt: string | null;
    message: string;
  };
  fundamentalProviderStatus: {
    configured: boolean;
    providerName: string | null;
    message: string;
  };
  dataLimitations: string[];
  nonAdvisoryDisclaimer: string;
}

export type ComparisonPeriod = '1M' | '3M' | '6M' | '1Y';

export interface StockComparisonPoint {
  date: string; // YYYY-MM-DD
  values: Record<string, number | null>; // instrumentId -> normalized % return (0 at base date)
  rawCloses: Record<string, number | null>; // instrumentId -> INR close
}

export interface StockComparisonItem {
  instrumentId: string;
  exchange: Exchange;
  symbol: string;
  companyName: string;
  available: boolean;
  unavailableReason: string | null;
  market: {
    lastPrice: number | null;
    change: number | null;
    changePercent: number | null;
    volume: number | null;
    turnover: number | null;
  };
  performance: {
    period: ComparisonPeriod;
    periodReturnPct: number | null;
    periodHigh: number | null;
    periodLow: number | null;
    startDate: string | null;
    endDate: string | null;
    candleCount: number;
  };
  risk: {
    annualizedVolatilityPct: number | null;
    maxDrawdownPct: number | null;
  };
  technical: CalculatedTechnicalMetrics | null;
  fundamentals: VerifiedFundamentalMetrics | null;
  freshness: FeedFreshness;
  provenance: MarketDataProvenance | null;
  limitations: string[];
}

export interface StockComparisonResult {
  period: ComparisonPeriod;
  items: StockComparisonItem[];
  normalizedSeries: StockComparisonPoint[];
  alignment: {
    comparableCount: number;
    commonStartDate: string | null;
    commonEndDate: string | null;
    dateRangeMismatchWarning: string | null;
  };
  fundamentalProviderStatus: {
    configured: boolean;
    providerName: string | null;
    message: string;
  };
  nonAdvisoryDisclaimer: string;
}
