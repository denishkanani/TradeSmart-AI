/**
 * @fileoverview Pure, deterministic quantitative risk calculations for Phase 9.
 * Reuses Phase 7's computeAnnualizedVolatilityPct and computeMaxDrawdownPct where applicable.
 * Never fabricates missing values or converts unavailable metrics to 0.
 */

import {
  computeAnnualizedVolatilityPct,
  computeMaxDrawdownPct,
} from '../screener/technicalMetrics';
import type { CleanDailyBar } from './risk.normalization';
import type {
  ConcentrationRiskTier,
  CorrelationCluster,
  CorrelationPairInsight,
  DrawdownSeriesPoint,
  HistoricalPriceGapStats,
  ReturnDistributionStats,
  RollingVolatilityPoint,
} from './risk.types';

export const TRADING_DAYS_PER_YEAR = 252;

export function round2(value: number): number {
  return Number(value.toFixed(2));
}

export function round4(value: number): number {
  return Number(value.toFixed(4));
}

/**
 * Computes simple daily returns from ordered positive close prices: (C_t - C_{t-1}) / C_{t-1}.
 */
export function computeSimpleDailyReturns(closes: number[]): number[] {
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const prev = closes[i - 1];
    const curr = closes[i];
    if (Number.isFinite(prev) && prev > 0 && Number.isFinite(curr) && curr > 0) {
      returns.push((curr - prev) / prev);
    }
  }
  return returns;
}

/**
 * Sample standard deviation (Bessel's correction n - 1).
 */
export function computeSampleStdDev(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  let varianceSum = 0;
  for (const v of values) {
    const diff = v - mean;
    varianceSum += diff * diff;
  }
  return Math.sqrt(varianceSum / (values.length - 1));
}

/**
 * Computes daily volatility (%) and annualized volatility (%) using sqrt(252).
 * Reuses Phase 7 computeAnnualizedVolatilityPct for consistency.
 */
export function computeHistoricalVolatility(closes: number[]): {
  dailyVolatilityPct: number | null;
  annualizedVolatilityPct: number | null;
} {
  if (closes.length < 5) {
    return { dailyVolatilityPct: null, annualizedVolatilityPct: null };
  }
  const logReturns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      logReturns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  const dailyStd = computeSampleStdDev(logReturns);
  const annualized = computeAnnualizedVolatilityPct(closes);
  return {
    dailyVolatilityPct: dailyStd !== null ? round4(dailyStd * 100) : null,
    annualizedVolatilityPct: annualized,
  };
}

/**
 * Downside deviation (semi-deviation below 0% threshold) annualized via sqrt(252).
 * Uses target = 0 across all N return observations: sqrt( sum(min(0, r_i)^2) / N ) * sqrt(252).
 */
export function computeDownsideVolatilityAnnualizedPct(returns: number[]): number | null {
  if (returns.length < 5) return null;
  let sumSqDownside = 0;
  for (const r of returns) {
    if (r < 0) {
      sumSqDownside += r * r;
    }
  }
  const dailyDownside = Math.sqrt(sumSqDownside / returns.length);
  return round2(dailyDownside * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100);
}

/**
 * Computes rolling annualized volatility series over a fixed window of trading returns (default 20).
 */
export function computeRollingVolatilitySeries(
  dates: string[],
  closes: number[],
  windowDays = 20,
): RollingVolatilityPoint[] {
  if (closes.length < windowDays + 1 || dates.length !== closes.length) {
    return [];
  }
  const returns = computeSimpleDailyReturns(closes);
  const returnDates = dates.slice(1);
  if (returns.length < windowDays) return [];

  const points: RollingVolatilityPoint[] = [];
  for (let i = windowDays - 1; i < returns.length; i++) {
    const slice = returns.slice(i - windowDays + 1, i + 1);
    const std = computeSampleStdDev(slice);
    if (std !== null) {
      points.push({
        date: returnDates[i],
        windowDays,
        annualizedVolatilityPct: round2(std * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100),
      });
    }
  }
  return points;
}

/**
 * Computes full drawdown curve, maximum drawdown (%), peak/trough dates, and current drawdown from peak (%).
 * All drawdown percentages are returned as negative or zero numbers (e.g. -18.45 for an 18.45% decline).
 */
