import assert from 'node:assert/strict';
import test from 'node:test';

import { getAngelOneChartBucket } from '../../src/utils/angelone-chart-buckets';

const ist = (value: string) => Date.parse(`${value}+05:30`);

test('Angel One daily candle bucket matches the historical 00:00 IST date key', () => {
  const timestamp = ist('2026-12-17T11:42:19');
  assert.equal(
    getAngelOneChartBucket(timestamp, '1D'),
    '2026-12-16T18:30:00.000Z', // 2026-12-17 00:00 IST
  );
});

test('Angel One 30-minute candles align to 09:15 IST, not midnight', () => {
  const timestamp = ist('2026-12-17T10:02:10');
  assert.equal(
    getAngelOneChartBucket(timestamp, '30m'),
    '2026-12-17T04:15:00.000Z', // 09:45 IST
  );
});

test('Angel One 1-hour candles align to the 09:15 IST session open', () => {
  const timestamp = ist('2026-12-17T10:02:10');
  assert.equal(
    getAngelOneChartBucket(timestamp, '1h'),
    '2026-12-17T03:45:00.000Z', // 09:15 IST
  );
});

test('Angel One minute candles are rounded from session open', () => {
  const timestamp = ist('2026-12-17T09:16:59');
  assert.equal(
    getAngelOneChartBucket(timestamp, '1m'),
    '2026-12-17T03:46:00.000Z', // 09:16 IST
  );
});

test('pre-open ticks and unsupported intervals do not produce candles', () => {
  assert.equal(getAngelOneChartBucket(ist('2026-12-17T09:14:59'), '1D'), null);
  assert.equal(getAngelOneChartBucket(ist('2026-12-17T15:30:01'), '1D'), null);
  assert.equal(
    getAngelOneChartBucket(ist('2026-12-17T15:30:00'), '1m'),
    '2026-12-17T09:59:00.000Z', // final tradable minute starts at 15:29 IST
  );
  assert.equal(getAngelOneChartBucket(ist('2026-12-17T10:00:00'), '4h'), null);
  assert.equal(getAngelOneChartBucket(Number.NaN, '1m'), null);
});

test('Angel One timestamps in seconds and milliseconds produce the same bucket', () => {
  const timestampMs = ist('2026-12-17T10:02:10');
  assert.equal(
    getAngelOneChartBucket(timestampMs, '15m'),
    getAngelOneChartBucket(timestampMs / 1000, '15m'),
  );
});
