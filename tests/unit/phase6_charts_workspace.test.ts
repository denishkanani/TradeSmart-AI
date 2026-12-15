/**
 * @fileoverview Phase 6 — Advanced Stock Charts & Technical Analysis Workspace
 * Comprehensive unit and HTTP integration test suite covering:
 *  - OHLCV sanitization, series builders, and honest nullable volume handling
 *  - Mathematically verified SMA, EMA, VWAP, RSI, MACD, and Bollinger Bands
 *  - Drawing coordinate projection, zoom/pan stability, timeframe snapping, and hit-testing
 *  - Provider interval capabilities (30m, 4h, honest 501 rejection) and MarketDataProvenance
 *  - Server-enforced Free vs Paid entitlements (1m gate, anti-spoofing, provider cap intersection)
 *  - Instrument search, exchange filtering, and watchlist integration
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { UTCTimestamp } from 'lightweight-charts';
import { createBackendApp } from '../../backend/app';
import { loadEnvConfig } from '../../backend/config/env';
import { KiteConnectMarketDataProvider } from '../../backend/providers/market_data/adapters/kite.adapter';
import { TwelveDataMarketDataProvider } from '../../backend/providers/market_data/adapters/twelvedata.adapter';
import { UpstoxV2MarketDataProvider } from '../../backend/providers/market_data/adapters/upstox.adapter';
import {
  buildProvenance,
  MarketProviderError,
} from '../../backend/providers/market_data/base.provider';
import { ProviderRateLimiter } from '../../backend/providers/market_data/resilience';
import { normalizeAndValidateCandles } from '../../backend/providers/market_data/schemas/providerResponse.schema';
import type { MarketDataProvider } from '../../backend/providers/market_data/types';
import {
  CHART_TIMEFRAMES,
  DEFAULT_INDICATORS,
  resolveChartEntitlements,
  type ChartDrawing,
} from '../../src/components/charts/chartTypes';
import { computeWorkspaceIndicators } from '../../src/components/charts/computeWorkspaceIndicators';
import {
  createTrendlineDrawing,
  distancePointToSegment,
  findHitDrawingId,
  projectDrawings,
  resolveNearestTimestamp,
} from '../../src/components/charts/drawingMath';
import {
  buildAreaData,
  buildBarData,
  buildCandlestickData,
  buildLineData,
  buildVolumeHistogramData,
  CHART_COLORS,
  formatChartPrice,
  formatUtcTimeToIst,
  formatVolumeCompact,
  sanitizeCandles,
  type SanitizedCandle,
} from '../../src/utils/chartDataTransform';
import {
  calculateBollingerBands,
  calculateEMA,
  calculateMACD,
  calculateRSI,
  calculateSMA,
  calculateVWAP,
} from '../../src/utils/technicalIndicators';
import { InMemoryRelationalStore } from '../helpers/inMemoryRelationalStore';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeCandles(
  closes: number[],
  options: {
    startIso?: string;
    stepSeconds?: number;
    volumes?: Array<number | null>;
    spread?: number;
  } = {},
): SanitizedCandle[] {
  const startMs = Date.parse(options.startIso ?? '2026-08-03T03:45:00.000Z'); // 09:15 IST
  const stepMs = (options.stepSeconds ?? 86_400) * 1000;
  const spread = options.spread ?? 0;

  return closes.map((close, idx) => {
    const ms = startMs + idx * stepMs;
    const open = idx === 0 ? close : closes[idx - 1];
    const high = Math.max(open, close) + spread;
    const low = Math.max(0.01, Math.min(open, close) - spread);
    const volume =
      options.volumes !== undefined ? (options.volumes[idx] ?? null) : 1000 * (idx + 1);
    return {
      time: Math.floor(ms / 1000) as UTCTimestamp,
      timestamp: new Date(ms).toISOString(),
      open,
      high,
      low,
      close,
      volume,
    };
  });
}

// ---------------------------------------------------------------------------
// 1. Chart Data Sanitization, Series Builders & Honest Volume Handling
// ---------------------------------------------------------------------------

test('Phase 6: sanitizeCandles validates OHLCV, deduplicates, sorts chronologically, and preserves null volume without fabrication', () => {
  const empty = sanitizeCandles([]);
  assert.equal(empty.candles.length, 0);
  assert.equal(empty.hasVolumeData, false);
  assert.equal(empty.rejectedCount, 0);

  const nonArray = sanitizeCandles(null);
  assert.equal(nonArray.candles.length, 0);

  const dataset = sanitizeCandles([
    // Out-of-order valid candle with positive close and verified volume
    {
      timestamp: '2026-08-04T09:15:00.000Z',
      open: 100,
      high: 112,
      low: 98,
      close: 110,
      volume: 150_000,
    },
    // Earlier valid candle with missing (null) volume — MUST NOT become 0
    {
      timestamp: '2026-08-03T09:15:00.000Z',
      open: 105,
      high: 106,
      low: 99,
      close: 100,
      volume: null,
    },
    // Duplicate timestamp of 2026-08-04
    {
      timestamp: '2026-08-04T09:15:00.000Z',
      open: 100,
      high: 112,
      low: 98,
      close: 110,
      volume: 150_000,
    },
    // Corrupted bar: high < close
    {
      timestamp: '2026-08-05T09:15:00.000Z',
      open: 100,
      high: 101,
      low: 95,
      close: 108,
      volume: 1000,
    },
    // Corrupted bar: non-positive price
    {
      timestamp: '2026-08-06T09:15:00.000Z',
      open: 0,
      high: 10,
      low: 0,
      close: 5,
      volume: 1000,
    },
    // Corrupted bar: negative volume
    {
      timestamp: '2026-08-07T09:15:00.000Z',
      open: 100,
      high: 110,
      low: 95,
      close: 105,
      volume: -50,
    },
  ]);

  assert.equal(dataset.candles.length, 2);
  assert.equal(dataset.rejectedCount, 3);
  assert.equal(dataset.duplicateCount, 1);
  assert.equal(dataset.hasVolumeData, true);
  assert.equal(dataset.missingVolumeCount, 1);
  assert.equal(dataset.candles[0].timestamp, '2026-08-03T09:15:00.000Z');
  assert.equal(dataset.candles[0].volume, null);
  assert.equal(dataset.candles[1].timestamp, '2026-08-04T09:15:00.000Z');
  assert.equal(dataset.candles[1].volume, 150_000);

  // Series builders for all 4 chart types
  const candleSeries = buildCandlestickData(dataset.candles);
  const barSeries = buildBarData(dataset.candles);
  const lineSeries = buildLineData(dataset.candles);
  const areaSeries = buildAreaData(dataset.candles);
  assert.equal(candleSeries.length, 2);
  assert.equal(barSeries[1].high, 112);
  assert.equal(lineSeries[0].value, 100);
  assert.equal(areaSeries[1].value, 110);

  // Volume histogram omits null-volume candle and colors positive/negative consistently
  const volBars = buildVolumeHistogramData(dataset.candles);
  assert.equal(volBars.length, 1);
  assert.equal(volBars[0].value, 150_000);
  assert.equal(volBars[0].color, CHART_COLORS.upVolume);

  const downCandle = makeCandles([120, 110], { volumes: [5000, 8000] });
  const downVol = buildVolumeHistogramData(downCandle);
  assert.equal(downVol[0].color, CHART_COLORS.upVolume); // open===close (120===120)
  assert.equal(downVol[1].color, CHART_COLORS.downVolume); // close 110 < open 120

  // Formatting utilities
  assert.equal(formatVolumeCompact(null), 'Unavailable');
  assert.equal(formatVolumeCompact(-1), 'Unavailable');
  assert.equal(formatVolumeCompact(25_400_000), '2.54 Cr');
  assert.equal(formatVolumeCompact(450_000), '4.50 L');
  assert.equal(formatVolumeCompact(12_500), '12.50 K');
  assert.equal(formatVolumeCompact(420), '420');
  assert.equal(formatChartPrice(null), '—');
  assert.ok(formatChartPrice(3950.5).includes('₹'));
  assert.ok(formatUtcTimeToIst(dataset.candles[0].time, true).includes('IST'));
});

// ---------------------------------------------------------------------------
// 2. Technical Indicators — Known Datasets & Edge Cases
// ---------------------------------------------------------------------------

test('Phase 6: SMA and EMA produce exact mathematical results and handle edge cases', () => {
  const cLinear = makeCandles([10, 20, 30, 40, 50]);
  const sma3 = calculateSMA(cLinear, 3);
  assert.equal(sma3.status, 'ok');
  assert.deepEqual(
    sma3.points.map((p) => p.value),
    [20, 30, 40],
  );
  assert.equal(sma3.latest, 40);

  // Insufficient data
  const smaTooLong = calculateSMA(cLinear, 10);
  assert.equal(smaTooLong.status, 'insufficient_data');
  assert.equal(smaTooLong.points.length, 0);

  // Invalid params
  assert.equal(calculateSMA(cLinear, 0).status, 'invalid_params');
  assert.equal(calculateSMA(cLinear, -5).status, 'invalid_params');
  assert.equal(calculateSMA(cLinear, 2.5).status, 'invalid_params');

  // EMA(3) on [10, 12, 14, 20, 18]: k = 2/(3+1) = 0.5
  // seed SMA(3) = (10+12+14)/3 = 12
  // idx 3: 20*0.5 + 12*0.5 = 16
  // idx 4: 18*0.5 + 16*0.5 = 17
  const cEma = makeCandles([10, 12, 14, 20, 18]);
  const ema3 = calculateEMA(cEma, 3);
  assert.equal(ema3.status, 'ok');
  assert.deepEqual(
    ema3.points.map((p) => p.value),
    [12, 16, 17],
  );
  assert.equal(ema3.latest, 17);

  assert.equal(calculateEMA(cEma, 6).status, 'insufficient_data');
  assert.equal(calculateEMA(cEma, 0).status, 'invalid_params');
});

test('Phase 6: VWAP computes exact typical-price volume weighting, supports IST session reset, and handles missing/zero volume', () => {
  // Two bars on IST Day 1 (2026-08-03 09:15 & 09:30 IST) and one bar on IST Day 2 (2026-08-04 09:15 IST)
  const bars: SanitizedCandle[] = [
    {
      time: Math.floor(Date.parse('2026-08-03T03:45:00.000Z') / 1000) as UTCTimestamp,
      timestamp: '2026-08-03T03:45:00.000Z',
      open: 100,
      high: 105,
      low: 95,
      close: 100, // TP = 100
      volume: 100,
    },
    {
      time: Math.floor(Date.parse('2026-08-03T04:00:00.000Z') / 1000) as UTCTimestamp,
      timestamp: '2026-08-03T04:00:00.000Z',
      open: 100,
      high: 125,
      low: 115,
      close: 120, // TP = 120
      volume: 300,
    },
    {
      time: Math.floor(Date.parse('2026-08-04T03:45:00.000Z') / 1000) as UTCTimestamp,
      timestamp: '2026-08-04T03:45:00.000Z',
      open: 120,
      high: 155,
      low: 145,
      close: 150, // TP = 150
      volume: 100,
    },
  ];

  // Cumulative (non-reset):
  // bar 0: 100*100 / 100 = 100
  // bar 1: (10000 + 36000) / 400 = 115
  // bar 2: (46000 + 15000) / 500 = 122
  const vwapCum = calculateVWAP(bars, { resetByIstSession: false });
  assert.equal(vwapCum.status, 'ok');
  assert.deepEqual(
    vwapCum.points.map((p) => p.value),
    [100, 115, 122],
  );

  // IST session reset: bar 2 resets cleanly to 150
  const vwapSession = calculateVWAP(bars, { resetByIstSession: true });
  assert.equal(vwapSession.status, 'ok');
  assert.deepEqual(
    vwapSession.points.map((p) => p.value),
    [100, 115, 150],
  );

  // Zero volume & missing (null) volume never divide by zero and return unavailable
  const noVolBars = makeCandles([100, 102, 105], { volumes: [null, null, null] });
  const vwapNull = calculateVWAP(noVolBars);
  assert.equal(vwapNull.status, 'unavailable');
  assert.equal(vwapNull.points.length, 0);

  const zeroVolBars = makeCandles([100, 102, 105], { volumes: [0, 0, 0] });
  assert.equal(calculateVWAP(zeroVolBars).status, 'unavailable');
  assert.equal(calculateVWAP([]).status, 'insufficient_data');
});

test('Phase 6: RSI (Wilder) produces exact values and safely handles flat, all-gain, and all-loss series', () => {
  // Known dataset for RSI(3): closes [100, 102, 101, 104, 103]
  // Deltas: +2, -1, +3, -1
  // Seed (first 3 deltas): avgGain = (2+0+3)/3 = 5/3, avgLoss = (0+1+0)/3 = 1/3 => RS = 5 => RSI = 100 - 100/6 = 83.3333
  // Next delta (-1): avgGain = (5/3 * 2 + 0)/3 = 10/9, avgLoss = (1/3 * 2 + 1)/3 = 5/9 => RS = 2 => RSI = 100 - 100/3 = 66.6667
  const rsi3 = calculateRSI(makeCandles([100, 102, 101, 104, 103]), 3);
  assert.equal(rsi3.status, 'ok');
  assert.deepEqual(
    rsi3.points.map((p) => p.value),
    [83.3333, 66.6667],
  );

  // Zero-division protection: flat series -> 50, pure gains -> 100, pure losses -> 0
  const flat = calculateRSI(makeCandles([100, 100, 100, 100, 100]), 3);
  assert.equal(flat.latest, 50);

  const rising = calculateRSI(makeCandles([10, 12, 14, 16, 18]), 3);
  assert.equal(rising.latest, 100);

  const falling = calculateRSI(makeCandles([18, 16, 14, 12, 10]), 3);
  assert.equal(falling.latest, 0);

  assert.equal(calculateRSI(makeCandles([10, 12, 14]), 3).status, 'insufficient_data');
  assert.equal(calculateRSI(makeCandles([10, 12, 14, 16]), 1).status, 'invalid_params');
});

test('Phase 6: MACD and Bollinger Bands produce exact mathematical outputs and reject invalid parameters', () => {
  // MACD(fast=3, slow=5, signal=2) on [10, 12, 14, 16, 18, 20, 22]
  // Linear +2 step series:
  // EMA(3): idx2=12, idx3=14, idx4=16, idx5=18, idx6=20
  // EMA(5): idx4=14, k=2/6=1/3 -> idx5 = 20*(1/3)+14*(2/3) = 16, idx6 = 22*(1/3)+16*(2/3) = 18
  // MACD = EMA3 - EMA5 => idx4=2, idx5=2, idx6=2
  // Signal EMA(2) of [2,2,2] => idx5=2, idx6=2; Histogram = 0
  const macdLinear = calculateMACD(makeCandles([10, 12, 14, 16, 18, 20, 22]), 3, 5, 2);
  assert.equal(macdLinear.status, 'ok');
  assert.equal(macdLinear.points.length, 2);
  assert.equal(macdLinear.latest?.macd, 2);
  assert.equal(macdLinear.latest?.signal, 2);
  assert.equal(macdLinear.latest?.histogram, 0);

  // Invalid MACD parameters (fast >= slow) and insufficient data
  assert.equal(calculateMACD(makeCandles([10, 12, 14, 16, 18, 20]), 12, 12, 9).status, 'invalid_params');
  assert.equal(calculateMACD(makeCandles([10, 12, 14, 16]), 3, 5, 2).status, 'insufficient_data');

  // Bollinger Bands(period=3, stdDev=2) on [10, 20, 30, 20]
  // Window 0 [10,20,30]: mean = 20, variance = (100+0+100)/3 = 66.6666667, std = 8.1649658
  // upper = 36.3299, lower = 3.6701
  const bb = calculateBollingerBands(makeCandles([10, 20, 30, 20]), 3, 2);
  assert.equal(bb.status, 'ok');
  assert.equal(bb.points.length, 2);
  assert.equal(bb.points[0].middle, 20);
  assert.equal(bb.points[0].upper, 36.3299);
  assert.equal(bb.points[0].lower, 3.6701);

  // Zero-variance flat series
  const bbFlat = calculateBollingerBands(makeCandles([50, 50, 50, 50]), 3, 2);
  assert.equal(bbFlat.latest?.upper, 50);
  assert.equal(bbFlat.latest?.lower, 50);
  assert.equal(bbFlat.latest?.bandwidthPct, 0);

  assert.equal(calculateBollingerBands(makeCandles([10, 20]), 3, 2).status, 'insufficient_data');
  assert.equal(calculateBollingerBands(makeCandles([10, 20, 30]), 3, 0).status, 'invalid_params');

  // Workspace indicator bundle computes overlays + hover lookup cleanly
  const longSeries = makeCandles(
    Array.from({ length: 40 }, (_, i) => 100 + i * 1.5 + (i % 3 === 0 ? -1 : 1)),
    { spread: 2 },
  );
  const allEnabled = DEFAULT_INDICATORS.map((cfg) => ({ ...cfg, enabled: true }));
  const bundle = computeWorkspaceIndicators(longSeries, allEnabled, false);
  assert.equal(bundle.summaries.length, 6);
  assert.ok(bundle.summaries.every((s) => s.status === 'ok'));
  const latestValues = bundle.getValuesAtTime(longSeries[longSeries.length - 1].time);
  assert.ok(Object.keys(latestValues).length >= 6);
});

// ---------------------------------------------------------------------------
// 3. Drawing Tools Coordinate Projection, Zoom/Pan & Timeframe Safety
// ---------------------------------------------------------------------------

test('Phase 6: Drawing projection preserves zoom/pan alignment, timeframe snapping, and hit-testing', () => {
  const times = [1000, 2000, 3000, 4000, 5000].map((t) => t as UTCTimestamp);

  // Timeframe snapping (e.g. drawing made on 15m at t=2600 snapped safely on 1D candles)
  assert.equal(resolveNearestTimestamp(2600 as UTCTimestamp, times), 3000);
  assert.equal(resolveNearestTimestamp(2400 as UTCTimestamp, times), 2000);
  assert.equal(resolveNearestTimestamp(500 as UTCTimestamp, times), 1000);
  assert.equal(resolveNearestTimestamp(9999 as UTCTimestamp, times), 5000);
  assert.equal(resolveNearestTimestamp(2000 as UTCTimestamp, []), null);

  const drawings: ChartDrawing[] = [
    createTrendlineDrawing(
      { time: 2000 as UTCTimestamp, price: 100 },
      { time: 4000 as UTCTimestamp, price: 140 },
    ),
    {
      id: 'h_1',
      type: 'horizontal',
      price: 120,
      color: '#F59E0B',
      label: 'Horizontal',
    },
    {
      id: 'sr_1',
      type: 'support_resistance',
      price: 110,
      role: 'support',
      color: '#10B981',
      label: 'Support',
    },
  ];

  // Viewport A (baseline)
  const projA = projectDrawings(
    drawings,
    {
      width: 800,
      height: 400,
      timeToX: (t) => ((Number(t) - 1000) / 4000) * 800,
      priceToY: (p) => 400 - ((p - 80) / 80) * 400,
    },
    times,
  );
  assert.equal(projA.length, 3);
  assert.equal(projA[0].x1, 200);
  assert.equal(projA[0].y1, 300);
  assert.equal(projA[0].x2, 600);
  assert.equal(projA[0].y2, 100);
  assert.equal(projA[1].y1, 200);
  assert.equal(projA[2].dashed, true);

  // Viewport B (panned + zoomed 2x): coordinates shift proportionally while anchored to time/price
  const projB = projectDrawings(
    drawings,
    {
      width: 800,
      height: 400,
      timeToX: (t) => ((Number(t) - 2000) / 2000) * 800,
      priceToY: (p) => 400 - ((p - 100) / 40) * 400,
    },
    times,
  );
  assert.equal(projB[0].x1, 0);
  assert.equal(projB[0].y1, 400);
  assert.equal(projB[0].x2, 800);
  assert.equal(projB[0].y2, 0);

  // Hit-testing accurately selects drawing near pointer and rejects distant clicks
  assert.equal(distancePointToSegment(400, 200, 200, 300, 600, 100), 0);
  assert.equal(findHitDrawingId(400, 202, projA, 8), projA[0].id); // trendline passes through (400, 200)
  assert.equal(findHitDrawingId(100, 203, projA, 8), 'h_1'); // horizontal at y=200
  assert.equal(findHitDrawingId(100, 252, projA, 8), 'sr_1'); // support at y=250
  assert.equal(findHitDrawingId(50, 20, projA, 8), null);
});

// ---------------------------------------------------------------------------
// 4. Backend Provider Adapters: 30m/4h Support, Honest 501, Nullable Volume
// ---------------------------------------------------------------------------

test('Phase 6: Market data adapters enforce honest interval support (30m/4h) and preserve missing volume as null', async () => {
  // Provider response schema preserves null volume for valid candles
  const schemaValid = normalizeAndValidateCandles(
    [
      {
        timestamp: '2026-08-03T09:15:00+05:30',
        open: 3900,
        high: 3940,
        low: 3890,
        close: 3930,
        volume: null,
      },
    ],
    '30m',
  );
  assert.equal(schemaValid.candles.length, 1);
  assert.equal(schemaValid.candles[0].volume, null);

  // Provider response schema strictly rejects corrupted OHLC invariant violations
  assert.throws(
    () =>
      normalizeAndValidateCandles(
        [
          {
            timestamp: '2026-08-03T09:45:00+05:30',
            open: 3930,
            high: 3900, // invalid: high < open
            low: 3880,
            close: 3895,
            volume: 1000,
          },
        ],
        '30m',
      ),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'INVALID_RESPONSE',
  );

  // TwelveData adapter supports 30m and 4h, preserves null volume
  let capturedTdUrl = '';
  const td = new TwelveDataMarketDataProvider({
    apiKey: 'td_phase6_key',
    timeoutMs: 2000,
    rateLimitPerMinute: 60,
    rateLimiter: new ProviderRateLimiter(),
    fetchImpl: async (url) => {
      capturedTdUrl = url;
      return jsonResponse({
        status: 'ok',
        values: [
          {
            datetime: '2026-08-03 13:15:00',
            open: '3910',
            high: '3950',
            low: '3905',
            close: '3945',
            // volume omitted -> must remain null
          },
        ],
      });
    },
  });
  assert.ok(td.getCapabilities().supportedIntervals?.includes('30m'));
  assert.ok(td.getCapabilities().supportedIntervals?.includes('4h'));
  const tdHist = await td.getHistoricalCandles('NSE', 'TCS', '4h', 20);
  assert.ok(capturedTdUrl.includes('interval=4h'));
  assert.equal(tdHist.candles[0].volume, null);

  // Kite adapter supports 30m but honestly rejects 4h with CAPABILITY_NOT_SUPPORTED
  const kite = new KiteConnectMarketDataProvider({
    apiKey: 'kite_key',
    apiSecret: 'kite_secret',
    accessToken: 'kite_token',
    timeoutMs: 2000,
    rateLimitPerMinute: 60,
    rateLimiter: new ProviderRateLimiter(),
    fetchImpl: async (url) => {
      if (url.endsWith('/instruments') || url.endsWith('/instruments/NSE')) {
        return new Response(
          'instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange\n' +
            '2953217,11536,TCS,"TATA CONSULTANCY SERV LT",0,,,0.05,1,EQ,NSE,NSE\n',
          { status: 200 },
        );
      }
      return jsonResponse({
        status: 'success',
        data: {
          candles: [['2026-08-03T09:15:00+0530', 3900, 3930, 3890, 3925, null]],
        },
      });
    },
  });
  assert.equal(kite.getCapabilities().supportedIntervals?.includes('30m'), true);
  assert.equal(kite.getCapabilities().supportedIntervals?.includes('4h'), false);
  const kite30m = await kite.getHistoricalCandles('NSE', 'TCS', '30m', 10);
  assert.equal(kite30m.candles[0].volume, null);
  await assert.rejects(
    () => kite.getHistoricalCandles('NSE', 'TCS', '4h', 10),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'CAPABILITY_NOT_SUPPORTED',
  );

  // Upstox v2 adapter supports native 30m / 1D / 1W / 1M / 1m and honestly rejects 5m / 4h
  const upstox = new UpstoxV2MarketDataProvider({
    apiKey: 'upstox_key',
    accessToken: 'upstox_token',
    timeoutMs: 2000,
    rateLimitPerMinute: 60,
    rateLimiter: new ProviderRateLimiter(),
    fetchImpl: async () => jsonResponse({ status: 'success', data: { candles: [] } }),
  });
  assert.equal(upstox.getCapabilities().supportedIntervals?.includes('30m'), true);
  assert.equal(upstox.getCapabilities().supportedIntervals?.includes('5m'), false);
  assert.equal(upstox.getCapabilities().supportedIntervals?.includes('4h'), false);
  await assert.rejects(
    () => upstox.getHistoricalCandles('NSE', 'TCS', '5m', 10),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'CAPABILITY_NOT_SUPPORTED',
  );
  await assert.rejects(
    () => upstox.getHistoricalCandles('NSE', 'TCS', '4h', 10),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'CAPABILITY_NOT_SUPPORTED',
  );
});

// ---------------------------------------------------------------------------
// 5. Entitlement Helper + Full HTTP Integration Tests
// ---------------------------------------------------------------------------

test('Phase 6: resolveChartEntitlements enforces server tier, ignores preview illusions, and intersects provider intervals', () => {
  assert.equal(CHART_TIMEFRAMES.length, 9);

  // Guest / Free user
  const freeEnt = resolveChartEntitlements({
    authenticatedUserTier: null,
    providerSupportedIntervals: ['1m', '30m', '1D', '1W', '1M'],
  });
  assert.equal(freeEnt.isServerVerifiedPaid, false);
  assert.equal(freeEnt.allowedTimeframes.includes('1m'), false);
  assert.equal(freeEnt.allowedTimeframes.includes('5m'), false);
  assert.equal(freeEnt.allowedTimeframes.includes('30m'), true);
  assert.equal(freeEnt.allowedChartTypes.includes('candlestick'), true);
  assert.equal(freeEnt.allowedChartTypes.includes('bar'), false);

  // Paid user with Upstox-like subset: 1m allowed, 4h NOT unlocked because provider lacks it
  const paidSubset = resolveChartEntitlements({
    authenticatedUserTier: 'PAID',
    providerSupportedIntervals: ['1m', '30m', '1D', '1W', '1M'],
  });
  assert.equal(paidSubset.isServerVerifiedPaid, true);
  assert.equal(paidSubset.allowedTimeframes.includes('1m'), true);
  assert.equal(paidSubset.allowedTimeframes.includes('4h'), false);
  assert.equal(paidSubset.allowedChartTypes.includes('bar'), true);
  assert.equal(paidSubset.allowedIndicatorKinds.includes('MACD'), true);
});

test('Phase 6 HTTP Integration: Unconfigured state, server-enforced 1m Paid gate, provider capability 501, anti-spoofing, search & watchlist CRUD', async () => {
  const store = new InMemoryRelationalStore();
  let returnStaleHistory = false;

  const partialIntervalProvider: MarketDataProvider = {
    getCapabilities: () => ({
      providerId: 'twelvedata-delayed',
      displayName: 'Phase 6 Verified Test Provider',
      supportedExchanges: ['NSE', 'BSE'],
      supportedModes: ['DELAYED', 'HISTORICAL'],
      requiresPaidLicenseForLive: true,
      commercialRedistributionAllowed: false,
      isConfigured: true,
      supportsQuotes: true,
      supportsHistorical: true,
      supportedIntervals: ['1m', '5m', '15m', '30m', '1h', '1D', '1W', '1M'], // 4h intentionally unsupported
      supportsIndices: true,
      supportsInstruments: true,
      supportsNews: false,
      rateLimitPerMinute: 60,
      notes: 'Phase 6 integration test provider.',
    }),
    async getIndices() {
      return [];
    },
    async getQuote(exchange, symbol) {
      if (symbol === 'INVALID_XYZ') {
        throw new MarketProviderError('SYMBOL_NOT_FOUND', `Symbol ${exchange}:${symbol} not found`, 404);
      }
      const asOf = new Date().toISOString();
      return {
        instrumentId: `${exchange}:${symbol}`,
        symbol,
        exchange,
        companyName: symbol === 'TCS' ? 'Tata Consultancy Services Ltd' : 'Reliance Industries Ltd',
        instrumentType: 'EQUITY',
        lastPrice: symbol === 'TCS' ? 3950 : 2920,
        previousClose: symbol === 'TCS' ? 3900 : 2900,
        change: symbol === 'TCS' ? 50 : 20,
        changePercent: symbol === 'TCS' ? 1.28 : 0.69,
        open: symbol === 'TCS' ? 3910 : 2905,
        high: symbol === 'TCS' ? 3965 : 2935,
        low: symbol === 'TCS' ? 3895 : 2890,
        volume: 1_240_000,
        currency: 'INR',
        freshness: 'DELAYED',
        isCached: false,
        cachedAt: null,
        provenance: buildProvenance({
          sourceId: 'twelvedata-delayed',
          sourceName: 'Verified Delayed Feed',
          feedMode: 'DELAYED',
          isLive: false,
          isDelayed: true,
          delayMinutes: 15,
          exchangeTimestamp: asOf,
          disclaimer: 'Delayed NSE/BSE equity quote feed.',
        }),
      };
    },
    async getBatchQuotes(requests) {
      const items = [];
      for (const req of requests) {
        try {
          items.push(await this.getQuote(req.exchange, req.symbol));
        } catch {
          // Omit unavailable quote
        }
      }
      return items;
    },
    async searchInstruments({ query = '', exchange = 'ALL', page = 1, limit = 20 }) {
      const prov = buildProvenance({
        sourceId: 'twelvedata-delayed',
        sourceName: 'Verified Delayed Feed',
        feedMode: 'HISTORICAL',
        isLive: false,
        isDelayed: false,
        delayMinutes: null,
        exchangeTimestamp: new Date().toISOString(),
        disclaimer: 'Instrument directory test feed.',
      });
      const catalog = [
        {
          instrumentId: 'NSE:TCS',
          symbol: 'TCS',
          exchange: 'NSE' as const,
          companyName: 'Tata Consultancy Services Ltd',
          instrumentType: 'EQUITY' as const,
          isin: 'INE467B01029',
          exchangeToken: null,
          tradingStatus: 'ACTIVE',
          sector: 'IT Services',
          directoryUpdatedAt: prov.marketTimestamp,
          provenance: prov,
        },
        {
          instrumentId: 'BSE:532540',
          symbol: '532540',
          exchange: 'BSE' as const,
          companyName: 'Tata Consultancy Services Ltd',
          instrumentType: 'EQUITY' as const,
          isin: 'INE467B01029',
          exchangeToken: null,
          tradingStatus: 'ACTIVE',
          sector: 'IT Services',
          directoryUpdatedAt: prov.marketTimestamp,
          provenance: prov,
        },
      ];
      const q = query.trim().toLowerCase();
      const filtered = catalog.filter(
        (item) =>
          (exchange === 'ALL' || item.exchange === exchange) &&
          (!q || item.symbol.toLowerCase().includes(q) || item.companyName.toLowerCase().includes(q)),
      );
      const start = (page - 1) * limit;
      const items = filtered.slice(start, start + limit);
      return {
        items,
        total: filtered.length,
        page,
        limit,
        hasMore: start + items.length < filtered.length,
        isCached: false,
        provenance: prov,
      };
    },
    async getInstrument(exchange, symbol) {
      const search = await partialIntervalProvider.searchInstruments!({
        query: symbol,
        exchange,
        page: 1,
        limit: 10,
      });
      const exact = search.items.find((i) => i.exchange === exchange && i.symbol === symbol);
      if (!exact) throw new MarketProviderError('SYMBOL_NOT_FOUND', 'Not found.', 404);
      return exact;
    },
    async getHistoricalCandles(exchange, symbol, interval, limit) {
      const asOf = returnStaleHistory
        ? '2025-01-01T09:15:00.000Z'
        : new Date().toISOString();
      return {
        instrumentId: `${exchange}:${symbol}`,
        symbol,
        exchange,
        interval,
        currency: 'INR',
        candles: [
          {
            timestamp: '2026-08-01T09:15:00.000Z',
            open: 3880,
            high: 3920,
            low: 3870,
            close: 3910,
            volume: null, // explicitly missing volume preserved
          },
          {
            timestamp: '2026-08-03T09:15:00.000Z',
            open: 3910,
            high: 3960,
            low: 3900,
            close: 3950,
            volume: 210_000,
          },
        ].slice(-limit),
        freshness: returnStaleHistory ? 'STALE' : 'DELAYED',
        isCached: false,
        cachedAt: null,
        duplicateCountRemoved: 0,
        missingIntervalsNote: null,
        provenance: buildProvenance({
          sourceId: 'twelvedata-delayed',
          sourceName: 'Verified Delayed Feed',
          feedMode: 'DELAYED',
          isLive: false,
          isDelayed: true,
          delayMinutes: 15,
          exchangeTimestamp: asOf,
          disclaimer: 'Delayed historical OHLCV feed.',
        }),
      };
    },
    async healthCheck() {
      return {
        providerId: 'twelvedata-delayed',
        configured: true,
        operational: true,
        feedMode: 'DELAYED',
        checkedAt: new Date().toISOString(),
        message: 'Ready',
      };
    },
  };

  const env = loadEnvConfig({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'phase6-test-access-secret-32-chars-ok',
    JWT_REFRESH_SECRET: 'phase6-test-refresh-secret-32-chars-ok',
    MARKET_DATA_PROVIDER: 'twelvedata-delayed',
    MARKET_DATA_ALLOWED_MODES: 'DELAYED,HISTORICAL',
  });

  const ctx = createBackendApp(env, {
    repository: store,
    extraMarketProviders: [partialIntervalProvider],
  });

  const server = http.createServer(ctx.app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}/api/v1`;

    // 1) 30m supported interval returns 200 with preserved null volume and DELAYED provenance
    const res30m = await fetch(`${base}/market/history/NSE/TCS?interval=30m&limit=10`);
    assert.equal(res30m.status, 200);
    const json30m = await res30m.json();
    assert.equal(json30m.data.series.interval, '30m');
    assert.equal(json30m.data.series.candles[0].volume, null);
    assert.equal(json30m.data.series.candles[1].volume, 210_000);
    assert.equal(json30m.data.series.provenance.feedMode, 'DELAYED');
    assert.equal(json30m.data.series.provenance.isLive, false);

    // 2) Stale history response propagates STALE freshness honestly
    returnStaleHistory = true;
    const resStale = await fetch(`${base}/market/history/NSE/TCS?interval=1D&limit=10&refresh=true`);
    assert.equal(resStale.status, 200);
    const jsonStale = await resStale.json();
    assert.equal(jsonStale.data.series.freshness, 'STALE');
    returnStaleHistory = false;

    // 3) Guest / spoofed preview headers CANNOT bypass 1m Paid gate
    const spoofed1m = await fetch(`${base}/market/history/NSE/TCS?interval=1m&limit=10`, {
      headers: {
        'X-Preview-Tier': 'PAID',
        'X-Subscription-Tier': 'PAID',
      },
    });
    assert.equal(spoofed1m.status, 403);
    assert.equal((await spoofed1m.json()).error.code, 'SUBSCRIPTION_TIER_REQUIRED');

    // 4) Register Free user, confirm 1m still 403, then upgrade to Paid
    const reg = await (
      await fetch(`${base}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Phase Six Analyst',
          email: 'analyst.six@example.com',
          password: 'TradeSmart!2026#Safe',
          acceptedTerms: true,
        }),
      })
    ).json();
    const freeToken = reg.data.accessToken as string;
    const userId = reg.data.user.id as string;

    const free1m = await fetch(`${base}/market/history/NSE/TCS?interval=1m&limit=10`, {
      headers: { Authorization: `Bearer ${freeToken}` },
    });
    assert.equal(free1m.status, 403);

    await store.upsertUserSubscription(userId, {
      tier: 'PAID',
      planCode: 'tradesmart-pro',
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      expiresAt: null,
    });
    const loginPaid = await (
      await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'analyst.six@example.com',
          password: 'TradeSmart!2026#Safe',
        }),
      })
    ).json();
    const paidToken = loginPaid.data.accessToken as string;

    // Paid user unlocks 1m when provider supports it
    const paid1m = await fetch(`${base}/market/history/NSE/TCS?interval=1m&limit=10`, {
      headers: { Authorization: `Bearer ${paidToken}` },
    });
    assert.equal(paid1m.status, 200);

    // Paid user STILL gets 501 CAPABILITY_NOT_SUPPORTED on 4h because provider does not support 4h
    const paid4h = await fetch(`${base}/market/history/NSE/TCS?interval=4h&limit=10`, {
      headers: { Authorization: `Bearer ${paidToken}` },
    });
    assert.equal(paid4h.status, 501);
    assert.equal((await paid4h.json()).error.code, 'CAPABILITY_NOT_SUPPORTED');

    // 5) Instrument search & exchange filtering + invalid symbol handling
    const searchBse = await (
      await fetch(`${base}/instruments/search?q=Tata&exchange=BSE`)
    ).json();
    assert.equal(searchBse.data.items.length, 1);
    assert.equal(searchBse.data.items[0].exchange, 'BSE');

    const invalidQuote = await fetch(`${base}/market/quotes/NSE/INVALID_XYZ`);
    assert.equal(invalidQuote.status, 404);

    // 6) Watchlist add, duplicate prevention, and removal
    const wlRes = await (
      await fetch(`${base}/watchlists`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paidToken}` },
        body: JSON.stringify({ name: 'Chart Workspace List' }),
      })
    ).json();
    const wlId = wlRes.data.watchlist.id as string;

    const add1 = await fetch(`${base}/watchlists/${wlId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paidToken}` },
      body: JSON.stringify({ exchange: 'NSE', symbol: 'TCS' }),
    });
    assert.equal(add1.status, 201);
    const add1Json = await add1.json();
    const itemId = add1Json.data.item.id as string;

    // Duplicate add must be rejected cleanly (409)
    const addDup = await fetch(`${base}/watchlists/${wlId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paidToken}` },
      body: JSON.stringify({ exchange: 'NSE', symbol: 'TCS' }),
    });
    assert.equal(addDup.status, 409);

    // Remove watchlist item cleanly
    const delRes = await fetch(`${base}/watchlists/${wlId}/items/${itemId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${paidToken}` },
    });
    assert.equal(delRes.status, 200);

    // 7) Provider status exposes supportedIntervals; unconfigured provider returns 503
    const statusJson = await (await fetch(`${base}/market/providers/status`)).json();
    const activeProv = statusJson.data.providers.find(
      (p: { providerId: string }) => p.providerId === 'twelvedata-delayed',
    );
    assert.ok(activeProv.supportedIntervals.includes('30m'));
    assert.equal(activeProv.supportedIntervals.includes('4h'), false);

    ctx.marketRegistry.setActiveProviderId('unconfigured');
    const unconfHist = await fetch(`${base}/market/history/NSE/TCS?interval=1D&refresh=true`);
    assert.equal(unconfHist.status, 503);
    assert.equal((await unconfHist.json()).error.code, 'PROVIDER_NOT_CONFIGURED');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
