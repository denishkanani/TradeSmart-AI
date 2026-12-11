/**
 * @fileoverview Deterministic Hypothetical Scenario Stress Testing Engine (Phase 9).
 * Applies bounded percentage shocks to verified priced holdings without fabricating prices,
 * predicting future returns, or generating trade recommendations.
 */

import type { DataFeedMode } from '../../config/env';
import type { SubscriptionTier } from '../../models/entities';
import type { FeedFreshness } from '../../providers/market_data/types';
import type { EvidenceReferenceItem } from '../ai/ai.types';
import { round2 } from './risk.calculations';
import {
  HYPOTHETICAL_SCENARIO_LABEL,
  MANDATORY_RISK_DISCLAIMER,
  type PortfolioExposureAnalysis,
  type RiskAnalysisDepth,
  type RiskLookbackPeriod,
  type ScenarioHoldingImpact,
  type ScenarioShockInput,
  type ScenarioStressReport,
  type ScenarioType,
} from './risk.types';

export interface ScenarioExecutionInput {
  exposure: PortfolioExposureAnalysis;
  scenarioType: ScenarioType;
  scenarioName?: string;
  shocks: ScenarioShockInput[];
  volatilityMultiplier?: number;
  baseAnnualizedVolatilityPct?: number | null;
  lookbackPeriod: RiskLookbackPeriod;
  effectiveLookbackDays: number;
  dataFeedMode: DataFeedMode;
  providerId: string;
  freshness: FeedFreshness;
  depth: RiskAnalysisDepth;
  tier: SubscriptionTier;
}

function defaultScenarioTitle(scenarioType: ScenarioType, shocks: ScenarioShockInput[]): string {
  const first = shocks[0];
  switch (scenarioType) {
    case 'BROAD_MARKET_DECLINE':
      return `Broad Market Stress (${first ? `${first.shockPct}%` : 'Custom'})`;
    case 'SECTOR_DECLINE':
      return `Sector Stress: ${first?.targetKey ?? 'Selected Sector'} (${first ? `${first.shockPct}%` : 'Custom'})`;
    case 'INDIVIDUAL_HOLDING_SHOCK':
      return `Single-Holding Stress: ${first?.targetKey ?? 'Selected Holding'} (${first ? `${first.shockPct}%` : 'Custom'})`;
    case 'VOLATILITY_EXPANSION':
      return 'Volatility Expansion Stress Test';
    case 'CONCENTRATION_STRESS':
      return 'Top-Holding Concentration Stress Test';
    case 'MULTI_HOLDING_SHOCK':
      return `Multi-Holding Custom Stress (${shocks.length} shocks)`;
  }
}

function matchesHoldingShock(
  holding: { instrumentId: string; symbol: string; sector: string },
  shock: ScenarioShockInput,
  largestHoldingInstrumentId: string | null,
  scenarioType: ScenarioType,
): boolean {
  if (shock.targetType === 'ALL') {
    if (scenarioType === 'CONCENTRATION_STRESS' && largestHoldingInstrumentId) {
      return holding.instrumentId === largestHoldingInstrumentId;
    }
    return true;
  }
  const key = (shock.targetKey ?? '').trim().toUpperCase();
  if (!key) return false;
  if (shock.targetType === 'SECTOR') {
    return holding.sector.trim().toUpperCase() === key;
  }
  // HOLDING
  return (
    holding.instrumentId.toUpperCase() === key ||
    holding.symbol.toUpperCase() === key
  );
}

/**
 * Resolves net multiplicative shock factor when multiple shocks apply to the same holding:
 * e.g. -10% broad + -15% sector => (1 - 0.10) * (1 - 0.15) - 1 = -23.50% (bounded >= -99.9%).
 */
function resolveHoldingShockPct(
  holding: { instrumentId: string; symbol: string; sector: string },
  shocks: ScenarioShockInput[],
  largestHoldingInstrumentId: string | null,
  scenarioType: ScenarioType,
): number {
  let factor = 1;
  let matchedAny = false;
  for (const shock of shocks) {
    if (matchesHoldingShock(holding, shock, largestHoldingInstrumentId, scenarioType)) {
      matchedAny = true;
      factor *= 1 + shock.shockPct / 100;
    }
  }
  if (!matchedAny) return 0;
  const effectivePct = (Math.max(0.001, factor) - 1) * 100;
  return round2(effectivePct);
}

