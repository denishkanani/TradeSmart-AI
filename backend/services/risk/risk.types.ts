/**
 * @fileoverview Deterministic type contracts for Phase 9 — Advanced Risk Analysis & Investment Intelligence Engine.
 * All metrics represent historical or hypothetical analytical observations — never forecasts or trade recommendations.
 */

import type { DataFeedMode } from '../../config/env';
import type { RiskReportType, SubscriptionTier } from '../../models/entities';
import type { FeedFreshness, MarketDataProvenance } from '../../providers/market_data/types';
import type { Exchange } from '../../schemas/market.schema';
import type { EvidenceReferenceItem } from '../ai/ai.types';

export const HYPOTHETICAL_SCENARIO_LABEL = 'HYPOTHETICAL SCENARIO — NOT A FORECAST.';

export const MANDATORY_RISK_DISCLAIMER =
  'Risk metrics, historical drawdown estimates, correlations, and hypothetical stress scenarios are provided strictly for educational and informational analysis. They are based on historical observations or user-defined assumptions and do NOT predict future performance or constitute investment advice or a recommendation to buy or sell securities. Market investments involve risk, including possible loss of principal. Consult a qualified SEBI-registered financial professional where appropriate.';

export type RiskLookbackPeriod = '1M' | '3M' | '6M' | '1Y';

export type VolatilityClassificationCode =
  | 'LOW_HISTORICAL_VOLATILITY'
  | 'MODERATE_HISTORICAL_VOLATILITY'
  | 'HIGH_HISTORICAL_VOLATILITY'
  | 'VERY_HIGH_HISTORICAL_VOLATILITY'
  | 'INSUFFICIENT_DATA';

export type ConcentrationRiskTier =
  | 'LOW_CONCENTRATION'
  | 'MODERATE_CONCENTRATION'
  | 'HIGH_CONCENTRATION'
  | 'VERY_HIGH_CONCENTRATION'
  | 'UNAVAILABLE';

export type RiskAnalysisDepth = 'BASIC' | 'DETAILED';

export interface VolatilityThresholdConfig {
  lowMaxPct: number;
  moderateMaxPct: number;
  highMaxPct: number;
}

export interface TransparentRiskClassification {
  code: VolatilityClassificationCode;
  label: string;
  description: string;
  basisMetric: 'ANNUALIZED_HISTORICAL_VOLATILITY_PCT';
  observedValuePct: number | null;
  observationPeriodDays: number;
  sampleReturnCount: number;
  thresholds: {
    lowMaxPct: number;
    moderateMaxPct: number;
    highMaxPct: number;
  };
  methodology: string;
  limitations: string[];
}

export interface DrawdownSeriesPoint {
  date: string;
  closeValue: number;
  runningPeak: number;
  drawdownPct: number;
}

export interface RollingVolatilityPoint {
  date: string;
  windowDays: number;
  annualizedVolatilityPct: number;
}

export interface ReturnDistributionStats {
  sampleSize: number;
  meanDailyReturnPct: number | null;
  medianDailyReturnPct: number | null;
  minDailyReturnPct: number | null;
  maxDailyReturnPct: number | null;
  skewness: number | null;
  percentile5DailyReturnPct: number | null;
  positiveDays: number;
  negativeDays: number;
  flatDays: number;
}

export interface HistoricalPriceGapStats {
  evaluatedTransitions: number;
  maxAbsOvernightGapPct: number | null;
  maxAbsGapDate: string | null;
  gapsOver2PctCount: number;
  gapsOver5PctCount: number;
  averageAbsGapPct: number | null;
}

export interface StockPriceRiskMetrics {
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA';
  observationDays: number;
  dailyReturnCount: number;
  dailyVolatilityPct: number | null;
  annualizedVolatilityPct: number | null;
  downsideVolatilityAnnualizedPct: number | null;
  maxDrawdownPct: number | null;
  maxDrawdownPeakDate: string | null;
  maxDrawdownTroughDate: string | null;
  currentDrawdownFromPeakPct: number | null;
  rollingVolatility20dLatestPct: number | null;
  rollingVolatilitySeries: RollingVolatilityPoint[];
  drawdownSeries: DrawdownSeriesPoint[];
  returnDistribution: ReturnDistributionStats | null;
  overnightGaps: HistoricalPriceGapStats | null;
}

