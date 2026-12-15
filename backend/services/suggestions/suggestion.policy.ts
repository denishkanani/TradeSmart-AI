/**
 * @fileoverview Compliance and transparency validators for Stock Suggestion Engine outputs.
 */

import { assertProvenanceIntegrity } from '../../providers/market_data/base.provider';
import type { StockSuggestionRecord } from './suggestion.types';

export const STANDARD_SUGGESTION_DISCLAIMER =
  'Market intelligence and research insights are for informational and educational study only. TradeSmart AI is not a SEBI-registered investment adviser, broker, or custodian. Past performance does not guarantee future results.';

const PROHIBITED_GUARANTEE_PATTERNS = [
  /guaranteed\s+return/i,
  /risk[-\s]?free\s+profit/i,
  /100%\s+(certain|sure|guaranteed)/i,
  /assured\s+profit/i,
];

export class SuggestionComplianceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SuggestionComplianceError';
  }
}

export function assertSuggestionCompliance(suggestion: StockSuggestionRecord): void {
  if (!suggestion.symbol || !suggestion.exchange) {
    throw new SuggestionComplianceError('Stock suggestion must identify symbol and exchange.');
  }
  if (!suggestion.analysisTimestamp || Number.isNaN(Date.parse(suggestion.analysisTimestamp))) {
    throw new SuggestionComplianceError('Stock suggestion requires a valid ISO analysisTimestamp.');
  }

  assertProvenanceIntegrity(suggestion.dataSource);

  if (!suggestion.reasoning || suggestion.reasoning.trim().length < 15) {
    throw new SuggestionComplianceError('Stock suggestion must provide explicit analytical reasoning.');
  }
  if (!Array.isArray(suggestion.supportingIndicators) || suggestion.supportingIndicators.length === 0) {
    throw new SuggestionComplianceError('Stock suggestion must list at least one supporting indicator.');
  }
  if (!Array.isArray(suggestion.importantLimitations) || suggestion.importantLimitations.length === 0) {
    throw new SuggestionComplianceError('Stock suggestion must explicitly disclose important limitations.');
  }
  if (!suggestion.disclaimer || suggestion.disclaimer.trim().length < 20) {
    throw new SuggestionComplianceError('Stock suggestion must include a clear financial risk disclaimer.');
  }
  if (suggestion.signalScorePercent < 0 || suggestion.signalScorePercent > 100) {
    throw new SuggestionComplianceError('Signal strength percentage must be bounded between 0 and 100.');
  }

  const textCorpus = [
    suggestion.reasoning,
    suggestion.technicalAnalysis,
    suggestion.fundamentalAnalysis,
    suggestion.scenarios.upsideScenario,
    suggestion.scenarios.downsideScenario,
  ].join(' ');

  for (const pattern of PROHIBITED_GUARANTEE_PATTERNS) {
    if (pattern.test(textCorpus)) {
      throw new SuggestionComplianceError(
        `Suggestion text contains prohibited return-guarantee language matching ${pattern}.`,
      );
    }
  }
}