export function runHypotheticalScenarioStress(
  input: ScenarioExecutionInput,
): ScenarioStressReport {
  const nowIso = new Date().toISOString();
  const largestInstrumentId = input.exposure.concentration.largestHoldingSymbol;
  const scenarioName =
    input.scenarioName?.trim() || defaultScenarioTitle(input.scenarioType, input.shocks);

  const unpricedHoldingsExcluded: ScenarioStressReport['unpricedHoldingsExcluded'] = [];
  const rawImpacts: Array<Omit<ScenarioHoldingImpact, 'contributionToPortfolioImpactPct'>> = [];

  let baseValuedPortfolioInr = 0;
  let stressedValuedPortfolioInr = 0;

  for (const holding of input.exposure.holdingAllocations) {
    if (holding.currentPriceInr === null || holding.currentEstimatedValueInr === null) {
      unpricedHoldingsExcluded.push({
        holdingId: holding.holdingId,
        instrumentId: holding.instrumentId,
        investedAmountInr: holding.investedAmountInr,
        reason: 'Excluded from priced scenario valuation because verified current market price is unavailable.',
      });
      continue;
    }

    const assumedShockPct = resolveHoldingShockPct(
      holding,
      input.shocks,
      largestInstrumentId,
      input.scenarioType,
    );
    const stressedPriceInr = round2(
      Math.max(0.01, holding.currentPriceInr * (1 + assumedShockPct / 100)),
    );
    const baseValueInr = holding.currentEstimatedValueInr;
    const stressedValueInr = round2(holding.quantity * stressedPriceInr);
    const impactInr = round2(stressedValueInr - baseValueInr);
    const impactPctOfHolding =
      baseValueInr > 0 ? round2((impactInr / baseValueInr) * 100) : 0;

    baseValuedPortfolioInr += baseValueInr;
    stressedValuedPortfolioInr += stressedValueInr;

    rawImpacts.push({
      holdingId: holding.holdingId,
      instrumentId: holding.instrumentId,
      exchange: holding.exchange,
      symbol: holding.symbol,
      sector: holding.sector,
      quantity: holding.quantity,
      basePriceInr: holding.currentPriceInr,
      assumedShockPct,
      stressedPriceInr,
      baseValueInr,
      stressedValueInr,
      impactInr,
      impactPctOfHolding,
    });
  }

  baseValuedPortfolioInr = round2(baseValuedPortfolioInr);
  stressedValuedPortfolioInr = round2(stressedValuedPortfolioInr);
  const totalImpactInr = round2(stressedValuedPortfolioInr - baseValuedPortfolioInr);
  const totalImpactPct =
    baseValuedPortfolioInr > 0 ? round2((totalImpactInr / baseValuedPortfolioInr) * 100) : null;

  const holdingImpacts: ScenarioHoldingImpact[] = rawImpacts
    .map((item) => ({
      ...item,
      contributionToPortfolioImpactPct:
        Math.abs(totalImpactInr) > 0.001
          ? round2((item.impactInr / totalImpactInr) * 100)
          : null,
    }))
    .sort((a, b) => Math.abs(b.impactInr) - Math.abs(a.impactInr));

  const largestImpacted =
    holdingImpacts.length > 0 && holdingImpacts[0].impactInr !== 0
      ? {
          instrumentId: holdingImpacts[0].instrumentId,
          impactInr: holdingImpacts[0].impactInr,
          assumedShockPct: holdingImpacts[0].assumedShockPct,
        }
      : null;

  let volatilityExpansionPreview: ScenarioStressReport['volatilityExpansionPreview'] = null;
  if (input.scenarioType === 'VOLATILITY_EXPANSION') {
    const mult =
      typeof input.volatilityMultiplier === 'number' && Number.isFinite(input.volatilityMultiplier)
        ? round2(Math.max(1.1, Math.min(3.0, input.volatilityMultiplier)))
        : 1.5;
    const baseVol = input.baseAnnualizedVolatilityPct ?? null;
    volatilityExpansionPreview = {
      baseAnnualizedVolatilityPct: baseVol,
      multiplier: mult,
      hypotheticalExpandedVolatilityPct: baseVol !== null ? round2(baseVol * mult) : null,
      note:
        baseVol !== null
          ? `Hypothetical ${mult.toFixed(2)}x expansion scales historical annualized volatility from ${baseVol.toFixed(2)}% to ${round2(baseVol * mult).toFixed(2)}%. This is purely illustrative.`
          : 'Historical annualized volatility is unavailable; only explicit price shocks are evaluated.',
    };
  }

  const assumptions: string[] = [
    `${HYPOTHETICAL_SCENARIO_LABEL}`,
    'Shocks are applied instantaneously to verified current holding prices holding logged quantities constant.',
    'When multiple shocks target the same holding, shocks compound multiplicatively: (1 + s1) * (1 + s2) - 1.',
    'Tax impacts, brokerage slippage, margin calls, currency effects, and cross-asset beta spillovers are not modeled.',
  ];

  const limitations: string[] = [
    'Scenario stress outputs reflect deterministic arithmetic on user-specified hypothetical inputs and carry zero predictive probability.',
  ];
  if (unpricedHoldingsExcluded.length > 0) {
    limitations.push(
      `${unpricedHoldingsExcluded.length} unpriced holding(s) were excluded from valued stress calculations rather than assuming a synthetic price.`,
    );
  }
  if (input.exposure.staleHoldingCount > 0) {
    limitations.push(
      `${input.exposure.staleHoldingCount} holding(s) used stale baseline market quotes.`,
    );
  }

  const evidenceReferences: EvidenceReferenceItem[] = [
    {
      evidenceId: `EV-SCENARIO-${input.exposure.portfolioId.slice(0, 8)}`,
      sourceProvider: 'tradesmart-deterministic-scenario-engine',
      instrumentId: `PORTFOLIO:${input.exposure.portfolioId}`,
      exchange: 'ALL',
      dataType: 'DETERMINISTIC_RISK_METRICS',
      observationTimestamp: nowIso,
      feedMode: input.dataFeedMode,
      isLive: input.dataFeedMode === 'LIVE',
      isDelayed: input.dataFeedMode === 'DELAYED',
      candleDateRange: null,
      freshness: input.freshness,
      summary: `${HYPOTHETICAL_SCENARIO_LABEL} Scenario "${scenarioName}": Base INR ${baseValuedPortfolioInr.toFixed(2)} -> Stressed INR ${stressedValuedPortfolioInr.toFixed(2)} (Impact INR ${totalImpactInr.toFixed(2)}, ${totalImpactPct !== null ? `${totalImpactPct.toFixed(2)}%` : 'N/A'}).`,
      verifiedNumbers: [
        baseValuedPortfolioInr,
        stressedValuedPortfolioInr,
        totalImpactInr,
        ...(totalImpactPct !== null ? [totalImpactPct] : []),
      ],
    },
  ];

  return {
    reportType: 'SCENARIO_STRESS',
    hypotheticalBanner: HYPOTHETICAL_SCENARIO_LABEL,
    portfolioId: input.exposure.portfolioId,
    portfolioName: input.exposure.portfolioName,
    scenarioType: input.scenarioType,
    scenarioName,
    appliedShocks: input.shocks.map((s) => ({ ...s })),
    volatilityExpansionPreview,
    summary: {
      valuedHoldingCount: holdingImpacts.length,
      unpricedExcludedCount: unpricedHoldingsExcluded.length,
      baseValuedPortfolioInr,
      stressedValuedPortfolioInr,
      totalImpactInr,
      totalImpactPct,
      largestImpactedHolding: largestImpacted,
    },
    holdingImpacts,
    unpricedHoldingsExcluded,
    assumptions,
    limitations,
    evidenceReferences,
    calculationMetadata: {
      calculatedAt: nowIso,
      lookbackPeriod: input.lookbackPeriod,
      effectiveLookbackDays: input.effectiveLookbackDays,
      annualizationFactor: 252,
      dataFeedMode: input.dataFeedMode,
      providerId: input.providerId,
      freshness: input.freshness,
      staleDataWarning: input.exposure.staleHoldingCount > 0,
      stalenessDetails:
        input.exposure.staleHoldingCount > 0
          ? `${input.exposure.staleHoldingCount} holding(s) used stale baseline quotes.`
          : null,
      depth: input.depth,
      tier: input.tier,
      cached: false,
    },
    aiExplanation: {
      status: 'NOT_REQUESTED',
      summary: null,
      keyRiskDrivers: [],
      educationalContext: [],
      limitations: [],
      evidenceIdsUsed: [],
      providerId: 'none',
      modelId: 'none',
      generatedAt: null,
      disclaimer: MANDATORY_RISK_DISCLAIMER,
      message: null,
    },
    disclaimer: MANDATORY_RISK_DISCLAIMER,
  };
}
