import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEnvConfig } from '../../backend/config/env';
import { assertProvenanceIntegrity, MarketProviderError } from '../../backend/providers/market_data/base.provider';
import { MarketDataProviderRegistry } from '../../backend/providers/market_data/provider.registry';

test('assertProvenanceIntegrity blocks mock or delayed data from claiming isLive=true', () => {
  assert.throws(
    () =>
      assertProvenanceIntegrity({
        sourceId: 'fake-live',
        sourceName: 'Fake Live',
        feedMode: 'MOCK',
        isLive: true,
        isDelayed: false,
        delayMinutes: null,
        marketTimestamp: '2026-01-01T09:15:00.000Z',
        fetchedAt: '2026-01-01T09:15:01.000Z',
        disclaimer: 'Test provenance check.',
      }),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'PROVENANCE_VIOLATION',
  );

  assert.throws(
    () =>
      assertProvenanceIntegrity({
        sourceId: 'delayed-feed',
        sourceName: 'Delayed Feed',
        feedMode: 'DELAYED',
        isLive: false,
        isDelayed: true,
        delayMinutes: 0,
        marketTimestamp: '2026-01-01T09:15:00.000Z',
        fetchedAt: '2026-01-01T09:30:01.000Z',
        disclaimer: 'Delayed by 15 minutes.',
      }),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'PROVENANCE_VIOLATION',
  );
});

test('MarketDataProviderRegistry returns strictly tagged MOCK fixtures and rejects unconfigured live brokers', async () => {
  const env = loadEnvConfig({
    NODE_ENV: 'test',
    MARKET_DATA_ACTIVE_PROVIDER: 'mock-deterministic',
    MARKET_DATA_ALLOWED_MODES: 'MOCK,HISTORICAL',
  });
  const registry = new MarketDataProviderRegistry(env);

  const quote = await registry.getQuote('NSE', 'TCS');
  assert.equal(quote.exchange, 'NSE');
  assert.equal(quote.symbol, 'TCS');
  assert.equal(quote.currency, 'INR');
  assert.equal(quote.provenance.feedMode, 'MOCK');
  assert.equal(quote.provenance.isLive, false);

  await assert.rejects(
    () => registry.getQuote('NSE', 'TCS', 'kite-connect'),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'PROVIDER_NOT_CONFIGURED',
  );
});

test('MarketDataProviderRegistry blocks disallowed feed modes even if provider succeeds', async () => {
  const env = loadEnvConfig({
    NODE_ENV: 'test',
    MARKET_DATA_ACTIVE_PROVIDER: 'mock-deterministic',
    MARKET_DATA_ALLOWED_MODES: 'HISTORICAL', // Disallow MOCK
  });
  const registry = new MarketDataProviderRegistry(env);

  await assert.rejects(
    () => registry.getQuote('NSE', 'NIFTY50'),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'MODE_NOT_ALLOWED',
  );
});
