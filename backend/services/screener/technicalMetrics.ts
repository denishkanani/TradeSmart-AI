/**
 * @fileoverview Pure server-side technical indicator and stock comparison math engine.
 * Reuses the exact mathematical definitions verified in Phase 6 (SMA, EMA, Wilder RSI,
 * MACD, Bollinger Bands, Volume ratio) plus annualized historical volatility, max drawdown,
 * and date-aligned normalized comparison series. Never fabricates missing candles or volume.
 */

import type { NormalizedOhlcvBar } from '../../providers/market_data/types';
import type {
  BollingerPositionStatus,
  CalculatedTechnicalMetrics,
  ComparisonPeriod,
  CrossoverStatus,
  MacdSignalStatus,
  PriceVsMaStatus,
  StockComparisonPoint,
} from './screener.types';

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

function computeSmaSeries(closes: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (period < 1 || closes.length < period) return out;
  let sum = 0;
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i];
    if (i >= period) sum -= closes[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function computeEmaSeries(closes: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (period < 1 || closes.length < period) return out;
  let seed = 0;
  for (let i = 0; i < period; i++) seed += closes[i];
  let ema = seed / period;
  out[period - 1] = ema;
  const k = 2 / (period + 1);
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function computeWilderRsiLatest(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = closes[i] - closes[i - 1];
    if (delta > 0) gainSum += delta;
    else if (delta < 0) lossSum += -delta;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  for (let i = period + 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgGain === 0 && avgLoss === 0) return 50;
  if (avgLoss === 0) return 100;
  if (avgGain === 0) return 0;
  const rs = avgGain / avgLoss;
  return round2(100 - 100 / (1 + rs));
}

function computeMacdLatest(
  closes: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): { macd: number; signal: number; histogram: number; status: MacdSignalStatus } | null {
  if (closes.length < slowPeriod + signalPeriod - 1) return null;
  const fast = computeEmaSeries(closes, fastPeriod);
  const slow = computeEmaSeries(closes, slowPeriod);

  const macdValues: number[] = [];
  for (let i = slowPeriod - 1; i < closes.length; i++) {
    const f = fast[i];
    const s = slow[i];
    if (f !== null && s !== null) {
      macdValues.push(f - s);
    }
  }
  if (macdValues.length < signalPeriod) return null;

  const signalSeries = computeEmaSeries(macdValues, signalPeriod);
  const lastIdx = macdValues.length - 1;
  const sig = signalSeries[lastIdx];
  if (sig === null) return null;

  const macd = macdValues[lastIdx];
  const histogram = macd - sig;
  const status: MacdSignalStatus =
    histogram > 0.0001 ? 'BULLISH' : histogram < -0.0001 ? 'BEARISH' : 'NEUTRAL';

  return {
    macd: round4(macd),
    signal: round4(sig),
    histogram: round4(histogram),
    status,
  };
}

function computeBollingerLatest(
  closes: number[],
  period = 20,
  stdDevMult = 2,
): { upper: number; middle: number; lower: number; position: BollingerPositionStatus } | null {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const middle = slice.reduce((acc, v) => acc + v, 0) / period;
  const variance = slice.reduce((acc, v) => acc + (v - middle) * (v - middle), 0) / period;
  const stdDev = Math.sqrt(Math.max(0, variance));
  const upper = middle + stdDevMult * stdDev;
  const lower = middle - stdDevMult * stdDev;
  const latestClose = closes[closes.length - 1];

  let position: BollingerPositionStatus = 'UPPER_HALF';
  if (latestClose > upper) position = 'ABOVE_UPPER';
  else if (latestClose < lower) position = 'BELOW_LOWER';
  else if (latestClose >= middle) position = 'UPPER_HALF';
  else position = 'LOWER_HALF';

  return {
    upper: round2(upper),
    middle: round2(middle),
    lower: round2(lower),
    position,
  };
}

function evaluateCrossover(
  fastSeries: Array<number | null>,
  slowSeries: Array<number | null>,
): CrossoverStatus {
  const n = fastSeries.length;
  if (n === 0) return 'UNAVAILABLE';
  const fNow = fastSeries[n - 1];
  const sNow = slowSeries[n - 1];
  if (fNow === null || sNow === null) return 'UNAVAILABLE';

  if (n >= 2) {
    const fPrev = fastSeries[n - 2];
    const sPrev = slowSeries[n - 2];
    if (fPrev !== null && sPrev !== null) {
      if (fPrev <= sPrev && fNow > sNow) return 'BULLISH_CROSS';
      if (fPrev >= sPrev && fNow < sNow) return 'BEARISH_CROSS';
    }
  }
  return fNow >= sNow ? 'ABOVE' : 'BELOW';
}

function evaluatePriceVsMa(price: number | null, ma: number | null): PriceVsMaStatus {
  if (price === null || ma === null) return 'UNAVAILABLE';
  return price >= ma ? 'ABOVE' : 'BELOW';
}

/**
 * Computes annualized daily historical volatility (%) from log returns.
 * Uses sample standard deviation (n-1) × sqrt(252) when at least 5 trading sessions exist.
 */
export function computeAnnualizedVolatilityPct(closes: number[]): number | null {
  if (closes.length < 5) return null;
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      returns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  if (returns.length < 4) return null;
  const mean = returns.reduce((acc, r) => acc + r, 0) / returns.length;
  const sqSum = returns.reduce((acc, r) => acc + (r - mean) * (r - mean), 0);
  const dailyStd = Math.sqrt(Math.max(0, sqSum / (returns.length - 1)));
  return round2(dailyStd * Math.sqrt(252) * 100);
}

/**
 * Computes maximum peak-to-trough percentage drawdown across a chronological close series.
 * Returns a non-positive percentage (e.g., -12.45) or 0 for monotonically non-decreasing series.
 */
export function computeMaxDrawdownPct(closes: number[]): number | null {
  if (closes.length < 2) return null;
  let peak = closes[0];
  let maxDd = 0;
  for (let i = 1; i < closes.length; i++) {
    const c = closes[i];
    if (c > peak) {
      peak = c;
    } else if (peak > 0) {
      const dd = ((c - peak) / peak) * 100;
      if (dd < maxDd) maxDd = dd;
    }
  }
  return round2(maxDd);
}

/**
 * Computes full screener technical metrics strictly from verified chronological daily OHLCV candles.
 */
export function calculateScreenerTechnicalMetrics(
  candles: NormalizedOhlcvBar[],
  referencePrice?: number | null,
  referenceVolume?: number | null,
): CalculatedTechnicalMetrics {
  const sorted = [...candles].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const closes = sorted.map((c) => c.close);
  const latestClose = referencePrice ?? (closes.length > 0 ? closes[closes.length - 1] : null);

  const sma20Series = computeSmaSeries(closes, 20);
  const sma50Series = computeSmaSeries(closes, 50);
  const sma200Series = computeSmaSeries(closes, 200);
  const ema20Series = computeEmaSeries(closes, 20);
  const ema50Series = computeEmaSeries(closes, 50);

  const lastIdx = closes.length - 1;
  const sma20 = lastIdx >= 0 && sma20Series[lastIdx] !== null ? round2(sma20Series[lastIdx]!) : null;
  const sma50 = lastIdx >= 0 && sma50Series[lastIdx] !== null ? round2(sma50Series[lastIdx]!) : null;
  const sma200 = lastIdx >= 0 && sma200Series[lastIdx] !== null ? round2(sma200Series[lastIdx]!) : null;
  const ema20 = lastIdx >= 0 && ema20Series[lastIdx] !== null ? round2(ema20Series[lastIdx]!) : null;
  const ema50 = lastIdx >= 0 && ema50Series[lastIdx] !== null ? round2(ema50Series[lastIdx]!) : null;

  const rsi14 = computeWilderRsiLatest(closes, 14);
  const macdRes = computeMacdLatest(closes, 12, 26, 9);
  const bbRes = computeBollingerLatest(closes, 20, 2);

  // Average 20-day volume strictly from non-null verified volume bars
  const volWindow = sorted.slice(-20).map((c) => c.volume).filter((v): v is number => v !== null && v >= 0);
  const avgVolume20 =
    volWindow.length >= 5
      ? Math.round(volWindow.reduce((acc, v) => acc + v, 0) / volWindow.length)
      : null;
  const latestVol =
    referenceVolume !== undefined && referenceVolume !== null
      ? referenceVolume
      : sorted.length > 0
        ? sorted[sorted.length - 1].volume
        : null;
  const volumeVsAvg20 =
    avgVolume20 !== null && avgVolume20 > 0 && latestVol !== null && latestVol >= 0
      ? round2(latestVol / avgVolume20)
      : null;

  // 52-week high/low over up to 252 daily candles (only when at least 20 verified daily sessions exist)
  const yearWindow = sorted.slice(-252);
  let high52Week: number | null = null;
  let low52Week: number | null = null;
  let pctFrom52WeekHigh: number | null = null;
  let pctFrom52WeekLow: number | null = null;

  if (yearWindow.length >= 20) {
    high52Week = round2(Math.max(...yearWindow.map((c) => c.high)));
    low52Week = round2(Math.min(...yearWindow.map((c) => c.low)));
    if (latestClose !== null && high52Week > 0) {
      pctFrom52WeekHigh = round2(Math.max(0, ((high52Week - latestClose) / high52Week) * 100));
    }
    if (latestClose !== null && low52Week > 0) {
      pctFrom52WeekLow = round2(Math.max(0, ((latestClose - low52Week) / low52Week) * 100));
    }
  }

  return {
    rsi14,
    sma20,
    sma50,
    sma200,
    ema20,
    ema50,
    macd: macdRes?.macd ?? null,
    macdSignal: macdRes?.signal ?? null,
    macdHistogram: macdRes?.histogram ?? null,
    macdStatus: macdRes?.status ?? 'UNAVAILABLE',
    smaCrossover: evaluateCrossover(sma20Series, sma50Series),
    emaCrossover: evaluateCrossover(ema20Series, ema50Series),
    bollingerUpper: bbRes?.upper ?? null,
    bollingerMiddle: bbRes?.middle ?? null,
    bollingerLower: bbRes?.lower ?? null,
    bollingerPosition: bbRes?.position ?? 'UNAVAILABLE',
    priceVsSma20: evaluatePriceVsMa(latestClose, sma20),
    priceVsSma50: evaluatePriceVsMa(latestClose, sma50),
    priceVsSma200: evaluatePriceVsMa(latestClose, sma200),
    avgVolume20,
    volumeVsAvg20,
    high52Week,
    low52Week,
    pctFrom52WeekHigh,
    pctFrom52WeekLow,
    annualizedVolatilityPct: computeAnnualizedVolatilityPct(closes),
    candleCount: sorted.length,
    calculatedFromInterval: sorted.length > 0 ? '1D' : null,
  };
}

export function periodToTradingDayLimit(period: ComparisonPeriod): number {
  switch (period) {
    case '1M':
      return 22;
    case '3M':
      return 66;
    case '6M':
      return 130;
    case '1Y':
      return 252;
  }
}

function toIstDateString(isoTimestamp: string): string {
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return isoTimestamp.slice(0, 10);
  // Asia/Kolkata is fixed UTC+05:30
  const ist = new Date(ms + 330 * 60_000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Aligns multiple historical candle series onto common trading dates and normalizes
 * percentage return to 0.00% on the first common trading date (or each instrument's start
 * date when no overlapping date exists, with explicit date-range mismatch warnings).
 */
export function buildAlignedComparisonSeries(
  seriesByInstrument: Record<string, NormalizedOhlcvBar[]>,
): {
  points: StockComparisonPoint[];
  commonStartDate: string | null;
  commonEndDate: string | null;
  dateRangeMismatchWarning: string | null;
} {
  const ids = Object.keys(seriesByInstrument).filter(
    (id) => (seriesByInstrument[id]?.length ?? 0) > 0,
  );
  if (ids.length === 0) {
    return {
      points: [],
      commonStartDate: null,
      commonEndDate: null,
      dateRangeMismatchWarning: null,
    };
  }

  const mapsByInstrument: Record<string, Map<string, number>> = {};
  const startDates: string[] = [];
  const endDates: string[] = [];
  const allDatesSet = new Set<string>();

  for (const id of ids) {
    const sorted = [...seriesByInstrument[id]].sort(
      (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
    );
    const map = new Map<string, number>();
    for (const bar of sorted) {
      const d = toIstDateString(bar.timestamp);
      map.set(d, bar.close);
      allDatesSet.add(d);
    }
    const keys = [...map.keys()].sort();
    if (keys.length > 0) {
      startDates.push(keys[0]);
      endDates.push(keys[keys.length - 1]);
    }
    mapsByInstrument[id] = map;
  }

  const allDates = [...allDatesSet].sort();
  const commonDates = allDates.filter((d) => ids.every((id) => mapsByInstrument[id].has(d)));

  const startMismatch = new Set(startDates).size > 1;
  const endMismatch = new Set(endDates).size > 1;

  if (commonDates.length >= 2) {
    const commonStartDate = commonDates[0];
    const commonEndDate = commonDates[commonDates.length - 1];
    const baseClose: Record<string, number> = {};
    for (const id of ids) {
      baseClose[id] = mapsByInstrument[id].get(commonStartDate)!;
    }

    const points: StockComparisonPoint[] = commonDates.map((date) => {
      const values: Record<string, number | null> = {};
      const rawCloses: Record<string, number | null> = {};
      for (const id of ids) {
        const close = mapsByInstrument[id].get(date) ?? null;
        rawCloses[id] = close;
        const base = baseClose[id];
        values[id] =
          close !== null && base > 0 ? round2(((close - base) / base) * 100) : null;
      }
      return { date, values, rawCloses };
    });

    const dateRangeMismatchWarning =
      startMismatch || endMismatch
        ? `Historical date ranges differed across selected instruments; normalized chart is aligned to overlapping trading sessions (${commonStartDate} to ${commonEndDate}).`
        : null;

    return {
      points,
      commonStartDate,
      commonEndDate,
      dateRangeMismatchWarning,
    };
  }

  // Fallback when fewer than 2 overlapping dates exist: emit raw closes with explicit warning and no fabricated interpolation
  const points: StockComparisonPoint[] = allDates.map((date) => {
    const values: Record<string, number | null> = {};
    const rawCloses: Record<string, number | null> = {};
    for (const id of ids) {
      const close = mapsByInstrument[id].get(date) ?? null;
      rawCloses[id] = close;
      values[id] = null;
    }
    return { date, values, rawCloses };
  });

  return {
    points,
    commonStartDate: null,
    commonEndDate: null,
    dateRangeMismatchWarning:
      'Selected instruments do not share at least 2 overlapping historical trading dates; normalized percentage comparison is unavailable.',
  };
}
