/**
 * @fileoverview Pure OHLCV sanitization, Lightweight Charts v5 series builders, and formatting utilities.
 * Strictly separated from React rendering and API fetching; never invents missing prices or volume.
 */

import type {
  AreaData,
  BarData,
  CandlestickData,
  HistogramData,
  LineData,
  UTCTimestamp,
} from 'lightweight-charts';
import type { HistoricalCandleDto } from '../types/foundation';

export interface SanitizedCandle {
  time: UTCTimestamp;
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface SanitizedCandleDataset {
  candles: SanitizedCandle[];
  rejectedCount: number;
  duplicateCount: number;
  hasVolumeData: boolean;
  missingVolumeCount: number;
}

export const CHART_COLORS = {
  up: '#10B981',
  down: '#F43F5E',
  upVolume: 'rgba(16, 185, 129, 0.42)',
  downVolume: 'rgba(244, 63, 94, 0.42)',
  line: '#38BDF8',
  areaLine: '#10B981',
  areaTop: 'rgba(16, 185, 129, 0.28)',
  areaBottom: 'rgba(16, 185, 129, 0.01)',
  background: '#070B12',
  grid: 'rgba(148, 163, 184, 0.08)',
  border: 'rgba(148, 163, 184, 0.16)',
  text: '#94A3B8',
  crosshair: 'rgba(148, 163, 184, 0.45)',
  sma: '#F59E0B',
  ema: '#38BDF8',
  vwap: '#A855F7',
  bbUpper: 'rgba(56, 189, 248, 0.72)',
  bbMiddle: 'rgba(148, 163, 184, 0.65)',
  bbLower: 'rgba(56, 189, 248, 0.72)',
  rsi: '#34D399',
  macd: '#38BDF8',
  macdSignal: '#F59E0B',
  macdHistPos: 'rgba(16, 185, 129, 0.55)',
  macdHistNeg: 'rgba(244, 63, 94, 0.55)',
} as const;

export function toUtcTimestamp(isoTimestamp: string): UTCTimestamp | null {
  if (typeof isoTimestamp !== 'string' || !isoTimestamp.trim()) return null;
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000) as UTCTimestamp;
}

/**
 * Validates raw OHLCV candles from backend responses, discarding any corrupted bars,
 * sorting chronologically ascending, deduplicating timestamps, and preserving missing volume as null.
 */
export function sanitizeCandles(raw: unknown): SanitizedCandleDataset {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      candles: [],
      rejectedCount: 0,
      duplicateCount: 0,
      hasVolumeData: false,
      missingVolumeCount: 0,
    };
  }

  let rejectedCount = 0;
  const parsed: SanitizedCandle[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      rejectedCount++;
      continue;
    }
    const bar = item as Partial<HistoricalCandleDto>;
    const time = toUtcTimestamp(String(bar.timestamp ?? ''));
    const open = typeof bar.open === 'number' ? bar.open : Number(bar.open);
    const high = typeof bar.high === 'number' ? bar.high : Number(bar.high);
    const low = typeof bar.low === 'number' ? bar.low : Number(bar.low);
    const close = typeof bar.close === 'number' ? bar.close : Number(bar.close);

    if (
      time === null ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      high <= 0 ||
      low <= 0 ||
      close <= 0 ||
      high < Math.max(open, close) ||
      low > Math.min(open, close) ||
      high < low
    ) {
      rejectedCount++;
      continue;
    }

    let volume: number | null = null;
    if (bar.volume !== null && bar.volume !== undefined) {
      const parsedVol = typeof bar.volume === 'number' ? bar.volume : Number(bar.volume);
      if (!Number.isFinite(parsedVol) || parsedVol < 0) {
        rejectedCount++;
        continue;
      }
      volume = Math.trunc(parsedVol);
    }

    parsed.push({
      time,
      timestamp: String(bar.timestamp),
      open,
      high,
      low,
      close,
      volume,
    });
  }

  parsed.sort((a, b) => Number(a.time) - Number(b.time));

  const seen = new Set<number>();
  const candles: SanitizedCandle[] = [];
  let duplicateCount = 0;
  let validPositiveOrZeroVolumeCount = 0;
  let missingVolumeCount = 0;

  for (const bar of parsed) {
    const t = Number(bar.time);
    if (seen.has(t)) {
      duplicateCount++;
      continue;
    }
    seen.add(t);
    candles.push(bar);
    if (bar.volume === null) {
      missingVolumeCount++;
    } else {
      validPositiveOrZeroVolumeCount++;
    }
  }

  return {
    candles,
    rejectedCount,
    duplicateCount,
    hasVolumeData: validPositiveOrZeroVolumeCount > 0,
    missingVolumeCount,
  };
}

export function buildCandlestickData(candles: SanitizedCandle[]): CandlestickData<UTCTimestamp>[] {
  return candles.map((c) => ({
    time: c.time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }));
}

export function buildBarData(candles: SanitizedCandle[]): BarData<UTCTimestamp>[] {
  return candles.map((c) => ({
    time: c.time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }));
}

export function buildLineData(candles: SanitizedCandle[]): LineData<UTCTimestamp>[] {
  return candles.map((c) => ({
    time: c.time,
    value: c.close,
  }));
}

export function buildAreaData(candles: SanitizedCandle[]): AreaData<UTCTimestamp>[] {
  return candles.map((c) => ({
    time: c.time,
    value: c.close,
  }));
}

/**
 * Builds volume histogram points strictly from verified non-null volume candles.
 * Bars with unavailable volume (null) are omitted rather than fabricated as 0.
 */
export function buildVolumeHistogramData(candles: SanitizedCandle[]): HistogramData<UTCTimestamp>[] {
  const result: HistogramData<UTCTimestamp>[] = [];
  for (const c of candles) {
    if (c.volume === null) continue;
    const isPositive = c.close >= c.open;
    result.push({
      time: c.time,
      value: c.volume,
      color: isPositive ? CHART_COLORS.upVolume : CHART_COLORS.downVolume,
    });
  }
  return result;
}

/**
 * Formats NSE/BSE share volume in readable Indian & compact notation (Cr, L, K).
 */
export function formatVolumeCompact(volume: number | null | undefined): string {
  if (volume === null || volume === undefined || !Number.isFinite(volume) || volume < 0) {
    return 'Unavailable';
  }
  if (volume >= 10_000_000) {
    return `${(volume / 10_000_000).toFixed(2)} Cr`;
  }
  if (volume >= 100_000) {
    return `${(volume / 100_000).toFixed(2)} L`;
  }
  if (volume >= 1_000) {
    return `${(volume / 1_000).toFixed(2)} K`;
  }
  return volume.toLocaleString('en-IN');
}

export function formatChartPrice(price: number | null | undefined): string {
  if (price === null || price === undefined || !Number.isFinite(price)) {
    return '—';
  }
  return `₹${price.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatUtcTimeToIst(time: UTCTimestamp, includeTime = true): string {
  const date = new Date(Number(time) * 1000);
  if (Number.isNaN(date.getTime())) return '—';
  if (!includeTime) {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)} IST`;
}
