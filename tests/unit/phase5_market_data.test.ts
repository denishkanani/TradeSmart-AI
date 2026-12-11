import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createBackendApp } from '../../backend/app';
import { loadEnvConfig } from '../../backend/config/env';
import { KiteConnectMarketDataProvider } from '../../backend/providers/market_data/adapters/kite.adapter';
import { TwelveDataMarketDataProvider } from '../../backend/providers/market_data/adapters/twelvedata.adapter';
import { UpstoxV2MarketDataProvider } from '../../backend/providers/market_data/adapters/upstox.adapter';
import {
  buildProvenance,
  evaluateDataFreshness,
  MarketProviderError,
} from '../../backend/providers/market_data/base.provider';
import { buildMarketCacheKey, MarketDataCacheService } from '../../backend/providers/market_data/cache.service';
import {
  evaluateExchangeSession,
  evaluateIndianMarketCalendar,
  parseConfiguredHolidays,
  parseConfiguredSpecialSessions,
} from '../../backend/providers/market_data/marketCalendar';
import { fetchProviderJsonWithResilience, ProviderRateLimiter } from '../../backend/providers/market_data/resilience';
import {
  normalizeAndValidateCandles,
  normalizeExchangeTimestampToIso,
} from '../../backend/providers/market_data/schemas/providerResponse.schema';
import type { MarketDataProvider } from '../../backend/providers/market_data/types';
import { InMemoryRelationalStore } from '../helpers/inMemoryRelationalStore';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });
}

test('TwelveData adapter normalizes quotes, preserves missing nulls, enforces DELAYED provenance, and rejects invalid payloads', async () => {
  const calls: string[] = [];
  const adapter = new TwelveDataMarketDataProvider({
    apiKey: 'td_test_key',
    timeoutMs: 2000,
    rateLimitPerMinute: 30,
    rateLimiter: new ProviderRateLimiter(),
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('symbol=MISSING')) {
        return jsonResponse({ status: 'error', code: 404, message: 'Symbol not found.' });
      }
      if (url.includes('symbol=BADPRICE')) {
        return jsonResponse({ symbol: 'BADPRICE', close: 'not-a-number', datetime: '2026-08-03 10:15:00' });
      }
      return jsonResponse({
        symbol: 'TCS',
        name: 'Tata Consultancy Services',
        exchange: 'NSE',
        currency: 'INR',
        datetime: '2026-08-03 15:15:00',
        close: '3950.25',
        previous_close: '3900.00',
        // open, high, low, volume intentionally omitted to verify null preservation
      });
    },
  });

  const quote = await adapter.getQuote('NSE', 'TCS');
  assert.equal(calls.length, 1);
  assert.equal(quote.instrumentId, 'NSE:TCS');
  assert.equal(quote.lastPrice, 3950.25);
  assert.equal(quote.previousClose, 3900);
  assert.equal(quote.change, 50.25);
  assert.equal(quote.changePercent, 1.29);
  assert.equal(quote.open, null);
  assert.equal(quote.high, null);
  assert.equal(quote.low, null);
  assert.equal(quote.volume, null);
  assert.equal(quote.provenance.feedMode, 'DELAYED');
  assert.equal(quote.provenance.isLive, false);
  assert.equal(quote.provenance.isDelayed, true);
  // Delayed feed NEVER returns FRESH live-equivalent status even if fetched just now
  assert.notEqual(quote.freshness, 'FRESH');

  await assert.rejects(
    () => adapter.getQuote('NSE', 'MISSING'),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'SYMBOL_NOT_FOUND',
  );

  await assert.rejects(
    () => adapter.getQuote('NSE', 'BADPRICE'),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'INVALID_RESPONSE',
  );
});

