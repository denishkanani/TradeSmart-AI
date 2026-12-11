/**
 * @fileoverview Provider-independent AI Market Intelligence, Stock Research,
 * Evidence Provenance, and News Intelligence type contracts (Phase 8).
 */

import type { DataFeedMode } from '../../config/env';
import type { AiResearchType, ScreenerExchangeScope, SubscriptionTier } from '../../models/entities';
import type { FeedFreshness } from '../../providers/market_data/types';
import type { Exchange } from '../../schemas/market.schema';

export const MANDATORY_AI_DISCLAIMER =
  'This information is provided for educational and informational purposes only. It is not personalized investment advice or a recommendation to buy or sell securities. Stock market investments involve risk, including possible loss of capital. Verify information independently and consult a qualified financial professional where appropriate.';

export type AiGenerationTask =
  | 'DAILY_MARKET_SUMMARY'
  | 'MARKET_TREND_ANALYSIS'
  | 'STOCK_RESEARCH_BASIC'
  | 'STOCK_RESEARCH_DETAILED'
  | 'NEWS_DIGEST'
  | 'RISK_EXPLANATION'
  | 'PORTFOLIO_EXPLANATION';

export interface AiJsonSchemaNode {
  type: 'OBJECT' | 'ARRAY' | 'STRING' | 'NUMBER' | 'INTEGER' | 'BOOLEAN';
  description?: string;
  properties?: Record<string, AiJsonSchemaNode>;
  items?: AiJsonSchemaNode;
  required?: string[];
  enum?: string[];
  nullable?: boolean;
}

export interface AiStructuredGenerationRequest {
  task: AiGenerationTask;
  systemInstruction: string;
  userPrompt: string;
  responseSchema: AiJsonSchemaNode;
  maxOutputTokens?: number;
  timeoutMs?: number;
  requestId?: string;
}

export interface AiTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AiStructuredGenerationResult {
  rawText: string;
  parsedJson: unknown;
  providerId: string;
  modelId: string;
  latencyMs: number;
  usage: AiTokenUsage;
  attempts: number;
}

export interface AiProviderHealth {
  providerId: string;
  displayName: string;
  configured: boolean;
  operational: boolean;
  modelId: string;
  checkedAt: string;
  message: string;
}

export interface AiProvider {
  readonly providerId: string;
  readonly displayName: string;
  readonly isConfigured: boolean;
  readonly modelId: string;

  generateStructuredJson(
    request: AiStructuredGenerationRequest,
  ): Promise<AiStructuredGenerationResult>;

  healthCheck(): Promise<AiProviderHealth>;
}

// ---------------------------------------------------------------------------
// Evidence & Provenance Contracts
// ---------------------------------------------------------------------------

export type EvidenceDataType =
  | 'MARKET_SESSION'
  | 'INDEX_SNAPSHOT'
  | 'EQUITY_QUOTE'
  | 'HISTORICAL_OHLCV'
  | 'CALCULATED_TECHNICALS'
  | 'VERIFIED_FUNDAMENTALS'
  | 'VERIFIED_NEWS'
  | 'DETERMINISTIC_OBSERVATION'
  | 'DETERMINISTIC_RISK_METRICS'
  | 'DETERMINISTIC_PORTFOLIO_METRICS';

export interface EvidenceReferenceItem {
  evidenceId: string;
  sourceProvider: string;
  instrumentId: string;
  exchange: Exchange | 'ALL';
  dataType: EvidenceDataType;
  observationTimestamp: string;
  feedMode: DataFeedMode | 'CALCULATED' | 'UNCONFIGURED';
  isLive: boolean;
  isDelayed: boolean;
  candleDateRange: { from: string; to: string; count: number } | null;
  freshness: FeedFreshness | 'CALCULATED';
  summary: string;
  verifiedNumbers: number[];
}

export interface EvidenceBundle {
  bundleId: string;
  createdAt: string;
  dataFingerprint: string;
  allowedInstrumentIds: string[];
  allowedSymbols: string[];
  items: EvidenceReferenceItem[];
  verifiedNumberPool: number[];
  unavailableSections: string[];
  fundamentalProviderConnected: boolean;
  newsProviderConnected: boolean;
}

export interface EvidenceValidationViolation {
  code:
    | 'UNKNOWN_EVIDENCE_ID'
    | 'UNSUPPORTED_NUMERIC_CLAIM'
    | 'UNKNOWN_INSTRUMENT'
    | 'FUTURE_TIMESTAMP'
    | 'PROHIBITED_ADVISORY_LANGUAGE'
    | 'UNAVAILABLE_DATA_CLAIM'
    | 'MISSING_DISCLAIMER'
    | 'SCHEMA_MISMATCH';
  field: string;
  message: string;
}

export interface EvidenceValidationResult {
  valid: boolean;
  violations: EvidenceValidationViolation[];
  referencedEvidenceIds: string[];
}

