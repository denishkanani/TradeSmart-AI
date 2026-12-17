import assert from 'node:assert/strict';
import test from 'node:test';

import type { NormalizedMarketQuoteDto } from '../../src/types/foundation';
import { applyAngelOneLiveQuoteTick } from '../../src/utils/angelone-live-quote';

const quoteFixture = (
  overrides: Partial<NormalizedMarketQuoteDto> = {},
): NormalizedMarketQuoteDto => ({
  exchange: 'NSE',
  symbol: 'RELIANCE',
  companyName: 'Reliance Industries Limited',
  instrumentType: 'EQUITY',
  currency: 'INR',
  lastPrice: 100,
  previousClose: 95,
  change: 5,
  changePercent: (5 / 95) * 100,
  open: 96,
  high: 101,
  low: 94,
  volume: 1000,
  freshness: 'DELAYED',
  isCached: false,
  cachedAt: null,
  provenance: {
    sourceId: 'ANGEL_ONE',
    sourceName: 'Angel One REST Quote',
    feedMode: 'DELAYED',
    isLive: false,
    isDelayed: true,
    delayMinutes: null,
    marketTimestamp: '2026-12-17T03:45:00.000Z',
    fetchedAt: '2026-12-17T03:45:01.000Z',
    receivedAt: '2026-12-17T03:45:01.000Z',
    timezone: 'Asia/Kolkata',
    disclaimer: 'REST snapshot; not an execution quote.',
  },
  ...overrides,
});

const tickFixture = (overrides: Partial<{
  exchange: 'NSE' | 'BSE';
  symbol: string;
  lastPrice: number;
  exchangeTimestamp: string;
  receivedAt: string;
}> = {}) => ({
  exchange: 'NSE' as const,
  symbol: 'RELIANCE-EQ',
  lastPrice: 110,
  exchangeTimestamp: '2026-12-17T04:00:00.000Z',
  receivedAt: '2026-12-17T04:00:00.050Z',
  ...overrides,
});

test('live Angel One tick updates matching quote price, daily move and provenance', () => {
  const updated = applyAngelOneLiveQuoteTick(quoteFixture(), tickFixture());
  assert.ok(updated);
  assert.equal(updated.lastPrice, 110);
  assert.equal(updated.previousClose, 95);
  assert.equal(updated.change, 15);
  assert.equal(updated.changePercent, (15 / 95) * 100);
  assert.equal(updated.freshness, 'FRESH');
  assert.equal(updated.provenance.feedMode, 'LIVE');
  assert.equal(updated.provenance.isLive, true);
  assert.equal(updated.provenance.isDelayed, false);
  assert.equal(updated.provenance.exchangeTimestamp, tickFixture().exchangeTimestamp);
});

test('live tick symbol normalization accepts the canonical -EQ suffix', () => {
  const updated = applyAngelOneLiveQuoteTick(
    quoteFixture({ symbol: 'RELIANCE-EQ' }),
    tickFixture({ symbol: 'RELIANCE' }),
  );
  assert.equal(updated?.lastPrice, 110);
});

test('live tick for another exchange or symbol cannot overwrite the selected quote', () => {
  const original = quoteFixture();
  assert.equal(
    applyAngelOneLiveQuoteTick(original, tickFixture({ symbol: 'TCS' })),
    original,
  );
  assert.equal(
    applyAngelOneLiveQuoteTick(original, tickFixture({ exchange: 'BSE' })),
    original,
  );
});

test('missing previous close remains unavailable rather than fabricating change', () => {
  const updated = applyAngelOneLiveQuoteTick(
    quoteFixture({ previousClose: null, change: null, changePercent: null }),
    tickFixture(),
  );
  assert.equal(updated?.lastPrice, 110);
  assert.equal(updated?.change, null);
  assert.equal(updated?.changePercent, null);
});

test('live tick can create a real tick-only quote before the REST quote arrives', () => {
  const updated = applyAngelOneLiveQuoteTick(null, tickFixture());
  assert.ok(updated);
  assert.equal(updated.lastPrice, 110);
  assert.equal(updated.previousClose, null);
  assert.equal(updated.change, null);
  assert.equal(updated.changePercent, null);
  assert.equal(updated.provenance.feedMode, 'LIVE');
});

test('invalid live tick leaves quote unchanged', () => {
  const original = quoteFixture();
  assert.equal(
    applyAngelOneLiveQuoteTick(original, tickFixture({ lastPrice: Number.NaN })),
    original,
  );
  assert.equal(
    applyAngelOneLiveQuoteTick(original, tickFixture({ exchangeTimestamp: 'invalid' })),
    original,
  );
  assert.equal(
    applyAngelOneLiveQuoteTick(original, tickFixture({ receivedAt: 'invalid' })),
    original,
  );
  assert.equal(applyAngelOneLiveQuoteTick(null, tickFixture({ lastPrice: 0 })), null);
});
