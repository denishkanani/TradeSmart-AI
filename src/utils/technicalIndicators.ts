/**
 * @fileoverview Pure mathematical technical indicator engine for TradeSmart AI Phase 6.
 * Implements SMA, EMA, VWAP, RSI (Wilder), MACD, and Bollinger Bands with strict parameter
 * validation, zero-division protection, insufficient-data handling, and zero DOM coupling.
 *
 * Disclaimer: Technical indicators are purely mathematical summaries of historical OHLCV data
 * and do not constitute investment advice, predictions, or automated buy/sell instructions.
 */

import type { UTCTimestamp } from 'lightweight-charts';
import type { SanitizedCandle } from './chartDataTransform';

export type IndicatorComputationStatus =
  | 'ok'
  | 'insufficient_data'
  | 'unavailable'
  | 'invalid_params';

export interface IndicatorPoint {
  time: UTCTimestamp;
  value: number;
}

export interface SingleSeriesIndicatorResult {
  status: IndicatorComputationStatus;
  points: IndicatorPoint[];
  latest: number | null;
  minimumRequired: number;
  reason?: string;
}

export interface BollingerPoint {
  time: UTCTimestamp;
  upper: number;
  middle: number;
  lower: number;
  bandwidthPct: number | null;
}

export interface BollingerBandsResult {
  status: IndicatorComputationStatus;
  points: BollingerPoint[];
  latest: BollingerPoint | null;
  minimumRequired: number;
  reason?: string;
}

export interface MacdPoint {
  time: UTCTimestamp;
  macd: number;
  signal: number;
  histogram: number;
}

