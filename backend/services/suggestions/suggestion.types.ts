/**
 * @fileoverview Stock Suggestion & Research Insights contracts (NSE/BSE).
 * Insights are strictly educational/informational — never guaranteed returns or personalized SEBI-registered advice.
 */

import type { MarketDataProvenance } from '../../providers/market_data/types';
import type { Exchange } from '../../schemas/market.schema';

export type SuggestionStance = 'BUY_CANDIDATE' | 'HOLD_CANDIDATE' | 'AVOID_OR_WATCH';
export type SignalBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'VERY_HIGH';
export type SignalStrength = 'CAUTIOUS' | 'MODERATE' | 'STRONG';

export interface TechnicalIndicatorEvidence {
  name: string;
  reading: string;
  interpretation: SignalBias;
}

export interface StockSuggestionRecord {
  id: string;
  symbol: string;
  exchange: Exchange;
  stance: SuggestionStance;
  signalBias: SignalBias;
  analysisTimestamp: string;
  dataSource: MarketDataProvenance;
  reasoning: string;
  supportingIndicators: TechnicalIndicatorEvidence[];
  technicalAnalysis: string;
  fundamentalAnalysis: string;
  marketTrendAnalysis: string;
  riskAssessment: string;
  volatilityAnalysis: string;
  supportLevelsInr: number[];
  resistanceLevelsInr: number[];
  scenarios: {
    upsideScenario: string;
    downsideScenario: string;
  };
  riskLevel: RiskLevel;
  signalStrength: SignalStrength;
  signalScorePercent: number; // Signal strength indicator (0-100), never presented as certainty
  importantLimitations: string[];
  disclaimer: string;
  requiredTier: 'FREE' | 'PAID';
}

export interface StockSuggestionEngineContract {
  generateInsights(exchange: Exchange, symbol: string): Promise<StockSuggestionRecord>;
}
