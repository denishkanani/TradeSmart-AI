import type {
  ChartIntervalDto,
  ExchangeCode,
  HistoricalCandleSeriesDto,
} from '../types/foundation';
import { getAngelOneChartBucket } from './angelone-chart-buckets';

export interface AngelOneLiveChartTick {
  exchange: 'NSE' | 'BSE';
  symbol: string;
  interval: ChartIntervalDto;
  lastPrice: number;
  exchangeTimestamp: string;
  receivedAt: string;
}

function normalizeSymbol(value: string): string {
  return value.trim().toUpperCase().replace(/-EQ$/, '');
}

/**
 * Merge an actual, validated Angel One WebSocket tick into an existing
 * historical chart series. It never creates a series when historical data
 * is unavailable and never invents volume.
 */
export function applyAngelOneLiveTickToSeries(
  previous: HistoricalCandleSeriesDto | null,
  tick: AngelOneLiveChartTick,
): HistoricalCandleSeriesDto | null {
  if (
    !previous ||
    previous.exchange !== tick.exchange ||
    normalizeSymbol(previous.symbol) !== normalizeSymbol(tick.symbol) ||
    previous.interval !== tick.interval ||
    !Number.isFinite(tick.lastPrice) || tick.lastPrice <= 0 ||
    !Number.isFinite(Date.parse(tick.exchangeTimestamp)) ||
    !Number.isFinite(Date.parse(tick.receivedAt))
  ) {
    return previous;
  }

  const bucket = getAngelOneChartBucket(
    Date.parse(tick.exchangeTimestamp),
    tick.interval,
  );
  if (!bucket) return previous;

  const candles = [...previous.candles];
  const lastIndex = candles.length - 1;
  const last = lastIndex >= 0 ? candles[lastIndex] : null;
  const bucketTime = Date.parse(bucket);

  if (last && bucketTime < Date.parse(last.timestamp)) return previous;

  if (last && last.timestamp === bucket) {
    candles[lastIndex] = {
      ...last,
      high: Math.max(last.high, tick.lastPrice),
      low: Math.min(last.low, tick.lastPrice),
      close: tick.lastPrice,
      volume: null,
    };
  } else {
    candles.push({
      timestamp: bucket,
      open: tick.lastPrice,
      high: tick.lastPrice,
      low: tick.lastPrice,
      close: tick.lastPrice,
      volume: null,
    });
  }

  return {
    ...previous,
    candles,
    freshness: 'FRESH',
    provenance: {
      ...previous.provenance,
      sourceId: 'ANGEL_ONE',
      sourceName: 'Angel One SmartAPI WebSocket',
      feedMode: 'LIVE',
      isLive: true,
      isDelayed: false,
      delayMinutes: null,
      marketTimestamp: tick.exchangeTimestamp,
      exchangeTimestamp: tick.exchangeTimestamp,
      sourceTimestamp: tick.exchangeTimestamp,
      fetchedAt: tick.receivedAt,
      receivedAt: tick.receivedAt,
      timezone: 'Asia/Kolkata',
      disclaimer:
        'Live market-data tick supplied by Angel One SmartAPI; informational only and not an execution quote.',
    },
  };
}

export function isRecentAngelOneLiveChartTick(
  tick: AngelOneLiveChartTick | null,
  now = Date.now(),
  maxAgeMs = 60_000,
): tick is AngelOneLiveChartTick {
  if (!tick || !Number.isFinite(now) || !Number.isFinite(maxAgeMs) || maxAgeMs < 0) {
    return false;
  }
  const receivedAt = Date.parse(tick.receivedAt);
  const ageMs = now - receivedAt;
  return Number.isFinite(receivedAt) && ageMs >= 0 && ageMs <= maxAgeMs;
}

export function matchesAngelOneLiveChartTick(
  tick: AngelOneLiveChartTick | null,
  input: { exchange: ExchangeCode; symbol: string; interval: ChartIntervalDto },
): tick is AngelOneLiveChartTick {
  return Boolean(
    tick &&
    tick.exchange === input.exchange &&
    normalizeSymbol(tick.symbol) === normalizeSymbol(input.symbol) &&
    tick.interval === input.interval,
  );
}
