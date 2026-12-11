/**
 * @fileoverview Server-side AI market intelligence contracts (@google/genai).
 */

import type { Exchange } from '../../schemas/market.schema';

export type AiSignalRating = 'BULLISH_BIAS' | 'NEUTRAL' | 'BEARISH_BIAS' | 'INSUFFICIENT_DATA';

export interface StockAnalysisRequest {
  exchange: Exchange;
  symbol: string;
  timeframe: 'SHORT_TERM' | 'MEDIUM_TERM' | 'LONG_TERM';
  includePortfolioContext?: boolean;
}

export interface StockAnalysisReport {
  exchange: Exchange;
  symbol: string;
  rating: AiSignalRating;
  summary: string;
  keyObservations: string[];
  riskFactors: string[];
  generatedAt: string;
  modelUsed: string;
  disclaimer: string;
}

export interface AiAnalysisServiceContract {
  readonly isConfigured: boolean;
  analyzeStock(request: StockAnalysisRequest): Promise<StockAnalysisReport>;
}
