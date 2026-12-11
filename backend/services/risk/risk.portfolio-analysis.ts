/**
 * @fileoverview Deterministic historical portfolio risk & multi-asset correlation analyzer (Phase 9).
 * Reconstructs historical portfolio returns strictly on aligned verified trading dates under an
 * explicitly disclosed constant-quantity buy-and-hold assumption. Never fabricates missing history.
 */

import type { TrackedHoldingEntity } from '../../models/entities';
import type { NormalizedOhlcvBar } from '../../providers/market_data/types';
import type { Exchange } from '../../schemas/market.schema';
import {
  buildCorrelationAnalytics,
  computeDownsideVolatilityAnnualizedPct,
  computeDrawdownAnalysis,
  computeHistoricalVolatility,
  computeRollingVolatilitySeries,
  computeSimpleDailyReturns,
  round2,
} from './risk.calculations';
import { classifyHistoricalVolatility } from './risk.metrics';
import { buildAlignedReturnMatrix, normalizeOhlcvBars } from './risk.normalization';
import type {
  CorrelationMatrixResult,
  PortfolioExposureAnalysis,
  PortfolioHistoricalRiskMetrics,
  VolatilityThresholdConfig,
} from './risk.types';

export interface PortfolioHistoricalRiskInput {
  holdings: TrackedHoldingEntity[];
  exposure: PortfolioExposureAnalysis;
  candlesByInstrument: Record<string, NormalizedOhlcvBar[]>;
  thresholds: VolatilityThresholdConfig;
  detailed: boolean;
}

const PORTFOLIO_ASSUMPTIONS = [
  'Constant-Quantity Buy-and-Hold Reconstruction: Historical portfolio values are modeled by applying current logged share quantities across aligned historical closing prices.',
  'Intra-period rebalancing, partial buys/sells, cash balances, dividends, stock splits not adjusted in provider OHLCV, brokerage fees, and taxes are NOT modeled.',
  'Only trading dates present across all covered holdings (strict inner join) are evaluated; missing trading dates are never forward-filled or fabricated.',
];

