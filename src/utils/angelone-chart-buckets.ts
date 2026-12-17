import type { ChartIntervalDto } from '../types/foundation';

const INDIA_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const NSE_CASH_SESSION_START_MS = (9 * 60 + 15) * 60 * 1000;
const NSE_CASH_SESSION_END_MS = (15 * 60 + 30) * 60 * 1000;

/**
 * Convert an Angel One exchange timestamp into the opening timestamp of its
 * chart candle. Intraday candles are aligned to the NSE/BSE cash-market
 * session open (09:15 IST). Daily candles retain Angel One's historical
 * midnight-IST date key.
 *
 * Returns null for invalid timestamps, unsupported intervals, and ticks
 * outside the regular cash-market session. No synthetic candle is generated.
 */
export function getAngelOneChartBucket(
  timestamp: number,
  interval: ChartIntervalDto,
): string | null {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;

  const epochMs = timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp;
  if (!Number.isFinite(epochMs)) return null;

  // Shift UTC into a timezone-neutral representation of India local time.
  const indiaLocalEpoch = epochMs + INDIA_OFFSET_MS;
  const localDayStart = Math.floor(indiaLocalEpoch / DAY_MS) * DAY_MS;
  const localTimeOfDay = indiaLocalEpoch - localDayStart;
  if (
    localTimeOfDay < NSE_CASH_SESSION_START_MS ||
    localTimeOfDay > NSE_CASH_SESSION_END_MS
  ) {
    return null;
  }

  // SmartAPI ONE_DAY historical rows use 00:00 IST timestamps (not 09:15),
  // so a live tick must update that exact daily candle key rather than append
  // a second bar for the same trading date.
  if (interval === '1D') {
    return new Date(localDayStart - INDIA_OFFSET_MS).toISOString();
  }

  const sessionStart = localDayStart + NSE_CASH_SESSION_START_MS;
  // The closing tick belongs to the final tradable interval, not a new bar
  // beginning exactly at 15:30 IST.
  const bucketTimestamp =
    localTimeOfDay === NSE_CASH_SESSION_END_MS ? indiaLocalEpoch - 1 : indiaLocalEpoch;

  const durations: Partial<Record<ChartIntervalDto, number>> = {
    '1m': 60_000,
    '5m': 5 * 60_000,
    '15m': 15 * 60_000,
    '30m': 30 * 60_000,
    '1h': 60 * 60_000,
  };
  const duration = durations[interval];
  if (!duration) return null;

  const bucketLocal =
    sessionStart + Math.floor((bucketTimestamp - sessionStart) / duration) * duration;
  return new Date(bucketLocal - INDIA_OFFSET_MS).toISOString();
}
