/**
 * @fileoverview Transparent, configurable historical volatility classification.
 * Never outputs opaque black-box risk scores; always exposes exact thresholds, formula, and limitations.
 */

import type {
  TransparentRiskClassification,
  VolatilityClassificationCode,
  VolatilityThresholdConfig,
} from './risk.types';

export const DEFAULT_VOLATILITY_THRESHOLDS: VolatilityThresholdConfig = {
  lowMaxPct: 15,
  moderateMaxPct: 30,
  highMaxPct: 50,
};

const METHODOLOGY_DESCRIPTION =
  'Classification is derived strictly from annualized historical close-to-close return volatility: sample standard deviation of simple daily returns multiplied by sqrt(252) trading days. Thresholds are configurable server-side and describe past price dispersion only.';

const BASE_LIMITATIONS = [
  'Historical volatility measures past price fluctuations and does NOT forecast future volatility or returns.',
  'Sudden corporate actions, earnings announcements, macro shocks, or liquidity dry-ups can cause realized volatility to exceed historical ranges.',
  'Close-to-close daily volatility does not capture intraday price swings or bid/ask spread costs.',
];

export function classifyHistoricalVolatility(
  annualizedVolatilityPct: number | null,
  observationPeriodDays: number,
  sampleReturnCount: number,
  thresholds: VolatilityThresholdConfig = DEFAULT_VOLATILITY_THRESHOLDS,
): TransparentRiskClassification {
  if (
    annualizedVolatilityPct === null ||
    !Number.isFinite(annualizedVolatilityPct) ||
    sampleReturnCount < 5
  ) {
    return {
      code: 'INSUFFICIENT_DATA',
      label: 'Insufficient Historical Data',
      description:
        'Fewer than 5 verified daily return observations are available in the selected window to classify historical volatility reliably.',
      basisMetric: 'ANNUALIZED_HISTORICAL_VOLATILITY_PCT',
      observedValuePct: null,
      observationPeriodDays,
      sampleReturnCount,
      thresholds: { ...thresholds },
      methodology: METHODOLOGY_DESCRIPTION,
      limitations: [
        'A minimum of 5 verified daily return intervals is required before assigning a historical volatility tier.',
        ...BASE_LIMITATIONS,
      ],
    };
  }

  let code: VolatilityClassificationCode;
  let label: string;
  let description: string;

  if (annualizedVolatilityPct < thresholds.lowMaxPct) {
    code = 'LOW_HISTORICAL_VOLATILITY';
    label = 'Low Historical Volatility';
    description = `Observed annualized volatility of ${annualizedVolatilityPct.toFixed(2)}% falls below the ${thresholds.lowMaxPct}% threshold across ${sampleReturnCount} daily return observations.`;
  } else if (annualizedVolatilityPct < thresholds.moderateMaxPct) {
    code = 'MODERATE_HISTORICAL_VOLATILITY';
    label = 'Moderate Historical Volatility';
    description = `Observed annualized volatility of ${annualizedVolatilityPct.toFixed(2)}% sits between ${thresholds.lowMaxPct}% and ${thresholds.moderateMaxPct}% across ${sampleReturnCount} daily return observations.`;
  } else if (annualizedVolatilityPct < thresholds.highMaxPct) {
    code = 'HIGH_HISTORICAL_VOLATILITY';
    label = 'High Historical Volatility';
    description = `Observed annualized volatility of ${annualizedVolatilityPct.toFixed(2)}% sits between ${thresholds.moderateMaxPct}% and ${thresholds.highMaxPct}% across ${sampleReturnCount} daily return observations.`;
  } else {
    code = 'VERY_HIGH_HISTORICAL_VOLATILITY';
    label = 'Very High Historical Volatility';
    description = `Observed annualized volatility of ${annualizedVolatilityPct.toFixed(2)}% meets or exceeds the ${thresholds.highMaxPct}% threshold across ${sampleReturnCount} daily return observations.`;
  }

  const limitations = [...BASE_LIMITATIONS];
  if (sampleReturnCount < 20) {
    limitations.unshift(
      `Small sample warning: Only ${sampleReturnCount} daily return observations were available (< 20 trading days), reducing statistical stability.`,
    );
  }

  return {
    code,
    label,
    description,
    basisMetric: 'ANNUALIZED_HISTORICAL_VOLATILITY_PCT',
    observedValuePct: annualizedVolatilityPct,
    observationPeriodDays,
    sampleReturnCount,
    thresholds: { ...thresholds },
    methodology: METHODOLOGY_DESCRIPTION,
    limitations,
  };
}
