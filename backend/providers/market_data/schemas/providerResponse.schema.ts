/**
 * @fileoverview Strict validation and normalization helpers for incoming NSE/BSE provider payloads.
 * Rejects malformed quotes and OHLCV bars, detects duplicate timestamps, normalizes IST timestamps,
 * and never invents missing market figures.
 */

import type { ChartInterval, Exchange } from '../../../schemas/market.schema';
import { MarketProviderError } from '../base.provider';
import type { NormalizedOhlcvBar } from '../types';

export function toFiniteNumberOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(num) ? num : null;
}

export function toPositivePriceOrNull(raw: unknown): number | null {
  const num = toFiniteNumberOrNull(raw);
  if (num === null || num < 0) return null;
  return Number(num.toFixed(4));
}

export function toNonNegativeIntOrNull(raw: unknown): number | null {
  const num = toFiniteNumberOrNull(raw);
  if (num === null || num < 0) return null;
  return Math.trunc(num);
}

/**
 * Normalizes exchange timestamps (Unix seconds/ms, ISO-8601, or 'YYYY-MM-DD HH:mm:ss' IST strings)
 * into canonical UTC ISO-8601 strings without guessing unknown dates.
 */
export function normalizeExchangeTimestampToIso(raw: unknown, defaultTimezoneOffset = '+05:30'): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw < 10_000_000_000 ? raw * 1000 : raw;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      throw new MarketProviderError('INVALID_RESPONSE', 'Missing exchange timestamp in provider payload.');
    }

    // Pure YYYY-MM-DD date string -> assume market close 15:30:00 IST for EOD candles
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const parsed = new Date(`${trimmed}T15:30:00${defaultTimezoneOffset}`);
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    }

    // Naive 'YYYY-MM-DD HH:mm:ss' -> interpret in Asia/Kolkata (+05:30)
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
      const normalized = trimmed.replace(' ', 'T');
      const withSeconds = normalized.length === 16 ? `${normalized}:00` : normalized;
      const parsed = new Date(`${withSeconds}${defaultTimezoneOffset}`);
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    }

    const parsedMs = Date.parse(trimmed);
    if (!Number.isNaN(parsedMs)) {
      return new Date(parsedMs).toISOString();
    }
  }

  throw new MarketProviderError('INVALID_RESPONSE', `Invalid exchange timestamp "${String(raw)}".`);
}

export function makeInstrumentId(exchange: Exchange, symbol: string): string {
  return `${exchange}:${symbol.trim().toUpperCase()}`;
}

export interface RawCandleInput {
  timestamp: unknown;
  open: unknown;
  high: unknown;
  low: unknown;
  close: unknown;
  volume?: unknown;
}

export interface NormalizedCandleBatchResult {
  candles: NormalizedOhlcvBar[];
  duplicateCountDetected: number;
  missingIntervalsNote: string | null;
}

const INTERVAL_EXPECTED_MS: Record<ChartInterval, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1D': 86_400_000,
  '1W': 7 * 86_400_000,
  '1M': 31 * 86_400_000,
};

/**
 * Validates, normalizes, deduplicates, and sorts historical OHLCV candles chronologically.
 * Strictly rejects malformed candles or violated OHLC relationships (high < open/close/low, low > open/close, negative values).
 * Preserves missing upstream volume as null rather than fabricating 0.
 */
export function normalizeAndValidateCandles(
  rawCandles: RawCandleInput[],
  interval: ChartInterval,
  options: { rejectDuplicates?: boolean } = {},
): NormalizedCandleBatchResult {
  if (!Array.isArray(rawCandles)) {
    throw new MarketProviderError('INVALID_RESPONSE', 'Provider historical candle payload must be an array.');
  }

  const parsed: NormalizedOhlcvBar[] = [];
  for (let i = 0; i < rawCandles.length; i++) {
    const bar = rawCandles[i];
    if (!bar || typeof bar !== 'object') {
      throw new MarketProviderError('INVALID_RESPONSE', `Malformed candle entry at index ${i}.`);
    }

    const timestamp = normalizeExchangeTimestampToIso(bar.timestamp);
    const open = toFiniteNumberOrNull(bar.open);
    const high = toFiniteNumberOrNull(bar.high);
    const low = toFiniteNumberOrNull(bar.low);
    const close = toFiniteNumberOrNull(bar.close);
    const hasRawVolume = bar.volume !== undefined && bar.volume !== null && bar.volume !== '';
    const volume = hasRawVolume ? toFiniteNumberOrNull(bar.volume) : null;

    if (
      open === null ||
      high === null ||
      low === null ||
      close === null ||
      open <= 0 ||
      high <= 0 ||
      low <= 0 ||
      close <= 0 ||
      (hasRawVolume && (volume === null || volume < 0))
    ) {
      throw new MarketProviderError(
        'INVALID_RESPONSE',
        `Malformed OHLCV values at candle ${timestamp}: positive prices and non-negative volume are required.`,
      );
    }

    // Strict OHLC invariants
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      throw new MarketProviderError(
        'INVALID_RESPONSE',
        `OHLC invariant violation at candle ${timestamp}: high (${high}) / low (${low}) inconsistent with open (${open}) and close (${close}).`,
      );
    }

    parsed.push({
      timestamp,
      open: Number(open.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      close: Number(close.toFixed(4)),
      volume: volume !== null ? Math.trunc(volume) : null,
    });
  }

  // Chronological ascending sort
  parsed.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  // Duplicate timestamp detection
  const seenTimestamps = new Set<string>();
  const deduplicated: NormalizedOhlcvBar[] = [];
  let duplicateCountDetected = 0;

  for (const bar of parsed) {
    if (seenTimestamps.has(bar.timestamp)) {
      duplicateCountDetected++;
      if (options.rejectDuplicates) {
        throw new MarketProviderError(
          'INVALID_RESPONSE',
          `Duplicate candle timestamp detected at ${bar.timestamp}.`,
        );
      }
      continue;
    }
    seenTimestamps.add(bar.timestamp);
    deduplicated.push(bar);
  }

  // Honest missing-interval detection for consecutive candles (ignores normal weekend/overnight gaps on daily+ vs intraday)
  let missingIntervalsNote: string | null = null;
  if (deduplicated.length === 0) {
    missingIntervalsNote = 'No historical candles returned by provider for requested window.';
  } else if (
    deduplicated.length >= 2 &&
    (interval === '1m' || interval === '5m' || interval === '15m' || interval === '30m')
  ) {
    const expectedMs = INTERVAL_EXPECTED_MS[interval];
    let intradayGaps = 0;
    for (let i = 1; i < deduplicated.length; i++) {
      const prevMs = Date.parse(deduplicated[i - 1].timestamp);
      const currMs = Date.parse(deduplicated[i].timestamp);
      const sameUtcDate = deduplicated[i - 1].timestamp.slice(0, 10) === deduplicated[i].timestamp.slice(0, 10);
      if (sameUtcDate && currMs - prevMs > expectedMs * 1.5) {
        intradayGaps++;
      }
    }
    if (intradayGaps > 0) {
      missingIntervalsNote = `${intradayGaps} intraday interval gap(s) detected in provider series (no synthetic bars interpolated).`;
    }
  }

  return {
    candles: deduplicated,
    duplicateCountDetected,
    missingIntervalsNote,
  };
}