export function computeDrawdownAnalysis(
  dates: string[],
  values: number[],
): {
  maxDrawdownPct: number | null;
  maxDrawdownPeakDate: string | null;
  maxDrawdownTroughDate: string | null;
  currentDrawdownFromPeakPct: number | null;
  series: DrawdownSeriesPoint[];
} {
  if (values.length < 2 || dates.length !== values.length) {
    return {
      maxDrawdownPct: null,
      maxDrawdownPeakDate: null,
      maxDrawdownTroughDate: null,
      currentDrawdownFromPeakPct: null,
      series: [],
    };
  }

  let runningPeak = values[0];
  let runningPeakDate = dates[0];
  let worstDrawdown = 0; // negative or 0
  let worstPeakDate: string | null = null;
  let worstTroughDate: string | null = null;

  const series: DrawdownSeriesPoint[] = [];

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v) || v <= 0) continue;
    if (v > runningPeak) {
      runningPeak = v;
      runningPeakDate = dates[i];
    }
    const ddPct = runningPeak > 0 ? ((v - runningPeak) / runningPeak) * 100 : 0;
    series.push({
      date: dates[i],
      closeValue: round2(v),
      runningPeak: round2(runningPeak),
      drawdownPct: round2(ddPct),
    });

    if (ddPct < worstDrawdown) {
      worstDrawdown = ddPct;
      worstPeakDate = runningPeakDate;
      worstTroughDate = dates[i];
    }
  }

  // Reconcile magnitude with Phase 7 helper (which returns positive magnitude)
  const phase7Magnitude = computeMaxDrawdownPct(values);
  const maxDrawdownPct =
    phase7Magnitude !== null ? round2(-Math.abs(phase7Magnitude)) : round2(worstDrawdown);
  const currentDrawdownFromPeakPct =
    series.length > 0 ? series[series.length - 1].drawdownPct : null;

  return {
    maxDrawdownPct,
    maxDrawdownPeakDate: worstPeakDate,
    maxDrawdownTroughDate: worstTroughDate,
    currentDrawdownFromPeakPct,
    series,
  };
}

/**
 * Computes empirical daily return distribution statistics.
 */
export function computeReturnDistribution(returns: number[]): ReturnDistributionStats | null {
  if (returns.length < 5) return null;
  const pctReturns = returns.map((r) => r * 100);
  const sorted = [...pctReturns].sort((a, b) => a - b);
  const n = sorted.length;

  const mean = pctReturns.reduce((acc, v) => acc + v, 0) / n;
  const median = n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[Math.floor(n / 2)];
  const p5Idx = Math.max(0, Math.floor(0.05 * (n - 1)));
  const percentile5 = sorted[p5Idx];

  const std = computeSampleStdDev(pctReturns);
  let skewness: number | null = null;
  if (std !== null && std > 1e-9 && n >= 3) {
    let m3 = 0;
    for (const v of pctReturns) {
      m3 += Math.pow((v - mean) / std, 3);
    }
    skewness = round4((n / ((n - 1) * (n - 2))) * m3);
  }

  let positiveDays = 0;
  let negativeDays = 0;
  let flatDays = 0;
  for (const r of returns) {
    if (r > 1e-9) positiveDays += 1;
    else if (r < -1e-9) negativeDays += 1;
    else flatDays += 1;
  }

  return {
    sampleSize: n,
    meanDailyReturnPct: round4(mean),
    medianDailyReturnPct: round4(median),
    minDailyReturnPct: round2(sorted[0]),
    maxDailyReturnPct: round2(sorted[n - 1]),
    skewness,
    percentile5DailyReturnPct: round2(percentile5),
    positiveDays,
    negativeDays,
    flatDays,
  };
}

/**
 * Computes overnight price gap statistics strictly from verified open_t vs close_{t-1}.
 */
export function computeHistoricalPriceGaps(bars: CleanDailyBar[]): HistoricalPriceGapStats | null {
  if (bars.length < 2) return null;
  let evaluated = 0;
  let maxAbsGapPct = 0;
  let maxAbsGapDate: string | null = null;
  let gapsOver2 = 0;
  let gapsOver5 = 0;
  let sumAbsGap = 0;

  for (let i = 1; i < bars.length; i++) {
    const prevClose = bars[i - 1].close;
    const currOpen = bars[i].open;
    if (prevClose <= 0 || currOpen <= 0) continue;
    const gapPct = Math.abs((currOpen - prevClose) / prevClose) * 100;
    evaluated += 1;
    sumAbsGap += gapPct;
    if (gapPct >= 2) gapsOver2 += 1;
    if (gapPct >= 5) gapsOver5 += 1;
    if (gapPct >= maxAbsGapPct) {
      maxAbsGapPct = gapPct;
      maxAbsGapDate = bars[i].date;
    }
  }

  if (evaluated === 0) return null;

  return {
    evaluatedTransitions: evaluated,
    maxAbsOvernightGapPct: round2(maxAbsGapPct),
    maxAbsGapDate,
    gapsOver2PctCount: gapsOver2,
    gapsOver5PctCount: gapsOver5,
    averageAbsGapPct: round2(sumAbsGap / evaluated),
  };
}