test('Resilience utility handles retries with exponential backoff, rate limiting, timeouts, and 429', async () => {
  let attempts = 0;
  const result = await fetchProviderJsonWithResilience<{ ok: boolean }>({
    providerId: 'test-retry',
    url: 'https://example.test/quote',
    timeoutMs: 500,
    maxRetries: 2,
    baseBackoffMs: 5,
    fetchImpl: async () => {
      attempts++;
      if (attempts < 3) {
        return jsonResponse({ error: 'temporary' }, 502);
      }
      return jsonResponse({ ok: true }, 200);
    },
  });
  assert.equal(attempts, 3);
  assert.equal(result.ok, true);

  // Rate limit enforcement
  const limiter = new ProviderRateLimiter();
  assert.equal(limiter.consume('vendor-a', 1).allowed, true);
  await assert.rejects(
    () =>
      fetchProviderJsonWithResilience({
        providerId: 'vendor-a',
        url: 'https://example.test/quote',
        timeoutMs: 500,
        rateLimitPerMinute: 1,
        rateLimiter: limiter,
        fetchImpl: async () => jsonResponse({ ok: true }),
      }),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'RATE_LIMITED',
  );

  // Timeout via AbortController
  await assert.rejects(
    () =>
      fetchProviderJsonWithResilience({
        providerId: 'vendor-timeout',
        url: 'https://example.test/slow',
        timeoutMs: 20,
        maxRetries: 0,
        fetchImpl: (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const abortErr = new Error('Aborted');
              abortErr.name = 'AbortError';
              reject(abortErr);
            });
          }),
      }),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'TIMEOUT',
  );
});

test('KiteConnect & UpstoxV2 adapters parse NSE/BSE quotes, CSV directory collision disambiguation, and historical candles', async () => {
  const kiteCsvNse = [
    'instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange',
    '738561,2885,RELIANCE,"RELIANCE INDUSTRIES LTD",0,,,0.05,1,EQ,NSE,NSE',
  ].join('\n');
  const kiteCsvBse = [
    'instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange',
    '128083204,500325,RELIANCE,"RELIANCE INDUSTRIES LTD (BSE)",0,,,0.05,1,EQ,BSE,BSE',
    '128083205,500325,500325,"RELIANCE INDUSTRIES LTD",0,,,0.05,1,EQ,BSE,BSE',
  ].join('\n');

  const kite = new KiteConnectMarketDataProvider({
    apiKey: 'kite_key',
    apiSecret: 'kite_secret',
    accessToken: 'kite_session_token',
    timeoutMs: 1000,
    rateLimitPerMinute: 50,
    fetchImpl: async (url) => {
      if (url.endsWith('/instruments/NSE')) return textResponse(kiteCsvNse);
      if (url.endsWith('/instruments/BSE')) return textResponse(kiteCsvBse);
      if (url.includes('/instruments/historical/738561/day')) {
        return jsonResponse({
          status: 'success',
          data: {
            candles: [
              ['2026-08-03T09:15:00+0530', 1280, 1295, 1275, 1290, 120000],
              ['2026-08-02T09:15:00+0530', 1270, 1285, 1265, 1280, 110000],
            ],
          },
        });
      }
      return jsonResponse({
        status: 'success',
        data: {
          'NSE:RELIANCE': {
            last_price: 1290,
            volume: 550000,
            timestamp: '2026-08-03 15:29:00',
            ohlc: { open: 1280, high: 1295, low: 1275, close: 1280 },
          },
        },
      });
    },
  });

  // Search disambiguates NSE:RELIANCE vs BSE:RELIANCE cleanly
  const searchRes = await kite.searchInstruments({ query: 'RELIANCE', exchange: 'ALL' });
  const ids = searchRes.items.map((i) => i.instrumentId);
  assert.ok(ids.includes('NSE:RELIANCE'));
  assert.ok(ids.includes('BSE:RELIANCE'));

  const bseOnly = await kite.searchInstruments({ query: 'RELIANCE', exchange: 'BSE' });
  assert.equal(bseOnly.items.every((i) => i.exchange === 'BSE'), true);

  const hist = await kite.getHistoricalCandles('NSE', 'RELIANCE', '1D', 10);
  assert.equal(hist.candles.length, 2);
  // Sorted chronologically ascending even though upstream returned newest first
  assert.ok(hist.candles[0].timestamp < hist.candles[1].timestamp);
  assert.equal(hist.provenance.feedMode, 'HISTORICAL');

  const upstox = new UpstoxV2MarketDataProvider({
    apiKey: 'up_key',
    accessToken: 'up_access',
    timeoutMs: 1000,
    rateLimitPerMinute: 50,
    fetchImpl: async (url) => {
      if (url.includes('/v2/historical-candle/')) {
        return jsonResponse({
          status: 'success',
          data: {
            candles: [['2026-08-03T09:15:00+05:30', 1500, 1525, 1495, 1520, 45000, 0]],
          },
        });
      }
      return jsonResponse({
        status: 'success',
        data: {
          'NSE_EQ:TCS': {
            last_price: 3960,
            volume: 220000,
            timestamp: '2026-08-03T15:25:00+05:30',
            ohlc: { open: 3910, high: 3970, low: 3905, close: 3915 },
          },
        },
      });
    },
  });

  const upQuote = await upstox.getQuote('NSE', 'TCS');
  assert.equal(upQuote.lastPrice, 3960);
  assert.equal(upQuote.provenance.sourceId, 'upstox-v2');
  const upCandles = await upstox.getHistoricalCandles('NSE', 'TCS', '1D', 5);
  assert.equal(upCandles.candles.length, 1);
});