// ---------------------------------------------------------------------------
// Market Intelligence Reports
// ---------------------------------------------------------------------------

export type MarketSessionPhaseLabel =
  | 'PRE_MARKET'
  | 'REGULAR_SESSION'
  | 'POST_MARKET'
  | 'MARKET_HOLIDAY'
  | 'MARKET_CLOSED';

export interface IndexSummaryEntry {
  indexCode: string;
  exchange: Exchange;
  lastPrice: number | null;
  change: number | null;
  changePercent: number | null;
  observation: string;
  evidenceIds: string[];
}

export interface DailyMarketSummaryReport {
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA' | 'AI_NOT_CONFIGURED';
  sessionPhase: MarketSessionPhaseLabel;
  sessionLabel: string;
  istTimestamp: string;
  headline: string;
  executiveOverview: string;
  indicesOverview: {
    nifty50: IndexSummaryEntry | null;
    sensex: IndexSummaryEntry | null;
    bankNifty: IndexSummaryEntry | null;
  };
  marketBreadthContext: string;
  sectorPerformanceContext: string;
  volumeContext: string;
  volatilityContext: string;
  keyTechnicalMovements: Array<{
    title: string;
    detail: string;
    evidenceIds: string[];
  }>;
  dataLimitations: string[];
  evidenceSources: EvidenceReferenceItem[];
  providerMeta: {
    aiConfigured: boolean;
    providerId: string;
    modelId: string;
    cached: boolean;
    cacheExpiresAt: string | null;
    generatedAt: string;
  };
  disclaimer: string;
}

export type TrendDirectionLabel =
  | 'UPTREND_BIAS'
  | 'DOWNTREND_BIAS'
  | 'SIDEWAYS_CONSOLIDATION'
  | 'INSUFFICIENT_DATA';

export interface MarketTrendHorizonBlock {
  horizon: 'SHORT_TERM' | 'MEDIUM_TERM' | 'LONG_TERM';
  direction: TrendDirectionLabel;
  strength: 'STRONG' | 'MODERATE' | 'WEAK' | 'INSUFFICIENT_DATA';
  explanation: string;
  evidenceIds: string[];
}

export interface MarketTrendAnalysisReport {
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA' | 'AI_NOT_CONFIGURED';
  exchangeScope: ScreenerExchangeScope;
  sessionPhase: MarketSessionPhaseLabel;
  istTimestamp: string;
  trends: {
    shortTerm: MarketTrendHorizonBlock;
    mediumTerm: MarketTrendHorizonBlock;
    longTerm: MarketTrendHorizonBlock;
  };
  momentumContext: string;
  volatilityContext: string;
  volumeBehavior: string;
  technicalLevels: Array<{
    instrumentId: string;
    levelType: 'SUPPORT_ZONE' | 'RESISTANCE_ZONE' | 'MOVING_AVERAGE' | 'RANGE_BOUNDARY';
    value: number;
    basis: string;
    evidenceIds: string[];
  }>;
  dataLimitations: string[];
  evidenceSources: EvidenceReferenceItem[];
  providerMeta: {
    aiConfigured: boolean;
    providerId: string;
    modelId: string;
    cached: boolean;
    cacheExpiresAt: string | null;
    generatedAt: string;
  };
  disclaimer: string;
}

export type MarketObservationCategory =
  | 'UNUSUAL_VOLUME'
  | 'SIGNIFICANT_PRICE_MOVE'
  | 'MOVING_AVERAGE_CROSSOVER'
  | 'RSI_EXTREME'
  | 'MACD_CROSSOVER'
  | 'BREAKOUT_OR_BREAKDOWN'
  | 'VOLATILITY_EXPANSION'
  | 'SECTOR_RELATIVE_PERFORMANCE';

export interface MarketIntelligenceFeedItem {
  id: string;
  category: MarketObservationCategory;
  exchange: Exchange;
  symbol: string;
  companyName: string;
  instrumentId: string;
  headline: string;
  deterministicFact: string;
  aiExplanation: string | null;
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  observedAt: string;
  feedMode: DataFeedMode | 'CALCULATED';
  freshness: FeedFreshness;
  evidenceIds: string[];
  isAdvisory: false;
}

export interface MarketIntelligenceFeedResponse {
  exchangeScope: ScreenerExchangeScope;
  sessionPhase: MarketSessionPhaseLabel;
  istTimestamp: string;
  marketDataConfigured: boolean;
  aiConfigured: boolean;
  items: MarketIntelligenceFeedItem[];
  evidenceSources: EvidenceReferenceItem[];
  message: string;
  disclaimer: string;
}

// ---------------------------------------------------------------------------
// 16-Section AI Stock Research Report
// ---------------------------------------------------------------------------

export type StockResearchDepth = 'BASIC' | 'DETAILED';

export interface StockResearchSectionBlock {
  status: 'AVAILABLE' | 'UNAVAILABLE' | 'INSUFFICIENT_DATA';
  summary: string;
  keyPoints: string[];
  evidenceIds: string[];
}