export interface StockMomentumTrendRiskMetrics {
  rsi14: number | null;
  rsiZone: 'OVERBOUGHT_ZONE' | 'OVERSOLD_ZONE' | 'NEUTRAL_ZONE' | 'UNAVAILABLE';
  sma20: number | null;
  sma50: number | null;
  ema20: number | null;
  distanceFromSma20Pct: number | null;
  distanceFromSma50Pct: number | null;
  macdStatus: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'UNAVAILABLE';
  bollingerPosition: 'ABOVE_UPPER' | 'UPPER_HALF' | 'LOWER_HALF' | 'BELOW_LOWER' | 'UNAVAILABLE';
  volatilityExpansionRatio: number | null;
  volatilityRegime: 'EXPANDING' | 'CONTRACTING' | 'STABLE' | 'UNAVAILABLE';
  trendInstabilityScore: number | null;
  trendStabilityLabel: 'STABLE_DIRECTION' | 'MODERATE_CHOP' | 'HIGH_CHOP' | 'UNAVAILABLE';
  momentumDeteriorationFlag: boolean | null;
  notes: string[];
}

export interface StockLiquidityVolumeRiskMetrics {
  status: 'AVAILABLE' | 'PARTIAL' | 'UNAVAILABLE';
  volumeCoveragePct: number;
  validVolumeDays: number;
  averageDailyVolume: number | null;
  latestVolume: number | null;
  latestVolumeVsAvgRatio: number | null;
  volumeConsistencyCv: number | null;
  volumeConsistencyLabel: 'CONSISTENT_VOLUME' | 'MODERATE_VARIABILITY' | 'IRREGULAR_VOLUME' | 'UNAVAILABLE';
  turnoverApproxInr: number | null;
  bidAskSpreadAvailable: false;
  orderBookDepthAvailable: false;
  limitations: string[];
}

export interface RiskCalculationMetadata {
  calculatedAt: string;
  lookbackPeriod: RiskLookbackPeriod;
  effectiveLookbackDays: number;
  annualizationFactor: 252;
  dataFeedMode: DataFeedMode;
  providerId: string;
  freshness: FeedFreshness;
  staleDataWarning: boolean;
  stalenessDetails: string | null;
  depth: RiskAnalysisDepth;
  tier: SubscriptionTier;
  cached: boolean;
}

export interface AiRiskExplanationBlock {
  status: 'GENERATED' | 'UNCONFIGURED' | 'VALIDATION_FAILED' | 'NOT_REQUESTED' | 'QUOTA_EXCEEDED';
  summary: string | null;
  keyRiskDrivers: string[];
  educationalContext: string[];
  limitations: string[];
  evidenceIdsUsed: string[];
  providerId: string;
  modelId: string;
  generatedAt: string | null;
  disclaimer: string;
  message: string | null;
}

export interface StockRiskAnalysisReport {
  reportType: 'STOCK_RISK';
  instrument: {
    instrumentId: string;
    exchange: Exchange;
    symbol: string;
    companyName: string;
    sector: string | null;
    lastPrice: number | null;
    changePercent: number | null;
    quoteTimestamp: string | null;
  };
  classification: TransparentRiskClassification;
  priceRisk: StockPriceRiskMetrics;
  momentumTrendRisk: StockMomentumTrendRiskMetrics;
  liquidityVolumeRisk: StockLiquidityVolumeRiskMetrics;
  dataCoverage: {
    candleCount: number;
    startDate: string | null;
    endDate: string | null;
    missingOrInvalidBarsSkipped: number;
    stalePriceFlag: boolean;
    coverageNotes: string[];
  };
  provenance: MarketDataProvenance | null;
  evidenceReferences: EvidenceReferenceItem[];
  calculationMetadata: RiskCalculationMetadata;
  aiExplanation: AiRiskExplanationBlock;
  disclaimer: string;
  historyId?: string | null;
}

export interface PortfolioHoldingExposureItem {
  holdingId: string;
  instrumentId: string;
  exchange: Exchange;
  symbol: string;
  sector: string;
  sectorSource: 'HOLDING_RECORD' | 'INSTRUMENT_MASTER' | 'UNCLASSIFIED';
  quantity: number;
  averagePurchasePriceInr: number;
  investedAmountInr: number;
  currentPriceInr: number | null;
  currentEstimatedValueInr: number | null;
  unrealizedPnlInr: number | null;
  unrealizedPnlPct: number | null;
  allocationBasis: 'CURRENT_MARKET_VALUE' | 'COST_BASIS_FALLBACK';
  allocationPct: number;
  priceFreshness: FeedFreshness | 'MISSING';
  stalePriceFlag: boolean;
  missingPriceFlag: boolean;
}