export function buildPortfolioHistoricalRisk(
  input: PortfolioHistoricalRiskInput,
): PortfolioHistoricalRiskMetrics {
  const totalHoldingCount = input.holdings.length;
  if (totalHoldingCount === 0) {
    return {
      status: 'INSUFFICIENT_DATA',
      alignedTradingDays: 0,
      coveredHoldingCount: 0,
      totalHoldingCount: 0,
      coveredWeightPct: 0,
      startDate: null,
      endDate: null,
      dailyVolatilityPct: null,
      annualizedVolatilityPct: null,
      downsideVolatilityAnnualizedPct: null,
      maxDrawdownPct: null,
      maxDrawdownPeakDate: null,
      maxDrawdownTroughDate: null,
      currentDrawdownFromPeakPct: null,
      rollingVolatility20dLatestPct: null,
      rollingVolatilitySeries: [],
      drawdownSeries: [],
      worstDailyPeriods: [],
      classification: classifyHistoricalVolatility(null, 0, 0, input.thresholds),
      assumptions: PORTFOLIO_ASSUMPTIONS,
      limitations: ['Portfolio contains no tracked holdings to evaluate historical risk.'],
    };
  }

  // Merge quantities per unique instrument (NSE:SYMBOL)
  const quantityByInstrument = new Map<string, number>();
  const weightByInstrument = new Map<string, number>();
  for (const item of input.exposure.holdingAllocations) {
    quantityByInstrument.set(
      item.instrumentId,
      (quantityByInstrument.get(item.instrumentId) ?? 0) + item.quantity,
    );
    weightByInstrument.set(
      item.instrumentId,
      (weightByInstrument.get(item.instrumentId) ?? 0) + item.allocationPct,
    );
  }

  const coveredSeries: Array<{
    instrumentId: string;
    quantity: number;
    weightPct: number;
    bars: ReturnType<typeof normalizeOhlcvBars>['bars'];
  }> = [];
  const uncoveredInstruments: string[] = [];

  for (const [instrumentId, qty] of quantityByInstrument.entries()) {
    const raw = input.candlesByInstrument[instrumentId] ?? [];
    const norm = normalizeOhlcvBars(raw);
    if (norm.bars.length >= 6) {
      coveredSeries.push({
        instrumentId,
        quantity: qty,
        weightPct: weightByInstrument.get(instrumentId) ?? 0,
        bars: norm.bars,
      });
    } else {
      uncoveredInstruments.push(instrumentId);
    }
  }

  const coveredWeightPct = round2(
    coveredSeries.reduce((acc, s) => acc + s.weightPct, 0),
  );
  const coveredHoldingCount = input.holdings.filter((h) =>
    coveredSeries.some((s) => s.instrumentId === `${h.exchange}:${h.symbol.toUpperCase()}`),
  ).length;

  if (coveredSeries.length === 0) {
    return {
      status: 'INSUFFICIENT_DATA',
      alignedTradingDays: 0,
      coveredHoldingCount: 0,
      totalHoldingCount,
      coveredWeightPct: 0,
      startDate: null,
      endDate: null,
      dailyVolatilityPct: null,
      annualizedVolatilityPct: null,
      downsideVolatilityAnnualizedPct: null,
      maxDrawdownPct: null,
      maxDrawdownPeakDate: null,
      maxDrawdownTroughDate: null,
      currentDrawdownFromPeakPct: null,
      rollingVolatility20dLatestPct: null,
      rollingVolatilitySeries: [],
      drawdownSeries: [],
      worstDailyPeriods: [],
      classification: classifyHistoricalVolatility(null, 0, 0, input.thresholds),
      assumptions: PORTFOLIO_ASSUMPTIONS,
      limitations: [
        'None of the tracked holdings have sufficient verified historical daily candles (>= 6 bars) to compute portfolio volatility or drawdown.',
      ],
    };
  }

  const aligned = buildAlignedReturnMatrix(
    coveredSeries.map((s) => ({ instrumentId: s.instrumentId, bars: s.bars })),
  );

  const alignedTradingDays = aligned.alignedDatesWithAnchor.length;
  if (alignedTradingDays < 6) {
    return {
      status: 'INSUFFICIENT_DATA',
      alignedTradingDays,
      coveredHoldingCount,
      totalHoldingCount,
      coveredWeightPct,
      startDate: aligned.alignedDatesWithAnchor[0] ?? null,
      endDate: aligned.alignedDatesWithAnchor[alignedTradingDays - 1] ?? null,
      dailyVolatilityPct: null,
      annualizedVolatilityPct: null,
      downsideVolatilityAnnualizedPct: null,
      maxDrawdownPct: null,
      maxDrawdownPeakDate: null,
      maxDrawdownTroughDate: null,
      currentDrawdownFromPeakPct: null,
      rollingVolatility20dLatestPct: null,
      rollingVolatilitySeries: [],
      drawdownSeries: [],
      worstDailyPeriods: [],
      classification: classifyHistoricalVolatility(null, alignedTradingDays, Math.max(0, alignedTradingDays - 1), input.thresholds),
      assumptions: PORTFOLIO_ASSUMPTIONS,
      limitations: [
        `Only ${alignedTradingDays} common aligned trading day(s) exist across covered holdings (minimum 6 common dates / 5 return intervals required). Missing dates are never fabricated.`,
      ],
    };
  }

  // Reconstruct daily portfolio value series: V_t = sum_i (quantity_i * close_{i,t})
  const portfolioValues: number[] = [];
  for (let t = 0; t < alignedTradingDays; t++) {
    let totalVal = 0;
    for (let i = 0; i < coveredSeries.length; i++) {
      totalVal += coveredSeries[i].quantity * aligned.closesByInstrument[i][t];
    }
    portfolioValues.push(totalVal);
  }

  const dates = aligned.alignedDatesWithAnchor;
  const portfolioReturns = computeSimpleDailyReturns(portfolioValues);
  const vol = computeHistoricalVolatility(portfolioValues);
  const downsideVol = computeDownsideVolatilityAnnualizedPct(portfolioReturns);
  const drawdown = computeDrawdownAnalysis(dates, portfolioValues);
  const rollingSeries = computeRollingVolatilitySeries(dates, portfolioValues, 20);
  const rollingLatest =
    rollingSeries.length > 0 ? rollingSeries[rollingSeries.length - 1].annualizedVolatilityPct : null;

  const worstDailyPeriods = portfolioReturns
    .map((r, idx) => ({
      date: dates[idx + 1],
      portfolioReturnPct: round2(r * 100),
    }))
    .filter((entry) => entry.portfolioReturnPct < 0)
    .sort((a, b) => a.portfolioReturnPct - b.portfolioReturnPct)
    .slice(0, 5);

  const classification = classifyHistoricalVolatility(
    vol.annualizedVolatilityPct,
    alignedTradingDays,
    portfolioReturns.length,
    input.thresholds,
  );

  const limitations: string[] = [];
  if (uncoveredInstruments.length > 0) {
    limitations.push(
      `${uncoveredInstruments.length} instrument(s) (${uncoveredInstruments.join(', ')}) lacked sufficient OHLCV history and were excluded from the historical portfolio series (${coveredWeightPct.toFixed(1)}% weight covered).`,
    );
  }
  if (alignedTradingDays < 21) {
    limitations.push(
      `Rolling 20-day volatility requires at least 21 aligned trading dates (${alignedTradingDays} currently aligned).`,
    );
  }
  if (!input.detailed) {
    limitations.push(
      'Free tier displays core portfolio volatility and max drawdown. Paid tier unlocks downside volatility, rolling volatility curves, and full historical drawdown diagnostics.',
    );
  }

  return {
    status: 'AVAILABLE',
    alignedTradingDays,
    coveredHoldingCount,
    totalHoldingCount,
    coveredWeightPct,
    startDate: dates[0] ?? null,
    endDate: dates[dates.length - 1] ?? null,
    dailyVolatilityPct: vol.dailyVolatilityPct,
    annualizedVolatilityPct: vol.annualizedVolatilityPct,
    downsideVolatilityAnnualizedPct: input.detailed ? downsideVol : null,
    maxDrawdownPct: drawdown.maxDrawdownPct,
    maxDrawdownPeakDate: drawdown.maxDrawdownPeakDate,
    maxDrawdownTroughDate: drawdown.maxDrawdownTroughDate,
    currentDrawdownFromPeakPct: drawdown.currentDrawdownFromPeakPct,
    rollingVolatility20dLatestPct: input.detailed ? rollingLatest : null,
    rollingVolatilitySeries: input.detailed ? rollingSeries : [],
    drawdownSeries: input.detailed ? drawdown.series : drawdown.series.slice(-30),
    worstDailyPeriods: input.detailed ? worstDailyPeriods : worstDailyPeriods.slice(0, 3),
    classification,
    assumptions: PORTFOLIO_ASSUMPTIONS,
    limitations,
  };
}