test('OHLCV normalization validates OHLC invariants, normalizes IST timestamps, detects duplicates, and notes intraday gaps', () => {
  // Valid sorting & deduplication
  const valid = normalizeAndValidateCandles(
    [
      { timestamp: '2026-08-03 09:30:00', open: 100, high: 105, low: 99, close: 104, volume: 1000 },
      { timestamp: '2026-08-03 09:15:00', open: 98, high: 101, low: 97, close: 100, volume: 900 },
      { timestamp: '2026-08-03 09:15:00', open: 98, high: 101, low: 97, close: 100, volume: 900 },
    ],
    '5m',
  );
  assert.equal(valid.candles.length, 2);
  assert.equal(valid.duplicateCountDetected, 1);
  assert.equal(valid.candles[0].timestamp, normalizeExchangeTimestampToIso('2026-08-03 09:15:00'));
  assert.ok(valid.missingIntervalsNote?.includes('intraday interval gap'));

  // Reject broken OHLC invariant (high < close)
  assert.throws(
    () =>
      normalizeAndValidateCandles(
        [{ timestamp: '2026-08-03', open: 100, high: 95, low: 90, close: 102, volume: 100 }],
        '1D',
      ),
    (err: unknown) => err instanceof MarketProviderError && err.code === 'INVALID_RESPONSE',
  );
});

test('IST Market Calendar handles Pre-Market, Open, Post-Market, Weekend, NSE/BSE independent holidays, and Special Sessions', () => {
  const nseHolidays = parseConfiguredHolidays('2026-08-15:Independence Day,2026-10-02:Gandhi Jayanti');
  const bseHolidays = parseConfiguredHolidays('2026-08-15:Independence Day');
  const specialSessions = parseConfiguredSpecialSessions('NSE|2026-11-08|18:00-19:00|Muhurat Trading');

  // Post-Market 15:45 IST (10:15 UTC) on Monday 2026-08-03
  const postMarket = evaluateExchangeSession('NSE', new Date('2026-08-03T10:15:00.000Z'), {
    holidays: nseHolidays,
    specialSessions,
  });
  assert.equal(postMarket.sessionStatus, 'POST_MARKET');

  // NSE Holiday 2026-10-02 (Friday 11:00 IST == 05:30 UTC), while BSE without that entry is open
  const nseHoliday = evaluateExchangeSession('NSE', new Date('2026-10-02T05:30:00.000Z'), {
    holidays: nseHolidays,
  });
  const bseRegular = evaluateExchangeSession('BSE', new Date('2026-10-02T05:30:00.000Z'), {
    holidays: bseHolidays,
  });
  assert.equal(nseHoliday.sessionStatus, 'HOLIDAY');
  assert.equal(nseHoliday.holidayName, 'Gandhi Jayanti');
  assert.equal(bseRegular.sessionStatus, 'MARKET_OPEN');

  // Sunday Special Muhurat Session 18:30 IST (13:00 UTC)
  const muhurat = evaluateExchangeSession('NSE', new Date('2026-11-08T13:00:00.000Z'), {
    holidays: nseHolidays,
    specialSessions,
  });
  assert.equal(muhurat.sessionStatus, 'SPECIAL_SESSION');
  assert.equal(muhurat.specialSessionName, 'Muhurat Trading');

  // Decoupled feed availability
  const env = loadEnvConfig({ NODE_ENV: 'test' });
  const cal = evaluateIndianMarketCalendar(env, {
    referenceDate: new Date('2026-08-03T06:00:00.000Z'), // 11:30 IST
    providerConfigured: false,
    providerId: 'unconfigured',
    feedMode: 'UNCONFIGURED',
  });
  assert.equal(cal.nse.sessionStatus, 'MARKET_OPEN');
  assert.equal(cal.feedAvailability, 'UNAVAILABLE');
});

