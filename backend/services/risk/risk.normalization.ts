/**
 * @fileoverview Chronological normalization, IST date alignment, and safe OHLCV bar cleaning
 * for Phase 9 risk analysis. Never fabricates missing prices or pads missing trading sessions.
 */

import type { NormalizedOhlcvBar } from '../../providers/market_data/types';

export interface CleanDailyBar {
  date: string; // YYYY-MM-DD in Asia/Kolkata (IST)
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface NormalizedSeriesResult {
  bars: CleanDailyBar[];
  skippedInvalidCount: number;
  duplicateDatesCollapsed: number;
  startDate: string | null;
  endDate: string | null;
}

export interface AlignedDailyReturnMatrix {
  dates: string[];
  instrumentIds: string[];
  /** returnsByInstrument[instrumentIdx][dateIdx] is simple daily return (e.g. -0.015 for -1.5%) */
  returnsByInstrument: number[][];
  /** closesByInstrument[instrumentIdx][dateIdx] aligned to dates (+1 leading close in alignedDatesWithAnchor) */
  alignedDatesWithAnchor: string[];
  closesByInstrument: number[][];
  perInstrumentAvailableDays: Record<string, number>;
}

/**
 * Converts an ISO timestamp to an Asia/Kolkata (IST, UTC+05:30) calendar date string YYYY-MM-DD.
 */
export function toIstDateString(isoTimestamp: string): string | null {
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return null;
  const istMs = ms + 330 * 60_000;
  const d = new Date(istMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Sorts bars chronologically, filters out non-finite or non-positive prices, preserves null volume
 * without converting missing volume to 0, and collapses duplicate IST dates by keeping the latest timestamp.
 */
export function normalizeOhlcvBars(rawBars: NormalizedOhlcvBar[]): NormalizedSeriesResult {
  let skippedInvalidCount = 0;
  const parsed: Array<{ ms: number; bar: CleanDailyBar }> = [];

  for (const bar of rawBars) {
    if (!bar || typeof bar !== 'object') {
      skippedInvalidCount += 1;
      continue;
    }
    const ms = Date.parse(bar.timestamp);
    const date = toIstDateString(bar.timestamp);
    const open = Number(bar.open);
    const high = Number(bar.high);
    const low = Number(bar.low);
    const close = Number(bar.close);

    if (
      !date ||
      !Number.isFinite(ms) ||
      !Number.isFinite(close) ||
      close <= 0 ||
      !Number.isFinite(open) ||
      open <= 0 ||
      !Number.isFinite(high) ||
      high <= 0 ||
      !Number.isFinite(low) ||
      low <= 0
    ) {
      skippedInvalidCount += 1;
      continue;
    }

    const rawVol = bar.volume;
    const volume =
      typeof rawVol === 'number' && Number.isFinite(rawVol) && rawVol >= 0 ? rawVol : null;

    parsed.push({
      ms,
      bar: {
        date,
        timestamp: bar.timestamp,
        open,
        high,
        low,
        close,
        volume,
      },
    });
  }

  parsed.sort((a, b) => a.ms - b.ms);

  const byDate = new Map<string, CleanDailyBar>();
  let duplicateDatesCollapsed = 0;
  for (const entry of parsed) {
    if (byDate.has(entry.bar.date)) {
      duplicateDatesCollapsed += 1;
    }
    byDate.set(entry.bar.date, entry.bar);
  }

  const bars = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));

  return {
    bars,
    skippedInvalidCount,
    duplicateDatesCollapsed,
    startDate: bars.length > 0 ? bars[0].date : null,
    endDate: bars.length > 0 ? bars[bars.length - 1].date : null,
  };
}

/**
 * Aligns multiple instruments strictly on common IST trading dates (inner join).
 * Never forward-fills or fabricates missing dates.
 */
export function buildAlignedReturnMatrix(
  seriesByInstrument: Array<{ instrumentId: string; bars: CleanDailyBar[] }>,
): AlignedDailyReturnMatrix {
  const instrumentIds = seriesByInstrument.map((s) => s.instrumentId);
  const perInstrumentAvailableDays: Record<string, number> = {};
  const closeMaps: Array<Map<string, number>> = [];

  for (const entry of seriesByInstrument) {
    const map = new Map<string, number>();
    for (const b of entry.bars) {
      if (Number.isFinite(b.close) && b.close > 0) {
        map.set(b.date, b.close);
      }
    }
    perInstrumentAvailableDays[entry.instrumentId] = map.size;
    closeMaps.push(map);
  }

  if (closeMaps.length === 0) {
    return {
      dates: [],
      instrumentIds,
      returnsByInstrument: [],
      alignedDatesWithAnchor: [],
      closesByInstrument: [],
      perInstrumentAvailableDays,
    };
  }

  const baseDates = [...closeMaps[0].keys()].sort((a, b) => a.localeCompare(b));
  const commonDates = baseDates.filter((d) => closeMaps.every((m) => m.has(d)));

  if (commonDates.length < 2) {
    return {
      dates: [],
      instrumentIds,
      returnsByInstrument: instrumentIds.map(() => []),
      alignedDatesWithAnchor: commonDates,
      closesByInstrument: closeMaps.map((m) => commonDates.map((d) => m.get(d)!)),
      perInstrumentAvailableDays,
    };
  }

  const closesByInstrument = closeMaps.map((m) => commonDates.map((d) => m.get(d)!));
  const returnDates = commonDates.slice(1);
  const returnsByInstrument = closesByInstrument.map((closes) => {
    const returns: number[] = [];
    for (let i = 1; i < closes.length; i++) {
      const prev = closes[i - 1];
      const curr = closes[i];
      returns.push(prev > 0 ? (curr - prev) / prev : 0);
    }
    return returns;
  });

  return {
    dates: returnDates,
    instrumentIds,
    returnsByInstrument,
    alignedDatesWithAnchor: commonDates,
    closesByInstrument,
    perInstrumentAvailableDays,
  };
}

export function resolveLookbackDays(period: '1M' | '3M' | '6M' | '1Y'): number {
  switch (period) {
    case '1M':
      return 35;
    case '3M':
      return 95;
    case '6M':
      return 185;
    case '1Y':
      return 365;
  }
}
