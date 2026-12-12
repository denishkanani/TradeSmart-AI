/**
 * @fileoverview Deterministic validation, freshness verification, and non-advisory guardrails
 * for TradeSmart AI Phase 11 Daily Market Reports.
 */

import { findProhibitedAdvisoryMatches } from '../ai/ai.guardrails';
import { MANDATORY_REPORT_DISCLOSURE, type DailyMarketReport } from './report.types';

export interface ReportFreshnessCheckResult {
  isFreshEnough: boolean;
  isExpired: boolean;
  isDataStale: boolean;
  reason: string | null;
}

/**
 * Evaluates whether a generated or persisted Daily Market Report satisfies freshness thresholds.
 */
export function evaluateReportFreshness(
  report: Pick<
    DailyMarketReport,
    'status' | 'expiresAt' | 'marketOverview' | 'riskAndLimitations'
  >,
  options: {
    nowMs?: number;
    maxDataAgeSeconds?: number;
  } = {},
): ReportFreshnessCheckResult {
  const nowMs = options.nowMs ?? Date.now();
  if (report.status === 'UNAVAILABLE') {
    return {
      isFreshEnough: false,
      isExpired: false,
      isDataStale: false,
      reason: 'Underlying market data is unavailable.',
    };
  }

  const expiresMs = Date.parse(report.expiresAt);
  const isExpired = Number.isFinite(expiresMs) && expiresMs <= nowMs;

  const rawFreshness = report.marketOverview.dataFreshness || report.riskAndLimitations.dataFreshness;
  const isFlaggedStale = report.status === 'STALE' || rawFreshness === 'STALE';

  let ageExceeded = false;
  if (options.maxDataAgeSeconds && report.riskAndLimitations.dataTimestamp) {
    const dataMs = Date.parse(report.riskAndLimitations.dataTimestamp);
    if (Number.isFinite(dataMs) && nowMs - dataMs > options.maxDataAgeSeconds * 1000) {
      ageExceeded = true;
    }
  }

  const isDataStale = isFlaggedStale || ageExceeded;
  if (isExpired && isDataStale) {
    return {
      isFreshEnough: false,
      isExpired: true,
      isDataStale: true,
      reason: 'Report has expired and underlying market snapshot is stale.',
    };
  }
  if (isExpired) {
    return {
      isFreshEnough: false,
      isExpired: true,
      isDataStale: false,
      reason: `Report validity window expired at ${report.expiresAt}.`,
    };
  }
  if (isDataStale) {
    return {
      isFreshEnough: false,
      isExpired: false,
      isDataStale: true,
      reason: 'Underlying market data freshness is marked STALE.',
    };
  }

  return {
    isFreshEnough: true,
    isExpired: false,
    isDataStale: false,
    reason: null,
  };
}

/**
 * Validates structural completeness, mandatory non-advisory disclosure, and zero prohibited language
 * before a Daily Market Report is saved or delivered via notifications.
 */
export function validateDailyMarketReport(report: DailyMarketReport): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!report.headline || !report.headline.trim()) {
    errors.push('Report headline is missing.');
  }
  if (!report.summaryText || !report.summaryText.trim()) {
    errors.push('Report summary text is missing.');
  }
  if (
    !report.riskAndLimitations?.mandatoryDisclosure ||
    !report.riskAndLimitations.mandatoryDisclosure.includes('non-custodial')
  ) {
    errors.push('Mandatory non-advisory disclosure is missing or altered.');
  }

  if (report.status === 'AVAILABLE') {
    const hasOverviewIndex =
      report.marketOverview.allIndices.length > 0 ||
      Boolean(report.marketOverview.nifty50 || report.marketOverview.sensex);
    if (!hasOverviewIndex) {
      errors.push('AVAILABLE report must contain at least one verified benchmark index snapshot.');
    }
  }

  // Enforce non-advisory boundaries on user-facing narrative strings
  const textToScan = [
    report.headline,
    report.summaryText,
    report.aiEnhancement.headline ?? '',
    report.aiEnhancement.executiveSummary ?? '',
    report.aiEnhancement.marketOverviewNarrative ?? '',
    report.aiEnhancement.technicalNarrative ?? '',
    report.aiEnhancement.riskNarrative ?? '',
    ...report.aiEnhancement.keyTakeaways,
  ].join('\n');

  const violations = findProhibitedAdvisoryMatches(textToScan);
  if (violations.length > 0) {
    errors.push(`Report contains prohibited advisory phrasing: ${violations.join(', ')}.`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Ensures canonical non-advisory disclosure is always present.
 */
export function enforceReportDisclosure(candidate?: string | null): string {
  if (candidate && candidate.trim() === MANDATORY_REPORT_DISCLOSURE) {
    return candidate.trim();
  }
  return MANDATORY_REPORT_DISCLOSURE;
}