export interface MacdResult {
  status: IndicatorComputationStatus;
  points: MacdPoint[];
  latest: MacdPoint | null;
  minimumRequired: number;
  reason?: string;
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

function isValidPositiveInt(value: number, min = 1, max = 500): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

function getIstDateKey(utcSeconds: UTCTimestamp): string {
  // Asia/Kolkata is fixed UTC+05:30 (no DST)
  const istMs = Number(utcSeconds) * 1000 + 330 * 60_000;
  const d = new Date(istMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Simple Moving Average (SMA) over closing prices.
 */
export function calculateSMA(
  candles: SanitizedCandle[],
  period: number,
): SingleSeriesIndicatorResult {
  if (!isValidPositiveInt(period, 1, 500)) {
    return {
      status: 'invalid_params',
      points: [],
      latest: null,
      minimumRequired: 1,
      reason: 'SMA period must be an integer between 1 and 500.',
    };
  }

  if (candles.length < period) {
    return {
      status: 'insufficient_data',
      points: [],
      latest: null,
      minimumRequired: period,
      reason: `SMA(${period}) requires at least ${period} candles (${candles.length} available).`,
    };
  }

  const points: IndicatorPoint[] = [];
  let rollingSum = 0;

  for (let i = 0; i < candles.length; i++) {
    rollingSum += candles[i].close;
    if (i >= period) {
      rollingSum -= candles[i - period].close;
    }
    if (i >= period - 1) {
      points.push({
        time: candles[i].time,
        value: round4(rollingSum / period),
      });
    }
  }

  return {
    status: 'ok',
    points,
    latest: points.length > 0 ? points[points.length - 1].value : null,
    minimumRequired: period,
  };
}

/**
 * Exponential Moving Average (EMA) seeded with SMA(period) and smoothed using k = 2 / (period + 1).
 */
export function calculateEMA(
  candles: SanitizedCandle[],
  period: number,
): SingleSeriesIndicatorResult {
  if (!isValidPositiveInt(period, 1, 500)) {
    return {
      status: 'invalid_params',
      points: [],
      latest: null,
      minimumRequired: 1,
      reason: 'EMA period must be an integer between 1 and 500.',
    };
  }

  if (candles.length < period) {
    return {
      status: 'insufficient_data',
      points: [],
      latest: null,
      minimumRequired: period,
      reason: `EMA(${period}) requires at least ${period} candles (${candles.length} available).`,
    };
  }

  const k = 2 / (period + 1);
  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += candles[i].close;
  }

  let ema = seedSum / period;
  const points: IndicatorPoint[] = [
    {
      time: candles[period - 1].time,
      value: round4(ema),
    },
  ];

  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    points.push({
      time: candles[i].time,
      value: round4(ema),
    });
  }

  return {
    status: 'ok',
    points,
    latest: points.length > 0 ? points[points.length - 1].value : null,
    minimumRequired: period,
  };
}

/**
 * Volume Weighted Average Price (VWAP).
 * Uses Typical Price = (High + Low + Close) / 3.
 * When resetByIstSession is true (intraday intervals), resets cumulative PV and Volume each IST date.
 * Never divides by zero and never fabricates missing volume.
 */
export function calculateVWAP(
  candles: SanitizedCandle[],
  options: { resetByIstSession?: boolean } = {},
): SingleSeriesIndicatorResult {
  const resetByIstSession = options.resetByIstSession ?? false;

  if (candles.length === 0) {
    return {
      status: 'insufficient_data',
      points: [],
      latest: null,
      minimumRequired: 1,
      reason: 'VWAP requires at least 1 candle with verified positive volume.',
    };
  }

  const points: IndicatorPoint[] = [];
  let cumulativePv = 0;
  let cumulativeVolume = 0;
  let currentDateKey: string | null = null;

  for (const bar of candles) {
    if (resetByIstSession) {
      const dateKey = getIstDateKey(bar.time);
      if (currentDateKey !== dateKey) {
        currentDateKey = dateKey;
        cumulativePv = 0;
        cumulativeVolume = 0;
      }
    }

    if (bar.volume === null || !Number.isFinite(bar.volume) || bar.volume < 0) {
      continue;
    }

    const typicalPrice = (bar.high + bar.low + bar.close) / 3;
    cumulativePv += typicalPrice * bar.volume;
    cumulativeVolume += bar.volume;

    if (cumulativeVolume > 0) {
      points.push({
        time: bar.time,
        value: round4(cumulativePv / cumulativeVolume),
      });
    }
  }

  if (points.length === 0) {
    return {
      status: 'unavailable',
      points: [],
      latest: null,
      minimumRequired: 1,
      reason: 'VWAP unavailable because historical volume data is missing or zero.',
    };
  }

  return {
    status: 'ok',
    points,
    latest: points[points.length - 1].value,
    minimumRequired: 1,
  };
}

/**
 * Wilder's Relative Strength Index (RSI).
 * Safely handles flat sequences (avgGain === 0 && avgLoss === 0 => 50) and pure trends (avgLoss === 0 => 100).
 */
export function calculateRSI(
  candles: SanitizedCandle[],
  period = 14,
): SingleSeriesIndicatorResult {
  if (!isValidPositiveInt(period, 2, 200)) {
    return {
      status: 'invalid_params',
      points: [],
      latest: null,
      minimumRequired: 3,
      reason: 'RSI period must be an integer between 2 and 200.',
    };
  }

  const minimumRequired = period + 1;
  if (candles.length < minimumRequired) {
    return {
      status: 'insufficient_data',
      points: [],
      latest: null,
      minimumRequired,
      reason: `RSI(${period}) requires at least ${minimumRequired} candles (${candles.length} available).`,
    };
  }

  const computeRsiValue = (avgGain: number, avgLoss: number): number => {
    if (avgGain === 0 && avgLoss === 0) return 50;
    if (avgLoss === 0) return 100;
    if (avgGain === 0) return 0;
    const rs = avgGain / avgLoss;
    return round4(100 - 100 / (1 + rs));
  };

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    if (delta > 0) gainSum += delta;
    else if (delta < 0) lossSum += -delta;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const points: IndicatorPoint[] = [
    {
      time: candles[period].time,
      value: computeRsiValue(avgGain, avgLoss),
    },
  ];

  for (let i = period + 1; i < candles.length; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    points.push({
      time: candles[i].time,
      value: computeRsiValue(avgGain, avgLoss),
    });
  }

  return {
    status: 'ok',
    points,
    latest: points.length > 0 ? points[points.length - 1].value : null,
    minimumRequired,
  };
}

/**
 * Moving Average Convergence Divergence (MACD).
 * macd = EMA(fast) - EMA(slow), signal = EMA(macd, signalPeriod), histogram = macd - signal.
 */
export function calculateMACD(
  candles: SanitizedCandle[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MacdResult {
  if (
    !isValidPositiveInt(fastPeriod, 2, 200) ||
    !isValidPositiveInt(slowPeriod, 3, 300) ||
    !isValidPositiveInt(signalPeriod, 1, 200) ||
    fastPeriod >= slowPeriod
  ) {
    return {
      status: 'invalid_params',
      points: [],
      latest: null,
      minimumRequired: 4,
      reason: 'MACD requires valid integer periods with fastPeriod < slowPeriod.',
    };
  }

  const minimumRequired = slowPeriod + signalPeriod - 1;
  if (candles.length < minimumRequired) {
    return {
      status: 'insufficient_data',
      points: [],
      latest: null,
      minimumRequired,
      reason: `MACD(${fastPeriod},${slowPeriod},${signalPeriod}) requires at least ${minimumRequired} candles (${candles.length} available).`,
    };
  }

  // Compute full unrounded EMA arrays for numeric precision before final rounding
  const computeRawEma = (values: number[], period: number): (number | null)[] => {
    const out: (number | null)[] = new Array(values.length).fill(null);
    if (values.length < period) return out;
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    let ema = sum / period;
    out[period - 1] = ema;
    const k = 2 / (period + 1);
    for (let i = period; i < values.length; i++) {
      ema = values[i] * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  };

  const closes = candles.map((c) => c.close);
  const fastEma = computeRawEma(closes, fastPeriod);
  const slowEma = computeRawEma(closes, slowPeriod);

  const macdSeries: Array<{ time: UTCTimestamp; macd: number }> = [];
  for (let i = slowPeriod - 1; i < candles.length; i++) {
    const f = fastEma[i];
    const s = slowEma[i];
    if (f !== null && s !== null) {
      macdSeries.push({ time: candles[i].time, macd: f - s });
    }
  }

  const macdValues = macdSeries.map((m) => m.macd);
  const signalEma = computeRawEma(macdValues, signalPeriod);

  const points: MacdPoint[] = [];
  for (let i = signalPeriod - 1; i < macdSeries.length; i++) {
    const sig = signalEma[i];
    if (sig === null) continue;
    const macd = macdSeries[i].macd;
    const histogram = macd - sig;
    points.push({
      time: macdSeries[i].time,
      macd: round4(macd),
      signal: round4(sig),
      histogram: round4(histogram),
    });
  }

  return {
    status: 'ok',
    points,
    latest: points.length > 0 ? points[points.length - 1] : null,
    minimumRequired,
  };
}

/**
 * Bollinger Bands using SMA(period) middle band and population standard deviation.
 */
export function calculateBollingerBands(
  candles: SanitizedCandle[],
  period = 20,
  stdDevMultiplier = 2,
): BollingerBandsResult {
  if (
    !isValidPositiveInt(period, 2, 500) ||
    !Number.isFinite(stdDevMultiplier) ||
    stdDevMultiplier <= 0 ||
    stdDevMultiplier > 10
  ) {
    return {
      status: 'invalid_params',
      points: [],
      latest: null,
      minimumRequired: 2,
      reason: 'Bollinger Bands require period (2-500) and positive stdDev multiplier (<= 10).',
    };
  }

  if (candles.length < period) {
    return {
      status: 'insufficient_data',
      points: [],
      latest: null,
      minimumRequired: period,
      reason: `Bollinger Bands(${period}, ${stdDevMultiplier}) requires at least ${period} candles (${candles.length} available).`,
    };
  }

  const points: BollingerPoint[] = [];

  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += candles[j].close;
    }
    const middle = sum / period;

    let sqDiffSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = candles[j].close - middle;
      sqDiffSum += diff * diff;
    }
    const stdDev = Math.sqrt(Math.max(0, sqDiffSum / period));
    const upper = middle + stdDevMultiplier * stdDev;
    const lower = middle - stdDevMultiplier * stdDev;
    const bandwidthPct = middle > 0 ? round4(((upper - lower) / middle) * 100) : null;

    points.push({
      time: candles[i].time,
      upper: round4(upper),
      middle: round4(middle),
      lower: round4(lower),
      bandwidthPct,
    });
  }

  return {
    status: 'ok',
    points,
    latest: points.length > 0 ? points[points.length - 1] : null,
    minimumRequired: period,
  };
}