/**
 * Computes Pearson correlation coefficient between two equal-length return series.
 * Returns null if sample size < minSamples or variance of either series is zero.
 */
export function computePearsonCorrelation(
  seriesA: number[],
  seriesB: number[],
  minSamples = 20,
): number | null {
  if (seriesA.length !== seriesB.length || seriesA.length < minSamples) {
    return null;
  }
  const n = seriesA.length;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += seriesA[i];
    sumB += seriesB[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;

  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const dA = seriesA[i] - meanA;
    const dB = seriesB[i] - meanB;
    cov += dA * dB;
    varA += dA * dA;
    varB += dB * dB;
  }

  const denom = Math.sqrt(varA * varB);
  if (!Number.isFinite(denom) || denom <= 1e-12) {
    return null;
  }
  const corr = Math.max(-1, Math.min(1, cov / denom));
  return round4(corr);
}

export function classifyCorrelationStrength(
  corr: number,
): CorrelationPairInsight['strengthLabel'] {
  if (corr >= 0.7) return 'STRONG_POSITIVE';
  if (corr >= 0.35) return 'MODERATE_POSITIVE';
  if (corr <= -0.7) return 'STRONG_NEGATIVE';
  if (corr <= -0.35) return 'MODERATE_NEGATIVE';
  return 'LOW_OR_NEUTRAL';
}

/**
 * Builds a symmetric NxN Pearson correlation matrix, pair insights, and connected high-correlation clusters (|r| >= 0.70).
 */
export function buildCorrelationAnalytics(
  instrumentIds: string[],
  returnsByInstrument: number[][],
  minSamples: number,
): {
  matrix: Array<Array<number | null>>;
  highCorrelationPairs: CorrelationPairInsight[];
  negativeCorrelationPairs: CorrelationPairInsight[];
  correlatedClusters: CorrelationCluster[];
  averagePairwiseCorrelation: number | null;
} {
  const n = instrumentIds.length;
  const matrix: Array<Array<number | null>> = Array.from({ length: n }, () =>
    Array<number | null>(n).fill(null),
  );
  const highCorrelationPairs: CorrelationPairInsight[] = [];
  const negativeCorrelationPairs: CorrelationPairInsight[] = [];
  const offDiagValues: number[] = [];

  const adjacency: number[][] = Array.from({ length: n }, () => []);

  for (let i = 0; i < n; i++) {
    matrix[i][i] = returnsByInstrument[i].length >= minSamples ? 1 : null;
    for (let j = i + 1; j < n; j++) {
      const corr = computePearsonCorrelation(
        returnsByInstrument[i],
        returnsByInstrument[j],
        minSamples,
      );
      matrix[i][j] = corr;
      matrix[j][i] = corr;
      if (corr !== null) {
        offDiagValues.push(corr);
        const insight: CorrelationPairInsight = {
          instrumentA: instrumentIds[i],
          instrumentB: instrumentIds[j],
          correlation: corr,
          alignedObservations: returnsByInstrument[i].length,
          strengthLabel: classifyCorrelationStrength(corr),
        };
        if (corr >= 0.7) {
          highCorrelationPairs.push(insight);
          adjacency[i].push(j);
          adjacency[j].push(i);
        } else if (corr <= -0.35) {
          negativeCorrelationPairs.push(insight);
        }
      }
    }
  }

  highCorrelationPairs.sort((a, b) => b.correlation - a.correlation);
  negativeCorrelationPairs.sort((a, b) => a.correlation - b.correlation);

  // Connected components for positively correlated groups (r >= 0.70)
  const visited = new Array<boolean>(n).fill(false);
  const correlatedClusters: CorrelationCluster[] = [];
  let clusterCounter = 1;

  for (let i = 0; i < n; i++) {
    if (visited[i] || adjacency[i].length === 0) continue;
    const queue = [i];
    visited[i] = true;
    const members: number[] = [];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      members.push(curr);
      for (const next of adjacency[curr]) {
        if (!visited[next]) {
          visited[next] = true;
          queue.push(next);
        }
      }
    }
    if (members.length >= 2) {
      let sum = 0;
      let pairCount = 0;
      for (let a = 0; a < members.length; a++) {
        for (let b = a + 1; b < members.length; b++) {
          const val = matrix[members[a]][members[b]];
          if (val !== null) {
            sum += val;
            pairCount += 1;
          }
        }
      }
      const avg = pairCount > 0 ? round4(sum / pairCount) : 0;
      const names = members.map((idx) => instrumentIds[idx]);
      correlatedClusters.push({
        clusterId: `cluster-${clusterCounter++}`,
        instruments: names,
        averagePairwiseCorrelation: avg,
        description: `${names.length} instruments exhibited strong positive historical co-movement (avg r = ${avg.toFixed(2)}).`,
      });
    }
  }

  const averagePairwiseCorrelation =
    offDiagValues.length > 0
      ? round4(offDiagValues.reduce((acc, v) => acc + v, 0) / offDiagValues.length)
      : null;

  return {
    matrix,
    highCorrelationPairs,
    negativeCorrelationPairs,
    correlatedClusters,
    averagePairwiseCorrelation,
  };
}

