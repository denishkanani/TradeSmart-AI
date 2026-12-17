/**
 * @fileoverview Deterministic Informational Portfolio Alert Rule Evaluator (Phase 10).
 * Evaluates user-configured non-advisory monitoring rules against verified market quotes,
 * portfolio valuation changes, concentration thresholds, and data freshness/unavailability.
 *
 * Enforces cooldown windows and deterministic deduplication keys so repeated evaluations
 * never spam duplicate alert events.
 */

import type { PersistenceRepository } from '../../db/repository.types';
import type {
  PortfolioAlertEventEntity,
  PortfolioAlertRuleEntity,
} from '../../models/entities';
import { toIstDateString } from '../risk/risk.normalization';
import {
  MANDATORY_PORTFOLIO_DISCLAIMER,
  type PortfolioAlertEvaluationSummary,
  type PortfolioPerformanceReport,
} from './portfolio.intelligence.types';

function round2(value: number): number {
  return Number(value.toFixed(2));
}

export interface EvaluatedRuleCandidate {
  triggered: boolean;
  insufficientData: boolean;
  severity: 'INFO' | 'WARNING';
  title: string;
  message: string;
  observedValue: number | null;
  dedupeSuffix: string;
  dataFreshness: string;
}

export function evaluateSinglePortfolioAlertRule(
  rule: PortfolioAlertRuleEntity,
  report: PortfolioPerformanceReport,
): EvaluatedRuleCandidate {
  const targetKey =
    rule.exchange && rule.symbol ? `${rule.exchange}:${rule.symbol.toUpperCase()}` : null;

  switch (rule.alertType) {
    case 'HOLDING_PCT_MOVE': {
      const holding = targetKey
        ? report.holdings.find((h) => h.instrumentId === targetKey)
        : undefined;
      if (
        !holding ||
        typeof holding.dayChangePct !== 'number' ||
        !Number.isFinite(holding.dayChangePct)
      ) {
        return {
          triggered: false,
          insufficientData: true,
          severity: 'INFO',
          title: '',
          message: '',
          observedValue: null,
          dedupeSuffix: 'na',
          dataFreshness: holding?.priceFreshness ?? 'MISSING',
        };
      }
      const absMove = Math.abs(holding.dayChangePct);
      const threshold = Math.abs(rule.thresholdValue);
      if (absMove >= threshold) {
        const direction = holding.dayChangePct >= 0 ? 'UP' : 'DOWN';
        const sign = holding.dayChangePct >= 0 ? '+' : '';
        return {
          triggered: true,
          insufficientData: false,
          severity: 'INFO',
          title: `${holding.symbol} moved ${sign}${holding.dayChangePct.toFixed(2)}%`,
          message: `Informational alert: Tracked holding ${holding.instrumentId} recorded a daily move of ${sign}${holding.dayChangePct.toFixed(2)}%, reaching your ±${threshold.toFixed(2)}% threshold (latest verified price ₹${holding.currentPriceInr?.toFixed(2) ?? 'N/A'}).`,
          observedValue: holding.dayChangePct,
          dedupeSuffix: `${holding.instrumentId}:${direction}:${threshold.toFixed(2)}`,
          dataFreshness: holding.priceFreshness,
        };
      }
      return {
        triggered: false,
        insufficientData: false,
        severity: 'INFO',
        title: '',
        message: '',
        observedValue: holding.dayChangePct,
        dedupeSuffix: 'none',
        dataFreshness: holding.priceFreshness,
      };
    }

    case 'HOLDING_PRICE_ABOVE': {
      const holding = targetKey
        ? report.holdings.find((h) => h.instrumentId === targetKey)
        : undefined;
      if (!holding || holding.currentPriceInr === null) {
        return {
          triggered: false,
          insufficientData: true,
          severity: 'INFO',
          title: '',
          message: '',
          observedValue: null,
          dedupeSuffix: 'na',
          dataFreshness: holding?.priceFreshness ?? 'MISSING',
        };
      }
      if (holding.currentPriceInr >= rule.thresholdValue) {
        return {
          triggered: true,
          insufficientData: false,
          severity: 'INFO',
          title: `${holding.symbol} price at or above ₹${rule.thresholdValue.toFixed(2)}`,
          message: `Informational price alert: ${holding.instrumentId} reached ₹${holding.currentPriceInr.toFixed(2)}, crossing your configured upper level of ₹${rule.thresholdValue.toFixed(2)}.`,
          observedValue: holding.currentPriceInr,
          dedupeSuffix: `${holding.instrumentId}:ABOVE:${rule.thresholdValue.toFixed(2)}`,
          dataFreshness: holding.priceFreshness,
        };
      }
      return {
        triggered: false,
        insufficientData: false,
        severity: 'INFO',
        title: '',
        message: '',
        observedValue: holding.currentPriceInr,
        dedupeSuffix: 'none',
        dataFreshness: holding.priceFreshness,
      };
    }

    case 'HOLDING_PRICE_BELOW': {
      const holding = targetKey
        ? report.holdings.find((h) => h.instrumentId === targetKey)
        : undefined;
      if (!holding || holding.currentPriceInr === null) {
        return {
          triggered: false,
          insufficientData: true,
          severity: 'INFO',
          title: '',
          message: '',
          observedValue: null,
          dedupeSuffix: 'na',
          dataFreshness: holding?.priceFreshness ?? 'MISSING',
        };
      }
      if (holding.currentPriceInr <= rule.thresholdValue) {
        return {
          triggered: true,
          insufficientData: false,
          severity: 'WARNING',
          title: `${holding.symbol} price at or below ₹${rule.thresholdValue.toFixed(2)}`,
          message: `Informational price alert: ${holding.instrumentId} traded at ₹${holding.currentPriceInr.toFixed(2)}, at or below your configured lower level of ₹${rule.thresholdValue.toFixed(2)}.`,
          observedValue: holding.currentPriceInr,
          dedupeSuffix: `${holding.instrumentId}:BELOW:${rule.thresholdValue.toFixed(2)}`,
          dataFreshness: holding.priceFreshness,
        };
      }
      return {
        triggered: false,
        insufficientData: false,
        severity: 'INFO',
        title: '',
        message: '',
        observedValue: holding.currentPriceInr,
        dedupeSuffix: 'none',
        dataFreshness: holding.priceFreshness,
      };
    }

    case 'PORTFOLIO_VALUE_CHANGE_PCT': {
      const latestDay =
        report.dailySeries.length >= 2
          ? report.dailySeries[report.dailySeries.length - 1]
          : null;
      const hasDailyReturn =
        latestDay !== null &&
        typeof latestDay.dailyReturnPct === 'number' &&
        Number.isFinite(latestDay.dailyReturnPct);

      const dailyReturnPct = hasDailyReturn
        ? latestDay.dailyReturnPct
        : null;

      // Fallback: calculate the weighted daily portfolio move from
      // holdings with verified current values and finite daily changes.
      const valuedHoldings = report.holdings.filter(
        (holding) =>
          typeof holding.currentEstimatedValueInr === 'number' &&
          Number.isFinite(holding.currentEstimatedValueInr) &&
          holding.currentEstimatedValueInr > 0 &&
          typeof holding.dayChangePct === 'number' &&
          Number.isFinite(holding.dayChangePct),
      );

      const weightedValue = valuedHoldings.reduce(
        (total, holding) => total + holding.currentEstimatedValueInr!,
        0,
      );

      const weightedDailyReturnPct =
        weightedValue > 0
          ? valuedHoldings.reduce(
              (total, holding) =>
                total +
                holding.currentEstimatedValueInr! * holding.dayChangePct!,
              0,
            ) / weightedValue
          : null;

      // Alert on the latest verified quote moves first. The historical daily
      // series is a candle-derived return and can lag an intraday REST quote;
      // preferring it suppresses legitimate alerts when the broker quote has
      // moved materially since the last completed candle.
      const observedPct = weightedDailyReturnPct ?? dailyReturnPct;
      const selectedDailyReturn = weightedDailyReturnPct === null;
      if (observedPct === null) {
        return {
          triggered: false,
          insufficientData: true,
          severity: 'INFO',
          title: '',
          message: '',
          observedValue: null,
          dedupeSuffix: 'na',
          dataFreshness: report.freshness.overallStatus,
        };
      }

      const threshold = Math.abs(rule.thresholdValue);
      if (Math.abs(observedPct) >= threshold) {
        const sign = observedPct >= 0 ? '+' : '';
        const basisLabel = selectedDailyReturn ? 'latest session change' : 'weighted holding daily change';
        return {
          triggered: true,
          insufficientData: false,
          severity: observedPct < 0 ? 'WARNING' : 'INFO',
          title: `Portfolio ${basisLabel} reached ${sign}${round2(observedPct)}%`,
          message: `Informational portfolio alert: "${report.portfolio.name}" recorded a ${basisLabel} of ${sign}${round2(observedPct)}%, exceeding your ±${threshold.toFixed(2)}% threshold.`,
          observedValue: round2(observedPct),
          dedupeSuffix: `PORTFOLIO:${observedPct >= 0 ? 'UP' : 'DOWN'}:${threshold.toFixed(2)}`,
          dataFreshness: report.freshness.overallStatus,
        };
      }
      return {
        triggered: false,
        insufficientData: false,
        severity: 'INFO',
        title: '',
        message: '',
        observedValue: round2(observedPct),
        dedupeSuffix: 'none',
        dataFreshness: report.freshness.overallStatus,
      };
    }

    case 'CONCENTRATION_THRESHOLD': {
      const reportedLargestPct = report.allocation.concentration.largestHoldingPct;
      const reportedLargestSym = report.allocation.concentration.largestHoldingSymbol;

      const valuedHoldings = report.holdings.filter(
        (holding) =>
          typeof holding.currentEstimatedValueInr === 'number' &&
          Number.isFinite(holding.currentEstimatedValueInr) &&
          holding.currentEstimatedValueInr > 0,
      );

      const totalVerifiedValue = valuedHoldings.reduce(
        (total, holding) => total + holding.currentEstimatedValueInr!,
        0,
      );

      const derivedLargest = [...valuedHoldings].sort(
        (a, b) =>
          (b.currentEstimatedValueInr ?? 0) -
          (a.currentEstimatedValueInr ?? 0),
      )[0];

      const derivedLargestPct =
        totalVerifiedValue > 0 && derivedLargest
          ? round2(
              ((derivedLargest.currentEstimatedValueInr ?? 0) /
                totalVerifiedValue) *
                100,
            )
          : null;

      const largestPct =
        derivedLargestPct ??
        (typeof reportedLargestPct === 'number' &&
        Number.isFinite(reportedLargestPct)
          ? reportedLargestPct
          : null);

      const largestSym =
        reportedLargestSym ??
        derivedLargest?.symbol ??
        null;

      if (largestPct === null || !largestSym) {
        return {
          triggered: false,
          insufficientData: true,
          severity: 'INFO',
          title: '',
          message: '',
          observedValue: null,
          dedupeSuffix: 'na',
          dataFreshness: report.freshness.overallStatus,
        };
      }
      if (largestPct >= rule.thresholdValue) {
        return {
          triggered: true,
          insufficientData: false,
          severity: 'WARNING',
          title: `Single-holding concentration at ${largestPct.toFixed(1)}% (${largestSym})`,
          message: `Informational concentration alert: ${largestSym} represents ${largestPct.toFixed(1)}% of "${report.portfolio.name}", at or above your configured ${rule.thresholdValue.toFixed(1)}% concentration threshold (HHI ${report.allocation.concentration.hhiScore ?? 'N/A'}).`,
          observedValue: largestPct,
          dedupeSuffix: `CONC:${largestSym}:${rule.thresholdValue.toFixed(1)}`,
          dataFreshness: report.freshness.overallStatus,
        };
      }
      return {
        triggered: false,
        insufficientData: false,
        severity: 'INFO',
        title: '',
        message: '',
        observedValue: largestPct,
        dedupeSuffix: 'none',
        dataFreshness: report.freshness.overallStatus,
      };
    }

    case 'DATA_STALE_OR_UNAVAILABLE': {
      const affectedSymbols = new Set([
        ...report.freshness.staleSymbols,
        ...report.freshness.missingSymbols,
        ...report.holdings
          .filter((holding) =>
            holding.priceFreshness === 'STALE' ||
            holding.priceFreshness === 'UNAVAILABLE' ||
            holding.priceFreshness === 'MISSING',
          )
          .map((holding) => holding.instrumentId),
      ].map((value) => value.trim().toUpperCase()));

      const affectedCount = affectedSymbols.size;
      if (affectedCount >= Math.max(1, rule.thresholdValue)) {
        const missingTxt =
          report.freshness.missingSymbols.length > 0
            ? `Missing quotes: ${report.freshness.missingSymbols.join(', ')}.`
            : '';
        const staleTxt =
          report.freshness.staleSymbols.length > 0
            ? `Stale quotes: ${report.freshness.staleSymbols.join(', ')}.`
            : '';
        return {
          triggered: true,
          insufficientData: false,
          severity: 'WARNING',
          title: `Market data freshness alert (${affectedCount} holding${affectedCount === 1 ? '' : 's'})`,
          message: `Informational data quality alert: ${affectedCount} holding(s) in "${report.portfolio.name}" have stale or unavailable verified quotes. ${missingTxt} ${staleTxt}`.trim(),
          observedValue: affectedCount,
          dedupeSuffix: `DATA_QUALITY:${report.freshness.overallStatus}:${affectedCount}`,
          dataFreshness: report.freshness.overallStatus,
        };
      }
      return {
        triggered: false,
        insufficientData: false,
        severity: 'INFO',
        title: '',
        message: '',
        observedValue: affectedCount,
        dedupeSuffix: 'none',
        dataFreshness: report.freshness.overallStatus,
      };
    }
  }
}

