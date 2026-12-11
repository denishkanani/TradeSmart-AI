/**
 * @fileoverview Goal-based SIP & investment planner domain contracts.
 */

export interface SipProjectionInput {
  monthlySipInr: number;
  expectedAnnualReturnPct: number;
  horizonYears: number;
  annualStepUpPct?: number;
}

export interface SipProjectionResult {
  totalInvestedInr: number;
  estimatedReturnsInr: number;
  projectedCorpusInr: number;
}

export interface InvestmentPlannerContract {
  calculateSipProjection(input: SipProjectionInput): SipProjectionResult;
}
