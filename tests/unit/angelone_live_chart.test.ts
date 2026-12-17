import assert from 'node:assert/strict';
import test from 'node:test';

import type { HistoricalCandleSeriesDto } from '../../src/types/foundation';
import {
  applyAngelOneLiveTickToSeries,
  matchesAngelOneLiveChartTick,
  isRecentAngelOneLiveChartTick,
  type AngelOneLiveChartTick,
} from '../../src/utils/angelone-live-chart';

const seriesFixture = (
  overrides: Partial<HistoricalCandleSeriesDto> = {},
): HistoricalCandleSeriesDto => ({
  exchange: 'NSE',
  symbol: 'TCS',
  interval: '1D',
  currency: 'INR',
  candles: [{
    timestamp: '2026-12-16T18:30:00.000Z', // 2026-12-17 00:00 IST
    open: 100,
    high: 105,
    low: 98,
    close: 102,
    volume: 1000,
  }],
  freshness: 'STALE',
  isCached: false,
  cachedAt: null,
  duplicateCountRemoved: 0,
  provenance: {
    sourceId: 'ANGEL_ONE',
    sourceName: 'Angel One SmartAPI historical candles',
    feedMode: 'HISTORICAL',
    isLive: false,
    isDelayed: false,
    delayMinutes: null,
    marketTimestamp: '2026-12-16T18:30:00.000Z',
    fetchedAt: '2026-12-17T03:45:00.000Z',
    receivedAt: '2026-12-17T03:45:00.000Z',
    timezone: 'Asia/Kolkata',
    disclaimer: 'Historical candle fixture.',
  },
  ...overrides,
});

const tickFixture = (
  overrides: Partial<AngelOneLiveChartTick> = {},
): AngelOneLiveChartTick => ({
  exchange: 'NSE',
  symbol: 'TCS-EQ',
  interval: '1D',
  lastPrice: 110,
  exchangeTimestamp: '2026-12-17T04:00:00.000Z', // 09:30 IST
  receivedAt: '2026-12-17T04:00:00.050Z',
  ...overrides,
});

test('live daily tick updates the existing Angel One midnight-IST candle', () => {
  const updated = applyAngelOneLiveTickToSeries(seriesFixture(), tickFixture());
  assert.ok(updated);
  assert.equal(updated.candles.length, 1);
  assert.equal(updated.candles[0].timestamp, '2026-12-16T18:30:00.000Z');
  assert.equal(updated.candles[0].open, 100);
  assert.equal(updated.candles[0].high, 110);
  assert.equal(updated.candles[0].low, 98);
  assert.equal(updated.candles[0].close, 110);
  assert.equal(updated.candles[0].volume, null);
  assert.equal(updated.freshness, 'FRESH');
  assert.equal(updated.provenance.feedMode, 'LIVE');
});

test('live tick appends a new intraday bucket without inventing volume', () => {
  const base = seriesFixture({
    interval: '15m',
    candles: [{
      timestamp: '2026-12-17T03:45:00.000Z', // 09:15 IST
      open: 100, high: 101, low: 99, close: 100, volume: 500,
    }],
  });
  const updated = applyAngelOneLiveTickToSeries(base, tickFixture({
    interval: '15m',
    exchangeTimestamp: '2026-12-17T04:30:00.000Z', // 10:00 IST
  }));
  assert.equal(updated?.candles.length, 2);
  assert.equal(updated?.candles[1].timestamp, '2026-12-17T04:30:00.000Z');
  assert.equal(updated?.candles[1].close, 110);
  assert.equal(updated?.candles[1].volume, null);
});

test('a tick arriving before historical data is ready is not converted into a fake series', () => {
  assert.equal(applyAngelOneLiveTickToSeries(null, tickFixture()), null);
});

test('ticks for another symbol, exchange, or timeframe cannot mutate the selected series', () => {
  const original = seriesFixture();
  assert.equal(applyAngelOneLiveTickToSeries(original, tickFixture({ symbol: 'RELIANCE' })), original);
  assert.equal(applyAngelOneLiveTickToSeries(original, tickFixture({ exchange: 'BSE' })), original);
  assert.equal(applyAngelOneLiveTickToSeries(original, tickFixture({ interval: '5m' })), original);
});

test('buffer identity accepts matching cash symbol suffix and rejects mismatched chart identity', () => {
  assert.equal(matchesAngelOneLiveChartTick(tickFixture(), {
    exchange: 'NSE', symbol: 'TCS', interval: '1D',
  }), true);
  assert.equal(matchesAngelOneLiveChartTick(tickFixture(), {
    exchange: 'NSE', symbol: 'RELIANCE', interval: '1D',
  }), false);
});

test('buffered live ticks expire and cannot relabel an old price as live', () => {
  const tick = tickFixture({ receivedAt: '2026-12-17T04:00:00.000Z' });
  const now = Date.parse('2026-12-17T04:00:30.000Z');
  assert.equal(isRecentAngelOneLiveChartTick(tick, now, 60_000), true);
  assert.equal(isRecentAngelOneLiveChartTick(tick, now + 60_001, 60_000), false);
});