export async function evaluatePortfolioAlertRules(input: {
  repository: PersistenceRepository;
  userId: string;
  report: PortfolioPerformanceReport;
  nowIso?: string;
}): Promise<PortfolioAlertEvaluationSummary> {
  const evaluatedAt = input.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(evaluatedAt);
  const istDay = toIstDateString(evaluatedAt) ?? evaluatedAt.slice(0, 10);

  const rules = await input.repository.listPortfolioAlertRules(input.report.portfolio.id);
  const activeRules = rules.filter((r) => r.isActive);

  let newEventsCreated = 0;
  let suppressedByCooldownOrDedupe = 0;
  let skippedInsufficientData = 0;
  const newlyTriggeredEvents: PortfolioAlertEventEntity[] = [];

  for (const rule of activeRules) {
    const outcome = evaluateSinglePortfolioAlertRule(rule, input.report);
    if (outcome.insufficientData) {
      skippedInsufficientData += 1;
      continue;
    }
    if (!outcome.triggered) {
      continue;
    }

    // Cooldown window check
    if (rule.lastTriggeredAt) {
      const lastMs = Date.parse(rule.lastTriggeredAt);
      const cooldownMs = Math.max(1, rule.cooldownMinutes) * 60_000;
      if (Number.isFinite(lastMs) && nowMs - lastMs < cooldownMs) {
        suppressedByCooldownOrDedupe += 1;
        continue;
      }
    }

    // Deterministic cooldown-bucket dedupe key (prevents duplicate alerts on rapid re-evaluation)
    const bucketIndex = Math.floor(nowMs / (Math.max(1, rule.cooldownMinutes) * 60_000));
    const dedupeKey = `${istDay}:b${bucketIndex}:${outcome.dedupeSuffix}`.slice(0, 175);

    const inserted = await input.repository.createPortfolioAlertEventIfNew({
      ruleId: rule.id,
      portfolioId: input.report.portfolio.id,
      userId: input.userId,
      alertType: rule.alertType,
      dedupeKey,
      severity: outcome.severity,
      title: outcome.title.slice(0, 155),
      message: outcome.message.slice(0, 495),
      observedValue: outcome.observedValue,
      thresholdValue: rule.thresholdValue,
      dataFreshness: outcome.dataFreshness,
    });

    if (inserted.created) {
      newEventsCreated += 1;
      newlyTriggeredEvents.push(inserted.event);
      await input.repository.updatePortfolioAlertRule(rule.id, input.report.portfolio.id, {
        lastTriggeredAt: evaluatedAt,
      });
    } else {
      suppressedByCooldownOrDedupe += 1;
    }
  }

  const updatedRules = await input.repository.listPortfolioAlertRules(input.report.portfolio.id);
  const recentEvents = await input.repository.listPortfolioAlertEvents(
    input.report.portfolio.id,
    50,
  );

  return {
    portfolioId: input.report.portfolio.id,
    evaluatedAt,
    rulesEvaluated: activeRules.length,
    newEventsCreated,
    suppressedByCooldownOrDedupe,
    skippedInsufficientData,
    rules: updatedRules,
    recentEvents,
    newlyTriggeredEvents,
    disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
  };
}


