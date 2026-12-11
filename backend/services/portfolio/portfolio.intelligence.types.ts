/**
 * @fileoverview Phase 10 Advanced Portfolio Intelligence & Performance Tracking contracts.
 * TradeSmart AI is strictly non-custodial: all holdings and transactions are manual
 * historical records; all portfolio figures are analytical estimates.
 */

import type {
  PortfolioAlertEventEntity,
  PortfolioAlertRuleEntity,
  PortfolioAlertType,
  PortfolioPerformanceSnapshotEntity,
  PortfolioTrackerEntity,
  PortfolioTransactionEntity,
  PortfolioTransactionType,
  TrackedHoldingEntity,
} from '../../models/entities';
import type { Exchange } from '../../schemas/market.schema';
import type { FeedFreshness, MarketDataProvenance } from '../../providers/market_data/types';
import type { PortfolioExposureAnalysis } from '../risk/risk.types';

export type PortfolioAnalyticsPeriod = '1M' | '3M' | '6M' | '1Y' | 'ALL';

export type PortfolioBenchmarkCode = 'NIFTY50' | 'SENSEX' | 'BANKNIFTY';

export const MANDATORY_PORTFOLIO_DISCLAIMER =
  'TradeSmart AI is a non-custodial market research and manual portfolio tracking platform. It does not hold investment funds, accept deposits, operate wallets, or execute brokerage orders. Portfolio valuations, returns, benchmark comparisons, and alerts are informational estimates based on manually recorded entries and available market data, and are not investment advice or guaranteed performance.';

export const BENCHMARK_COMPARISON_DISCLAIMER =
  'Benchmark comparison reflects historical price return alignment over overlapping verified trading sessions only. Benchmarks do not account for taxes, brokerage charges, or dividend reinvestment unless explicitly recorded. Historical relative performance does not indicate future returns.';

export interface LedgerSymbolSummary {
  instrumentId: string;
  exchange: Exchange;
  symbol: string;
  buyCount: number;
  sellCount: number;
  dividendCount: number;
  corporateActionCount: number;
  adjustmentCount: number;
  totalBoughtQty: number;
  totalSoldQty: number;
  ledgerOpenQty: number;
  ledgerAverageCostInr: number | null;
  ledgerOpenCostBasisInr: number;
  realizedPnlInr: number;
  dividendIncomeInr: number;
  chargesInr: number;
  otherAdjustmentsInr: number;
  oversoldWarning: boolean;
}

export interface LedgerCashFlowPoint {
  date: string; // YYYY-MM-DD
  amountInr: number; // negative = capital outflow (buy/charges), positive = capital inflow (sell/dividend/terminal value)
  label: string;
}

export interface LedgerAccountingSummary {
  costBasisMethod: 'WEIGHTED_AVERAGE';
  transactionCount: number;
  totalRealizedPnlInr: number;
  totalDividendIncomeInr: number;
  totalChargesInr: number;
  totalOtherAdjustmentsInr: number;
  totalBuyCostInr: number;
  totalSellProceedsInr: number;
  corporateActionCount: number;
  bySymbol: Record<string, LedgerSymbolSummary>;
  cashFlows: LedgerCashFlowPoint[];
  historyComplete: boolean;
  warnings: string[];
}

export interface HoldingPerformanceDetail {
  holdingId: string;
  instrumentId: string;
  exchange: Exchange;
  symbol: string;
  sector: string;
  tags: string[];
  quantity: number;
  averagePurchasePriceInr: number;
  investedAmountInr: number;
  currentPriceInr: number | null;
  dayChangePct: number | null;
  currentEstimatedValueInr: number | null;
  unrealizedPnlInr: number | null;
  unrealizedPnlPct: number | null;
  realizedPnlInr: number;
  dividendIncomeInr: number;
  chargesInr: number;
  totalGainLossInr: number | null;
  totalReturnPct: number | null;
  allocationPct: number;
  allocationBasis: 'CURRENT_MARKET_VALUE' | 'COST_BASIS_FALLBACK';
  priceFreshness: FeedFreshness | 'MISSING';
  stalePriceFlag: boolean;
  missingPriceFlag: boolean;
  purchaseDate: string;
  notes: string;
  quoteTimestamp: string | null;
}

export interface DailyPerformancePoint {
  date: string; // YYYY-MM-DD IST
  estimatedValueInr: number;
  dailyReturnPct: number;
  cumulativeReturnPct: number;
  normalizedIndex: number; // base 100 on anchor date
  externalCashFlowInr: number;
}

export interface MonthlyPerformancePoint {
  month: string; // YYYY-MM
  returnPct: number;
  tradingDays: number;
  startValueInr: number;
  endValueInr: number;
}

export interface ReturnMetricResult {
  valuePct: number | null;
  status: 'CALCULATED' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE';
  method: string;
  reason: string | null;
  annualizedPct?: number | null;
  annualizationNote?: string | null;
}