export interface BucketAllocationItem {
  label: string;
  holdingCount: number;
  investedAmountInr: number;
  currentEstimatedValueInr: number | null;
  allocationPct: number;
  verifiedClassification: boolean;
}

export interface PortfolioExposureAnalysis {
  portfolioId: string;
  portfolioName: string;
  holdingCount: number;
  pricedHoldingCount: number;
  unpricedHoldingCount: number;
  staleHoldingCount: number;
  totalInvestedAmountInr: number;
  totalCurrentEstimatedValueInr: number | null;
  pricedCurrentEstimatedValueInr: number;
  unpricedInvestedExposureInr: number;
  unpricedExposurePctOfInvested: number;
  totalUnrealizedPnlInr: number | null;
  totalUnrealizedPnlPct: number | null;
  valuationBasis: 'CURRENT_MARKET_VALUE' | 'MIXED_WITH_COST_FALLBACK' | 'COST_BASIS_ONLY';
  valuationComplete: boolean;
  dataCoveragePct: number;
  concentration: {
    largestHoldingSymbol: string | null;
    largestHoldingPct: number | null;
    top5HoldingsPct: number | null;
    hhiScore: number | null;
    effectiveNumberOfHoldings: number | null;
    concentrationTier: ConcentrationRiskTier;
    concentrationLabel: string;
    concentrationDescription: string;
  };
  holdingAllocations: PortfolioHoldingExposureItem[];
  sectorAllocations: BucketAllocationItem[];
  exchangeAllocations: BucketAllocationItem[];
  missingPriceHoldings: Array<{
    holdingId: string;
    exchange: Exchange;
    symbol: string;
    investedAmountInr: number;
    reason: string;
  }>;
  stalePriceHoldings: Array<{
    holdingId: string;
    exchange: Exchange;
    symbol: string;
    quoteTimestamp: string | null;
    freshness: FeedFreshness;
  }>;
  assumptionsAndLimitations: string[];
}

export interface CorrelationPairInsight {
  instrumentA: string;
  instrumentB: string;
  correlation: number;
  alignedObservations: number;
  strengthLabel: 'STRONG_POSITIVE' | 'MODERATE_POSITIVE' | 'LOW_OR_NEUTRAL' | 'MODERATE_NEGATIVE' | 'STRONG_NEGATIVE';
}

export interface CorrelationCluster {
  clusterId: string;
  instruments: string[];
  averagePairwiseCorrelation: number;
  description: string;
}

export interface CorrelationMatrixResult {
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA' | 'TIER_RESTRICTED';
  minRequiredSamples: number;
  alignedTradingDays: number;
  startDate: string | null;
  endDate: string | null;
  instruments: Array<{
    instrumentId: string;
    exchange: Exchange;
    symbol: string;
    sampleCount: number;
  }>;
  matrix: Array<Array<number | null>>;
  highCorrelationPairs: CorrelationPairInsight[];
  negativeCorrelationPairs: CorrelationPairInsight[];
  correlatedClusters: CorrelationCluster[];
  averagePairwiseCorrelation: number | null;
  limitations: string[];
}

export interface PortfolioHistoricalRiskMetrics {
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA';
  alignedTradingDays: number;
  coveredHoldingCount: number;
  totalHoldingCount: number;
  coveredWeightPct: number;
  startDate: string | null;
  endDate: string | null;
  dailyVolatilityPct: number | null;
  annualizedVolatilityPct: number | null;
  downsideVolatilityAnnualizedPct: number | null;
  maxDrawdownPct: number | null;
  maxDrawdownPeakDate: string | null;
  maxDrawdownTroughDate: string | null;
  currentDrawdownFromPeakPct: number | null;
  rollingVolatility20dLatestPct: number | null;
  rollingVolatilitySeries: RollingVolatilityPoint[];
  drawdownSeries: DrawdownSeriesPoint[];
  worstDailyPeriods: Array<{ date: string; portfolioReturnPct: number }>;
  classification: TransparentRiskClassification;
  assumptions: string[];
  limitations: string[];
}

export interface PortfolioRiskAnalysisReport {
  reportType: 'PORTFOLIO_RISK';
  portfolioId: string;
  portfolioName: string;
  exposure: PortfolioExposureAnalysis;
  historicalRisk: PortfolioHistoricalRiskMetrics;
  correlation: CorrelationMatrixResult;
  evidenceReferences: EvidenceReferenceItem[];
  calculationMetadata: RiskCalculationMetadata;
  aiExplanation: AiRiskExplanationBlock;
  disclaimer: string;
  historyId?: string | null;
}