export function buildCorrelationMatrixFromCandles(input: {
  instruments: Array<{ exchange: Exchange; symbol: string }>;
  candlesByInstrument: Record<string, NormalizedOhlcvBar[]>;
  minRequiredSamples: number;
}): CorrelationMatrixResult {
  const uniqueMap = new Map<string, { exchange: Exchange; symbol: string }>();
  for (const inst of input.instruments) {
    const symbol = inst.symbol.toUpperCase();
    const id = `${inst.exchange}:${symbol}`;
    if (!uniqueMap.has(id)) {
      uniqueMap.set(id, { exchange: inst.exchange, symbol });
    }
  }
  const uniqueList = [...uniqueMap.entries()].map(([instrumentId, meta]) => ({
    instrumentId,
    exchange: meta.exchange,
    symbol: meta.symbol,
  }));

  if (uniqueList.length < 2) {
    return {
      status: 'INSUFFICIENT_DATA',
      minRequiredSamples: input.minRequiredSamples,
      alignedTradingDays: 0,
      startDate: null,
      endDate: null,
      instruments: uniqueList.map((u) => ({
        ...u,
        sampleCount: normalizeOhlcvBars(input.candlesByInstrument[u.instrumentId] ?? []).bars.length,
      })),
      matrix: [],
      highCorrelationPairs: [],
      negativeCorrelationPairs: [],
      correlatedClusters: [],
      averagePairwiseCorrelation: null,
      limitations: ['At least 2 distinct instruments are required to compute a correlation matrix.'],
    };
  }

  const normalizedEntries = uniqueList.map((u) => ({
    ...u,
    bars: normalizeOhlcvBars(input.candlesByInstrument[u.instrumentId] ?? []).bars,
  }));

  const aligned = buildAlignedReturnMatrix(
    normalizedEntries.map((e) => ({ instrumentId: e.instrumentId, bars: e.bars })),
  );

  const alignedReturnCount = aligned.dates.length;
  const instrumentSummaries = normalizedEntries.map((e) => ({
    instrumentId: e.instrumentId,
    exchange: e.exchange,
    symbol: e.symbol,
    sampleCount: e.bars.length,
  }));

  if (alignedReturnCount < input.minRequiredSamples) {
    return {
      status: 'INSUFFICIENT_DATA',
      minRequiredSamples: input.minRequiredSamples,
      alignedTradingDays: aligned.alignedDatesWithAnchor.length,
      startDate: aligned.alignedDatesWithAnchor[0] ?? null,
      endDate: aligned.alignedDatesWithAnchor[aligned.alignedDatesWithAnchor.length - 1] ?? null,
      instruments: instrumentSummaries,
      matrix: Array.from({ length: uniqueList.length }, () =>
        Array<number | null>(uniqueList.length).fill(null),
      ),
      highCorrelationPairs: [],
      negativeCorrelationPairs: [],
      correlatedClusters: [],
      averagePairwiseCorrelation: null,
      limitations: [
        `Only ${alignedReturnCount} aligned daily return observation(s) were available across all selected instruments (minimum ${input.minRequiredSamples} required for Pearson correlation). Missing dates are never fabricated.`,
      ],
    };
  }

  const analytics = buildCorrelationAnalytics(
    aligned.instrumentIds,
    aligned.returnsByInstrument,
    input.minRequiredSamples,
  );

  return {
    status: 'AVAILABLE',
    minRequiredSamples: input.minRequiredSamples,
    alignedTradingDays: aligned.alignedDatesWithAnchor.length,
    startDate: aligned.alignedDatesWithAnchor[0] ?? null,
    endDate: aligned.alignedDatesWithAnchor[aligned.alignedDatesWithAnchor.length - 1] ?? null,
    instruments: instrumentSummaries,
    matrix: analytics.matrix,
    highCorrelationPairs: analytics.highCorrelationPairs,
    negativeCorrelationPairs: analytics.negativeCorrelationPairs,
    correlatedClusters: analytics.correlatedClusters,
    averagePairwiseCorrelation: analytics.averagePairwiseCorrelation,
    limitations: [
      `Pearson correlations are computed on ${alignedReturnCount} strict common trading return intervals (${aligned.alignedDatesWithAnchor[0]} to ${aligned.alignedDatesWithAnchor[aligned.alignedDatesWithAnchor.length - 1]}).`,
      'Historical correlation can shift sharply during market stress or regime changes; diversification based on historical correlation does not prevent losses.',
    ],
  };
}