export interface SupportResistanceObservation {
  type: 'SUPPORT' | 'RESISTANCE';
  levelInr: number;
  basis: string;
  evidenceIds: string[];
}

export interface StockResearchReportV8 {
  historyId: string | null;
  researchType: AiResearchType;
  depth: StockResearchDepth;
  // 1. Company and Instrument Overview
  companyOverview: {
    instrumentId: string;
    exchange: Exchange;
    symbol: string;
    companyName: string;
    sector: string | null;
    overviewText: string;
    evidenceIds: string[];
  };
  // 2. Current Data Snapshot
  currentDataSnapshot: {
    lastPriceInr: number | null;
    previousCloseInr: number | null;
    changeInr: number | null;
    changePercent: number | null;
    openInr: number | null;
    highInr: number | null;
    lowInr: number | null;
    volume: number | null;
    high52WeekInr: number | null;
    low52WeekInr: number | null;
    feedMode: DataFeedMode | 'UNCONFIGURED';
    freshness: FeedFreshness;
    sourceName: string | null;
    observationTimestamp: string | null;
    evidenceIds: string[];
  };
  // 3. Price and Trend Analysis
  priceAndTrendAnalysis: StockResearchSectionBlock;
  // 4. Technical Indicator Summary
  technicalIndicatorSummary: StockResearchSectionBlock & {
    metrics: {
      rsi14: number | null;
      sma20: number | null;
      sma50: number | null;
      sma200: number | null;
      ema20: number | null;
      ema50: number | null;
      macdStatus: string;
      smaCrossover: string;
      emaCrossover: string;
      bollingerPosition: string;
      candleCount: number;
    };
  };
  // 5. Momentum Analysis
  momentumAnalysis: StockResearchSectionBlock;
  // 6. Volume Analysis
  volumeAnalysis: StockResearchSectionBlock;
  // 7. Volatility Context
  volatilityContext: StockResearchSectionBlock & {
    annualizedVolatilityPct: number | null;
    maxDrawdownPct: number | null;
  };
  // 8. Support and Resistance Observations
  supportAndResistance: {
    status: 'AVAILABLE' | 'UNAVAILABLE' | 'INSUFFICIENT_DATA';
    summary: string;
    levels: SupportResistanceObservation[];
    evidenceIds: string[];
  };
  // 9. Fundamental Overview
  fundamentalOverview: StockResearchSectionBlock & {
    providerConnected: boolean;
    metrics: {
      marketCapInr: number | null;
      peRatio: number | null;
      pbRatio: number | null;
      epsInr: number | null;
      roePct: number | null;
      debtToEquity: number | null;
      dividendYieldPct: number | null;
      revenueGrowthPct: number | null;
      profitGrowthPct: number | null;
    };
  };
  // 10. Strengths and Weaknesses
  strengthsAndWeaknesses: {
    status: 'AVAILABLE' | 'INSUFFICIENT_DATA';
    strengths: string[];
    weaknesses: string[];
    evidenceIds: string[];
  };
  // 11. Key Risks
  keyRisks: {
    items: string[];
    evidenceIds: string[];
  };
  // 12. Missing or Unavailable Information
  missingOrUnavailableInformation: string[];
  // 13. Research Summary
  researchSummary: {
    summaryText: string;
    evidenceIds: string[];
  };
  // 14. Evidence and Data Sources
  evidenceSources: EvidenceReferenceItem[];
  // 15. Generated Timestamp & Execution Meta
  generatedAt: string;
  providerMeta: {
    providerId: string;
    modelId: string;
    latencyMs: number;
    tokenUsage: AiTokenUsage;
    tier: SubscriptionTier;
    cached: boolean;
  };
  // 16. Disclaimer
  disclaimer: string;
}

// ---------------------------------------------------------------------------
// Provider-Independent News Intelligence Contracts
// ---------------------------------------------------------------------------

export interface NewsArticleItem {
  id: string;
  headline: string;
  summary: string;
  sourceName: string;
  sourceUrl: string;
  publishedAt: string;
  retrievedAt: string;
  relatedInstruments: string[];
  freshness: 'FRESH' | 'RECENT' | 'STALE';
}

export interface NewsProvider {
  readonly providerId: string;
  readonly displayName: string;
  readonly isConfigured: boolean;

  fetchArticles(params: {
    exchange?: Exchange | 'ALL';
    symbol?: string;
    limit?: number;
  }): Promise<NewsArticleItem[]>;
}

export interface NewsIntelligenceResponse {
  providerConfigured: boolean;
  providerId: string;
  providerName: string | null;
  aiSummaryAvailable: boolean;
  aiDigest: {
    summary: string;
    keyThemes: string[];
    evidenceIds: string[];
  } | null;
  articles: NewsArticleItem[];
  evidenceSources: EvidenceReferenceItem[];
  message: string;
  generatedAt: string;
  disclaimer: string;
}