export interface StandaloneCorrelationReport {
  reportType: 'CORRELATION_ANALYSIS';
  correlation: CorrelationMatrixResult;
  evidenceReferences: EvidenceReferenceItem[];
  calculationMetadata: RiskCalculationMetadata;
  aiExplanation: AiRiskExplanationBlock;
  disclaimer: string;
  historyId?: string | null;
}

export type ScenarioType =
  | 'BROAD_MARKET_DECLINE'
  | 'SECTOR_DECLINE'
  | 'INDIVIDUAL_HOLDING_SHOCK'
  | 'VOLATILITY_EXPANSION'
  | 'MULTI_HOLDING_SHOCK'
  | 'CONCENTRATION_STRESS';

export interface ScenarioShockInput {
  targetType: 'ALL' | 'SECTOR' | 'HOLDING';
  targetKey?: string; // e.g. sector name or 'NSE:RELIANCE' / 'RELIANCE'
  shockPct: number; // bounded, e.g. -60 to +60
}

export interface ScenarioStressRequestInput {
  portfolioId: string;
  scenarioType: ScenarioType;
  scenarioName?: string;
  shocks: ScenarioShockInput[];
  volatilityMultiplier?: number; // for VOLATILITY_EXPANSION (bounded 1.1 to 3.0)
  includeAiExplanation?: boolean;
  focusPrompt?: string;
  saveToHistory?: boolean;
}

export interface ScenarioHoldingImpact {
  holdingId: string;
  instrumentId: string;
  exchange: Exchange;
  symbol: string;
  sector: string;
  quantity: number;
  basePriceInr: number;
  assumedShockPct: number;
  stressedPriceInr: number;
  baseValueInr: number;
  stressedValueInr: number;
  impactInr: number;
  impactPctOfHolding: number;
  contributionToPortfolioImpactPct: number | null;
}

export interface ScenarioStressReport {
  reportType: 'SCENARIO_STRESS';
  hypotheticalBanner: typeof HYPOTHETICAL_SCENARIO_LABEL;
  portfolioId: string;
  portfolioName: string;
  scenarioType: ScenarioType;
  scenarioName: string;
  appliedShocks: ScenarioShockInput[];
  volatilityExpansionPreview: {
    baseAnnualizedVolatilityPct: number | null;
    multiplier: number;
    hypotheticalExpandedVolatilityPct: number | null;
    note: string;
  } | null;
  summary: {
    valuedHoldingCount: number;
    unpricedExcludedCount: number;
    baseValuedPortfolioInr: number;
    stressedValuedPortfolioInr: number;
    totalImpactInr: number;
    totalImpactPct: number | null;
    largestImpactedHolding: {
      instrumentId: string;
      impactInr: number;
      assumedShockPct: number;
    } | null;
  };
  holdingImpacts: ScenarioHoldingImpact[];
  unpricedHoldingsExcluded: Array<{
    holdingId: string;
    instrumentId: string;
    investedAmountInr: number;
    reason: string;
  }>;
  assumptions: string[];
  limitations: string[];
  evidenceReferences: EvidenceReferenceItem[];
  calculationMetadata: RiskCalculationMetadata;
  aiExplanation: AiRiskExplanationBlock;
  disclaimer: string;
  historyId?: string | null;
}

export interface RiskEngineStatusResponse {
  operational: true;
  deterministicCalculationsReady: true;
  marketDataProvider: {
    providerId: string;
    feedMode: DataFeedMode;
    freshness: FeedFreshness;
  };
  aiExplainer: {
    configured: boolean;
    providerId: string;
    modelId: string;
    message: string;
  };
  thresholds: VolatilityThresholdConfig;
  bounds: {
    correlationMinSamples: number;
    scenarioMinPct: number;
    scenarioMaxPct: number;
  };
  tier: SubscriptionTier;
  entitlements: {
    detailedRiskAnalysis: boolean;
    correlationMatrixAccess: boolean;
    maxComparisonInstruments: number;
    maxScenarioShocks: number;
    maxRiskLookbackDays: number;
    maxRiskHistory: number;
  };
  disclaimer: string;
}

export type RiskHistorySummaryItem = {
  id: string;
  reportType: RiskReportType;
  title: string;
  subjectKey: string;
  portfolioId: string | null;
  summaryMetrics: Record<string, unknown>;
  calculationMetadata: Record<string, unknown>;
  createdAt: string;
};