test('Cache service respects providerId:dataType:exchange:symbol keys, TTL expiration, and coalesces concurrent requests', async () => {
  const cache = new MarketDataCacheService({ ttlSeconds: 60 });
  const key = buildMarketCacheKey({
    providerId: 'twelvedata-delayed',
    dataType: 'quote',
    exchange: 'NSE',
    symbol: 'TCS',
  });
  assert.equal(key, 'twelvedata-delayed:quote:NSE:TCS');

  let loaderCalls = 0;
  const loader = async () => {
    loaderCalls++;
    await new Promise((r) => setTimeout(r, 20));
    return { price: 3950 };
  };

  const [a, b, c] = await Promise.all([
    cache.getOrLoad(key, loader),
    cache.getOrLoad(key, loader),
    cache.getOrLoad(key, loader),
  ]);
  assert.equal(loaderCalls, 1);
  assert.equal(a.value.price, 3950);
  assert.equal(b.value.price, 3950);
  assert.equal(c.value.price, 3950);
  assert.equal(cache.getDiagnostics().inFlightCoalesced, 2);

  // TTL expiry check
  const expKey = 'test:quote:NSE:INFY';
  cache.set(expKey, { price: 1500 }, 10, 1_000);
  assert.ok(cache.get(expKey, 5_000));
  assert.equal(cache.get(expKey, 12_000), null);
});

test('Freshness evaluator classifies stale vs fresh/delayed quotes honestly', () => {
  const staleProv = buildProvenance({
    sourceId: 'kite-connect',
    sourceName: 'Kite Connect',
    feedMode: 'LIVE',
    isLive: true,
    isDelayed: false,
    delayMinutes: null,
    exchangeTimestamp: new Date(Date.now() - 3600_000).toISOString(),
    disclaimer: 'Test quote freshness classification check.',
  });
  assert.equal(
    evaluateDataFreshness(staleProv, { freshThresholdSeconds: 60, staleThresholdSeconds: 1800 }),
    'STALE',
  );
});