/**
 * Computes Herfindahl-Hirschman Index (HHI) on 0..10000 scale from percentage weights (0..100).
 * Effective number of holdings = 10000 / HHI.
 */
export function computeConcentrationHhi(allocationPcts: number[]): {
  hhiScore: number | null;
  effectiveNumberOfHoldings: number | null;
  tier: ConcentrationRiskTier;
  label: string;
  description: string;
} {
  const valid = allocationPcts.filter((w) => Number.isFinite(w) && w > 0);
  if (valid.length === 0) {
    return {
      hhiScore: null,
      effectiveNumberOfHoldings: null,
      tier: 'UNAVAILABLE',
      label: 'Unavailable',
      description: 'No positive holding weights available to evaluate concentration.',
    };
  }
  const sumWeights = valid.reduce((acc, w) => acc + w, 0);
  if (sumWeights <= 0) {
    return {
      hhiScore: null,
      effectiveNumberOfHoldings: null,
      tier: 'UNAVAILABLE',
      label: 'Unavailable',
      description: 'Total holding weight is zero.',
    };
  }
  let hhi = 0;
  for (const w of valid) {
    const normalizedPct = (w / sumWeights) * 100;
    hhi += normalizedPct * normalizedPct;
  }
  const hhiScore = round2(hhi);
  const effectiveNumberOfHoldings = hhi > 0 ? round2(10000 / hhi) : null;

  if (hhiScore < 1500) {
    return {
      hhiScore,
      effectiveNumberOfHoldings,
      tier: 'LOW_CONCENTRATION',
      label: 'Broadly Diversified (Low Concentration)',
      description: `HHI of ${hhiScore.toFixed(0)} (< 1,500) indicates weights are distributed across roughly ${effectiveNumberOfHoldings?.toFixed(1)} effective equal-weight positions.`,
    };
  }
  if (hhiScore < 2500) {
    return {
      hhiScore,
      effectiveNumberOfHoldings,
      tier: 'MODERATE_CONCENTRATION',
      label: 'Moderate Concentration',
      description: `HHI of ${hhiScore.toFixed(0)} (1,500–2,499) indicates noticeable weight in top holdings (~${effectiveNumberOfHoldings?.toFixed(1)} effective positions).`,
    };
  }
  if (hhiScore < 5000) {
    return {
      hhiScore,
      effectiveNumberOfHoldings,
      tier: 'HIGH_CONCENTRATION',
      label: 'High Concentration',
      description: `HHI of ${hhiScore.toFixed(0)} (2,500–4,999) indicates portfolio outcomes are heavily influenced by a small subset of holdings (~${effectiveNumberOfHoldings?.toFixed(1)} effective positions).`,
    };
  }
  return {
    hhiScore,
    effectiveNumberOfHoldings,
    tier: 'VERY_HIGH_CONCENTRATION',
    label: 'Very High Single/Dual-Position Concentration',
    description: `HHI of ${hhiScore.toFixed(0)} (>= 5,000) reflects extreme concentration in one or two holdings (~${effectiveNumberOfHoldings?.toFixed(1)} effective positions).`,
  };
}