export interface PortfolioPerformanceReport {
  portfolio: PortfolioTrackerEntity;
  period: PortfolioAnalyticsPeriod;
  valuedAt: string;
  trackingPolicy: 'MANUAL_TRACKING_ONLY';
  summary: {
    holdingCount: number;
    pricedHoldingCount: number;
    unpricedHoldingCount: number;
    staleHoldingCount: number;
    transactionCount: number;
    investedCapitalInr: number;
    estimatedMarketValueInr: number | null;
    pricedMarketValueInr: number;
    unpricedInvestedExposureInr: number;
    unrealizedPnlInr: number | null;
    unrealizedPnlPct: number | null;
    realizedPnlInr: number;
    dividendIncomeInr: number;
    totalChargesInr: number;
    otherAdjustmentsInr: number;
    totalGainLossInr: number | null;
    simpleReturnPct: number | null;
    valuationComplete: boolean;
    dataCoveragePct: number;
  };
  returnMetrics: {
    simpleReturn: ReturnMetricResult;
    timeWeightedReturn: ReturnMetricResult;
    moneyWeightedReturnXirr: ReturnMetricResult;
  };
  holdings: HoldingPerformanceDetail[];
  topPerformers: HoldingPerformanceDetail[];
  worstPerformers: HoldingPerformanceDetail[];
  ledgerSummary: Omit<LedgerAccountingSummary, 'cashFlows'>;
  dailySeries: DailyPerformancePoint[];
  monthlyReturns: MonthlyPerformancePoint[];
  historicalCoverage: {
    status: 'COMPLETE' | 'PARTIAL' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE';
    alignedTradingDays: number;
    startDate: string | null;
    endDate: string | null;
    missingSymbols: string[];
    limitations: string[];
  };
  allocation: PortfolioExposureAnalysis;
  freshness: {
    overallStatus: 'FRESH' | 'DELAYED' | 'STALE' | 'PARTIAL' | 'UNAVAILABLE';
    providerNames: string[];
    latestMarketTimestamp: string | null;
    staleSymbols: string[];
    missingSymbols: string[];
  };
  snapshots: PortfolioPerformanceSnapshotEntity[];
  assumptionsAndLimitations: string[];
  disclaimer: string;
}

export interface BenchmarkSeriesPoint {
  date: string;
  portfolioNormalized: number; // base 100
  benchmarkNormalized: number; // base 100
  portfolioCumulativePct: number;
  benchmarkCumulativePct: number;
  spreadPctPoints: number;
}

export interface PortfolioBenchmarkComparison {
  portfolioId: string;
  portfolioName: string;
  period: PortfolioAnalyticsPeriod;
  benchmarkCode: PortfolioBenchmarkCode;
  benchmarkLabel: string;
  benchmarkExchange: Exchange;
  benchmarkSymbol: string;
  status: 'CALCULATED' | 'BENCHMARK_UNAVAILABLE' | 'PORTFOLIO_HISTORY_UNAVAILABLE' | 'INSUFFICIENT_OVERLAP';
  reason: string | null;
  alignedTradingDays: number;
  startDate: string | null;
  endDate: string | null;
  portfolioReturnPct: number | null;
  benchmarkReturnPct: number | null;
  relativeDifferencePctPoints: number | null;
  series: BenchmarkSeriesPoint[];
  benchmarkProvenance: MarketDataProvenance | null;
  assumptionsAndLimitations: string[];
  disclaimer: string;
  computedAt: string;
}

export interface PortfolioAlertEvaluationSummary {
  portfolioId: string;
  evaluatedAt: string;
  rulesEvaluated: number;
  newEventsCreated: number;
  suppressedByCooldownOrDedupe: number;
  skippedInsufficientData: number;
  rules: PortfolioAlertRuleEntity[];
  recentEvents: PortfolioAlertEventEntity[];
  newlyTriggeredEvents: PortfolioAlertEventEntity[];
  disclaimer: string;
}

export interface PortfolioAlertRuleInput {
  alertType: PortfolioAlertType;
  exchange: Exchange | null;
  symbol: string | null;
  thresholdValue: number;
  cooldownMinutes: number;
  isActive: boolean;
  notes: string;
}

export interface PortfolioTransactionInput {
  entryType: PortfolioTransactionType;
  entryDate: string;
  exchange: Exchange;
  symbol: string;
  quantity: number;
  recordedPriceInr: number;
  chargesInr: number;
  cashAmountInr: number | null;
  splitRatio: number | null;
  notes: string;
  referenceKey: string | null;
}

export interface PortfolioTransactionPatch {
  entryType?: PortfolioTransactionType;
  entryDate?: string;
  quantity?: number;
  recordedPriceInr?: number;
  chargesInr?: number;
  cashAmountInr?: number | null;
  splitRatio?: number | null;
  notes?: string;
}

export interface PortfolioAiExplanationResult {
  status: 'AVAILABLE' | 'UNCONFIGURED' | 'PROVIDER_UNAVAILABLE' | 'INSUFFICIENT_DATA';
  providerId: string;
  modelId: string;
  portfolioId: string;
  generatedAt: string;
  disclaimer: string;
  summary: string | null;
  performanceDrivers: string[];
  concentrationAndExposureNotes: string[];
  dataLimitationsAndCaveats: string[];
  educationalTakeaways: string[];
  citedMetrics: Array<{ label: string; value: string }>;
  reason: string | null;
  evidenceSummary: {
    holdingCount: number;
    pricedHoldingCount: number;
    valuationComplete: boolean;
    dataCoveragePct: number;
    hasTransactions: boolean;
  };
}

export interface PortfolioSnapshotSummaryRow {
  holdings: TrackedHoldingEntity[];
  transactions: PortfolioTransactionEntity[];
}