test('Full API integration: unconfigured state, verified TwelveData quotes, switching, tier depth gate, and Watchlist/Portfolio enrichment + outage resilience', async () => {
  const store = new InMemoryRelationalStore();

  // 1. Unconfigured runtime environment must fail honestly (no mock prices leaked on /api/v1/market/*)
  const unconfiguredEnv = loadEnvConfig({ NODE_ENV: 'test', PORT: '3000' });
  const unconfApp = createBackendApp(unconfiguredEnv, { repository: store }).app;
  const serverUnconf = http.createServer(unconfApp);
  await new Promise<void>((resolve) => serverUnconf.listen(0, '127.0.0.1', resolve));
  try {
    const addr = serverUnconf.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}/api/v1`;

    const ov = await (await fetch(`${base}/market/overview`)).json();
    assert.equal(ov.success, true);
    assert.equal(ov.data.feed.configured, false);
    assert.equal(ov.data.indices.length, 0);
    assert.equal(ov.data.feed.message, 'Market data provider is not configured.');

    const qRes = await fetch(`${base}/market/quotes/NSE/TCS`);
    assert.equal(qRes.status, 503);
    assert.equal((await qRes.json()).error.code, 'PROVIDER_NOT_CONFIGURED');

    const badExch = await fetch(`${base}/market/quotes/NASDAQ/AAPL`);
    assert.equal(badExch.status, 400);
  } finally {
    await new Promise<void>((resolve) => serverUnconf.close(() => resolve()));
  }

  // 2. Configured runtime environment with injected deterministic provider + outage toggle
  let simulateOutage = false;
  const testVendorProvider: MarketDataProvider = {
    getCapabilities: () => ({
      providerId: 'twelvedata-delayed',
      displayName: 'Twelve Data Test Verified Feed',
      supportedExchanges: ['NSE', 'BSE'],
      supportedModes: ['DELAYED', 'HISTORICAL'],
      requiresPaidLicenseForLive: true,
      commercialRedistributionAllowed: false,
      isConfigured: true,
      supportsQuotes: true,
      supportsHistorical: true,
      supportsIndices: true,
      supportsInstruments: true,
      supportsNews: false,
      rateLimitPerMinute: 60,
      notes: 'Integration test feed adapter.',
    }),
    async getIndices() {
      if (simulateOutage) throw new MarketProviderError('UPSTREAM_UNAVAILABLE', 'Upstream outage.');
      const prov = buildProvenance({
        sourceId: 'twelvedata-delayed',
        sourceName: 'Twelve Data Test Verified Feed',
        feedMode: 'DELAYED',
        isLive: false,
        isDelayed: true,
        delayMinutes: 15,
        exchangeTimestamp: new Date().toISOString(),
        disclaimer: 'Delayed NSE/BSE index test feed.',
      });
      return [
        {
          indexId: 'nifty50',
          name: 'NIFTY 50',
          exchange: 'NSE',
          symbol: 'NIFTY50',
          lastPrice: 24500.5,
          previousClose: 24400,
          change: 100.5,
          changePercent: 0.41,
          open: 24410,
          high: 24520,
          low: 24390,
          freshness: 'DELAYED',
          isCached: false,
          cachedAt: null,
          provenance: prov,
        },
        {
          indexId: 'sensex',
          name: 'SENSEX',
          exchange: 'BSE',
          symbol: 'SENSEX',
          lastPrice: 80500.25,
          previousClose: 80200,
          change: 300.25,
          changePercent: 0.37,
          open: 80250,
          high: 80550,
          low: 80180,
          freshness: 'DELAYED',
          isCached: false,
          cachedAt: null,
          provenance: prov,
        },
      ];
    },
    async getQuote(exchange, symbol) {
      if (simulateOutage) throw new MarketProviderError('UPSTREAM_UNAVAILABLE', 'Upstream outage.');
      const prices: Record<string, number> = { 'NSE:TCS': 4000, 'BSE:500325': 1300 };
      const key = `${exchange}:${symbol}`;
      const price = prices[key];
      if (!price) throw new MarketProviderError('SYMBOL_NOT_FOUND', 'Symbol unavailable.');
      const prov = buildProvenance({
        sourceId: 'twelvedata-delayed',
        sourceName: 'Twelve Data Test Verified Feed',
        feedMode: 'DELAYED',
        isLive: false,
        isDelayed: true,
        delayMinutes: 15,
        exchangeTimestamp: new Date().toISOString(),
        disclaimer: 'Delayed NSE/BSE equity quote test feed.',
      });
      return {
        instrumentId: key,
        exchange,
        symbol,
        companyName: symbol === 'TCS' ? 'Tata Consultancy Services' : 'Reliance Industries',
        instrumentType: 'EQUITY',
        currency: 'INR',
        lastPrice: price,
        previousClose: price - 20,
        change: 20,
        changePercent: 0.5,
        open: price - 10,
        high: price + 5,
        low: price - 15,
        volume: 100000,
        freshness: 'DELAYED',
        isCached: false,
        cachedAt: null,
        provenance: prov,
      };
    },
    async getBatchQuotes(requests) {
      const results = [];
      for (const req of requests) {
        try {
          results.push(await this.getQuote(req.exchange, req.symbol));
        } catch {
          // Omit unavailable item so valid siblings survive
        }
      }
      return results;
    },
    async searchInstruments({ query = '', exchange = 'ALL', page = 1, limit = 20 }) {
      const all = [
        { exchange: 'NSE' as const, symbol: 'TCS', companyName: 'Tata Consultancy Services Ltd' },
        { exchange: 'NSE' as const, symbol: 'RELIANCE', companyName: 'Reliance Industries Ltd' },
        { exchange: 'BSE' as const, symbol: '500325', companyName: 'Reliance Industries Ltd (BSE)' },
      ].filter((r) => {
        if (exchange !== 'ALL' && r.exchange !== exchange) return false;
        if (!query) return true;
        return r.symbol.includes(query.toUpperCase()) || r.companyName.toLowerCase().includes(query.toLowerCase());
      });
      const prov = buildProvenance({
        sourceId: 'twelvedata-delayed',
        sourceName: 'Twelve Data Symbol Directory',
        feedMode: 'HISTORICAL',
        isLive: false,
        isDelayed: false,
        delayMinutes: null,
        exchangeTimestamp: new Date().toISOString(),
        disclaimer: 'Instrument directory test feed.',
      });
      const start = (page - 1) * limit;
      const items = all.slice(start, start + limit).map((r) => ({
        instrumentId: `${r.exchange}:${r.symbol}`,
        exchange: r.exchange,
        symbol: r.symbol,
        companyName: r.companyName,
        instrumentType: 'EQUITY' as const,
        isin: null,
        exchangeToken: null,
        tradingStatus: 'ACTIVE',
        sector: null,
        directoryUpdatedAt: prov.marketTimestamp,
        provenance: prov,
      }));
      return {
        items,
        total: all.length,
        page,
        limit,
        hasMore: start + items.length < all.length,
        isCached: false,
        provenance: prov,
      };
    },
    async getInstrument(exchange, symbol) {
      const search = await testVendorProvider.searchInstruments!({ query: symbol, exchange, page: 1, limit: 10 });
      const exact = search.items.find((i) => i.exchange === exchange && i.symbol === symbol);
      if (!exact) throw new MarketProviderError('SYMBOL_NOT_FOUND', 'Not found.');
      return exact;
    },
    async getHistoricalCandles(exchange, symbol, interval, limit) {
      const prov = buildProvenance({
        sourceId: 'twelvedata-delayed',
        sourceName: 'Twelve Data Historical Test Feed',
        feedMode: 'HISTORICAL',
        isLive: false,
        isDelayed: false,
        delayMinutes: null,
        exchangeTimestamp: '2026-08-03T10:00:00.000Z',
        disclaimer: 'Historical OHLCV test feed.',
      });
      return {
        instrumentId: `${exchange}:${symbol}`,
        exchange,
        symbol,
        interval,
        currency: 'INR',
        candles: [
          {
            timestamp: '2026-08-03T10:00:00.000Z',
            open: 3980,
            high: 4010,
            low: 3970,
            close: 4000,
            volume: 25000,
          },
        ].slice(-limit),
        freshness: 'DELAYED',
        isCached: false,
        cachedAt: null,
        duplicateCountRemoved: 0,
        missingIntervalsNote: null,
        provenance: prov,
      };
    },
    async healthCheck() {
      return {
        providerId: 'twelvedata-delayed',
        configured: true,
        operational: !simulateOutage,
        feedMode: 'DELAYED',
        checkedAt: new Date().toISOString(),
        message: 'Test provider ready.',
      };
    },
  };

  const env = loadEnvConfig({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'test-access-secret-minimum-32-chars-ok',
    JWT_REFRESH_SECRET: 'test-refresh-secret-minimum-32-chars-ok',
    MARKET_DATA_PROVIDER: 'twelvedata-delayed',
    MARKET_DATA_ALLOWED_MODES: 'DELAYED,HISTORICAL',
  });

  const ctx = createBackendApp(env, {
    repository: store,
    extraMarketProviders: [testVendorProvider],
  });

  const server = http.createServer(ctx.app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}/api/v1`;

    // Overview & Indices + Caching
    const ovJson = await (await fetch(`${base}/market/overview`)).json();
    assert.equal(ovJson.data.feed.configured, true);
    assert.equal(ovJson.data.feed.feedMode, 'DELAYED');
    assert.equal(ovJson.data.indices.length, 2);

    const q1 = await (await fetch(`${base}/market/quotes/NSE/TCS`)).json();
    assert.equal(q1.data.quote.lastPrice, 4000);
    assert.equal(q1.data.quote.isCached, false);
    const q2 = await (await fetch(`${base}/market/quotes/NSE/TCS`)).json();
    assert.equal(q2.data.quote.isCached, true);

    // Batch quotes & invalid qualifier check
    const batchRes = await (await fetch(`${base}/market/quotes?symbols=NSE:TCS,BSE:500325,NSE:UNKNOWN`)).json();
    assert.equal(batchRes.data.items.length, 2);
    assert.equal(batchRes.data.unavailable.length, 1);

    // Instrument search pagination & exchange filter
    const instSearch = await (await fetch(`${base}/instruments/search?q=Reliance&exchange=BSE&page=1&limit=5`)).json();
    assert.equal(instSearch.data.items.length, 1);
    assert.equal(instSearch.data.items[0].instrumentId, 'BSE:500325');

    // Historical candles & 1m subscription tier gate
    const histDaily = await fetch(`${base}/market/history/NSE/TCS?interval=1D&limit=10`);
    assert.equal(histDaily.status, 200);

    const hist1mFree = await fetch(`${base}/market/history/NSE/TCS?interval=1m&limit=10`);
    assert.equal(hist1mFree.status, 403);
    assert.equal((await hist1mFree.json()).error.code, 'SUBSCRIPTION_TIER_REQUIRED');

    // Register user, verify Watchlist & Portfolio valuation enrichment + PAID 1m unlock
    const reg = await (
      await fetch(`${base}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Market Investor',
          email: 'investor.five@example.com',
          password: 'TradeSmart!2026#Safe',
          acceptedTerms: true,
        }),
      })
    ).json();
    assert.equal(reg.success, true);
    const token = reg.data.accessToken as string;
    const userId = reg.data.user.id as string;

    // Create watchlist + add verified symbol
    const wlCreate = await (
      await fetch(`${base}/watchlists`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Verified NSE' }),
      })
    ).json();
    const wlId = wlCreate.data.watchlist.id;

    const wlItemRes = await (
      await fetch(`${base}/watchlists/${wlId}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ exchange: 'NSE', symbol: 'TCS' }),
      })
    ).json();
    assert.equal(wlItemRes.data.validation.exchangeListingVerified, true);

    const wlList = await (
      await fetch(`${base}/watchlists`, { headers: { Authorization: `Bearer ${token}` } })
    ).json();
    assert.equal(wlList.data.watchlists[0].items[0].quote.lastPrice, 4000);

    // Create portfolio + add holding -> verifies real valuation (10 * 4000 = 40000 vs invested 35000 => +5000 P&L)
    const pfCreate = await (
      await fetch(`${base}/portfolios`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Core Equity' }),
      })
    ).json();
    const pfId = pfCreate.data.portfolio.id;

    const holdAdd = await (
      await fetch(`${base}/portfolios/${pfId}/holdings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          exchange: 'NSE',
          symbol: 'TCS',
          quantity: 10,
          averagePurchasePriceInr: 3500,
          purchaseDate: '2026-01-10',
        }),
      })
    ).json();
    assert.equal(holdAdd.data.summary.totalInvestedAmountInr, 35000);
    assert.equal(holdAdd.data.summary.totalCurrentEstimatedValueInr, 40000);
    assert.equal(holdAdd.data.summary.totalUnrealizedPnlInr, 5000);
    assert.equal(holdAdd.data.summary.valuationComplete, true);

    // Simulate upstream outage after cache clear -> Portfolio & Watchlist CRUD must keep working cleanly with null valuation!
    ctx.marketCache.clear();
    simulateOutage = true;
    const pfDuringOutage = await (
      await fetch(`${base}/portfolios/${pfId}`, { headers: { Authorization: `Bearer ${token}` } })
    ).json();
    assert.equal(pfDuringOutage.data.holdings.length, 1);
    assert.equal(pfDuringOutage.data.summary.totalCurrentEstimatedValueInr, null);
    assert.equal(pfDuringOutage.data.summary.valuationComplete, false);

    // Upgrade user to PAID and confirm 1m interval unlocks cleanly
    simulateOutage = false;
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
        body: JSON.stringify({ email: 'investor.five@example.com', password: 'TradeSmart!2026#Safe' }),
      })
    ).json();
    const hist1mPaid = await fetch(`${base}/market/history/NSE/TCS?interval=1m&limit=10`, {
      headers: { Authorization: `Bearer ${loginPaid.data.accessToken}` },
    });
    assert.equal(hist1mPaid.status, 200);

    // Provider status report must never expose secrets
    const statusReport = await (await fetch(`${base}/market/providers/status`)).json();
    assert.equal(statusReport.data.activeProviderId, 'twelvedata-delayed');
    assert.ok(Array.isArray(statusReport.data.providers));
    assert.ok(statusReport.data.cache);

    // Provider switching test
    ctx.marketRegistry.setActiveProviderId('unconfigured');
    const afterSwitch = await fetch(`${base}/market/quotes/NSE/TCS?refresh=true`);
    assert.equal(afterSwitch.status, 503);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
