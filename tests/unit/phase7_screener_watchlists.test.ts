/**
 * @fileoverview Phase 7 — Advanced Stock Screener, Stock Comparison & Watchlist Intelligence
 * Comprehensive unit and HTTP integration test suite covering all 16 required test areas:
 *  1. Safe filter schema validation & allowlist enforcement
 *  2. Rejection of invalid filters, unknown fields, SQL/expression injection & prototype pollution
 *  3. AND / OR filter combination logic
 *  4. Technical filter calculations (RSI, SMA/EMA crossovers, MACD, Bollinger, 52W, volume ratio)
 *  5. Missing fundamental data handling (null NEVER treated as 0; verified fundamental provider support)
 *  6. Empty / unconfigured market data provider honest states
 *  7. Deterministic sorting (nulls always last) and pagination
 *  8. Saved screener CRUD persistence
 *  9. User ownership (IDOR) checks across saved screens and watchlist intelligence
 * 10. Watchlist notes, search, sorting, and watchlist comparison
 * 11. Duplicate watchlist symbol prevention
 * 12. Stock comparison math, annualized volatility, max drawdown, and differing date-range alignment
 * 13. Server-enforced Free vs Paid subscription entitlements & anti-spoofing
 * 14. MarketDataProvenance integrity across screener and comparison payloads
 * 15. Verified CSV export with provenance metadata and formula-injection neutralization
 * 16. Rate limiting on screener/comparison endpoints
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createBackendApp } from '../../backend/app';
import { loadEnvConfig } from '../../backend/config/env';
import { buildProvenance } from '../../backend/providers/market_data/base.provider';
import type {
  HistoricalCandleSeries,
  InstrumentDirectoryRecord,
  InstrumentSearchResponse,
  MarketDataProvider,
  NormalizedMarketQuote,
  NormalizedOhlcvBar,
} from '../../backend/providers/market_data/types';
import type { ChartInterval, Exchange } from '../../backend/schemas/market.schema';
import {
  PREBUILT_SCREENER_TEMPLATES,
  validateSavedScreenerPayload,
  validateScreenerFilters,
  validateScreenerRunRequest,
  validateStockCompareRequest,
  validateWatchlistItemNotes,
  validateWatchlistQueryParams,
} from '../../backend/schemas/screener.schema';
import {
  evaluateFilterRule,
  evaluateFilterSet,
  sortScreenerResults,
} from '../../backend/services/screener/screener.service';
import type {
  FundamentalDataProvider,
  ScreenerStockResult,
  VerifiedFundamentalMetrics,
} from '../../backend/services/screener/screener.types';
import {
  buildAlignedComparisonSeries,
  calculateScreenerTechnicalMetrics,
  computeAnnualizedVolatilityPct,
  computeMaxDrawdownPct,
} from '../../backend/services/screener/technicalMetrics';
import { buildVerifiedScreenerCsv, sanitizeCsvCell } from '../../src/utils/screenerCsv';
import { InMemoryRelationalStore } from '../helpers/inMemoryRelationalStore';

// ---------------------------------------------------------------------------
// Deterministic Test Providers (used strictly inside unit/integration tests)
// ---------------------------------------------------------------------------

function makeDailyBars(
  closes: number[],
  options: { startIso?: string; volumes?: Array<number | null> } = {},
): NormalizedOhlcvBar[] {
  const startMs = Date.parse(options.startIso ?? '2025-11-03T09:15:00.000Z');
  return closes.map((close, idx) => {
    const ms = startMs + idx * 86_400_000;
    const open = idx === 0 ? close : closes[idx - 1];
    const high = Number((Math.max(open, close) * 1.01).toFixed(2));
    const low = Number((Math.min(open, close) * 0.99).toFixed(2));
    const volume =
      options.volumes !== undefined ? (options.volumes[idx] ?? null) : 1_000_000 + idx * 5_000;
    return {
      timestamp: new Date(ms).toISOString(),
      open,
      high,
      low,
      close,
      volume,
    };
  });
}

function createTestMarketProvider(): MarketDataProvider {
  const nowIso = new Date(Date.now() - 20 * 60_000).toISOString();
  const makeProv = () =>
    buildProvenance({
      sourceId: 'twelvedata-delayed',
      sourceName: 'Twelve Data (Delayed Test Feed)',
      feedMode: 'DELAYED',
      isLive: false,
      isDelayed: true,
      delayMinutes: 15,
      exchangeTimestamp: nowIso,
      disclaimer: 'Delayed NSE/BSE test feed for automated verification.',
    });

  // 65 bars for uptrend (RSI high / SMA20 > SMA50 / MACD bullish)
  const uptrendCloses = Array.from({ length: 65 }, (_, i) => Number((3000 + i * 18).toFixed(2)));
  // 65 bars for downtrend (RSI oversold / SMA20 < SMA50 / MACD bearish)
  const downtrendCloses = Array.from({ length: 65 }, (_, i) => Number((1900 - i * 11).toFixed(2)));
  // 65 bars for bullish SMA20/SMA50 crossover on the final session
  const crossoverCloses = [
    ...Array.from({ length: 45 }, () => 1000),
    ...Array.from({ length: 15 }, (_, i) => 980 - i * 2),
    1020,
    1060,
    1120,
    1190,
    1320,
  ];
  // Shorter history (only 30 bars starting later) to test differing date-range alignment
  const shortCloses = Array.from({ length: 30 }, (_, i) => Number((500 + i * 4).toFixed(2)));

  const directory: InstrumentDirectoryRecord[] = [
    {
      instrumentId: 'NSE:TCS',
      exchange: 'NSE',
      symbol: 'TCS',
      companyName: 'Tata Consultancy Services Ltd',
      instrumentType: 'EQUITY',
      isin: 'INE467B01029',
      exchangeToken: '11536',
      tradingStatus: 'ACTIVE',
      sector: 'IT Services',
      directoryUpdatedAt: nowIso,
      provenance: makeProv(),
    },
    {
      instrumentId: 'NSE:INFY',
      exchange: 'NSE',
      symbol: 'INFY',
      companyName: 'Infosys Limited',
      instrumentType: 'EQUITY',
      isin: 'INE009A01021',
      exchangeToken: '1594',
      tradingStatus: 'ACTIVE',
      sector: 'IT Services',
      directoryUpdatedAt: nowIso,
      provenance: makeProv(),
    },
    {
      instrumentId: 'NSE:RELIANCE',
      exchange: 'NSE',
      symbol: 'RELIANCE',
      companyName: 'Reliance Industries Limited',
      instrumentType: 'EQUITY',
      isin: 'INE002A01018',
      exchangeToken: '2885',
      tradingStatus: 'ACTIVE',
      sector: 'Energy & Retail',
      directoryUpdatedAt: nowIso,
      provenance: makeProv(),
    },
    {
      instrumentId: 'BSE:HDFCBANK',
      exchange: 'BSE',
      symbol: 'HDFCBANK',
      companyName: 'HDFC Bank Limited',
      instrumentType: 'EQUITY',
      isin: 'INE040A01034',
      exchangeToken: '500180',
      tradingStatus: 'ACTIVE',
      sector: 'Banking',
      directoryUpdatedAt: nowIso,
      provenance: makeProv(),
    },
  ];

  const quotes: Record<string, NormalizedMarketQuote> = {
    'NSE:TCS': {
      instrumentId: 'NSE:TCS',
      exchange: 'NSE',
      symbol: 'TCS',
      companyName: 'Tata Consultancy Services Ltd',
      instrumentType: 'EQUITY',
      currency: 'INR',
      lastPrice: uptrendCloses[uptrendCloses.length - 1],
      previousClose: uptrendCloses[uptrendCloses.length - 2],
      change: 18,
      changePercent: 2.85,
      open: 4135,
      high: 4165,
      low: 4120,
      volume: 3_200_000,
      freshness: 'DELAYED',
      isCached: false,
      cachedAt: null,
      provenance: makeProv(),
    },
    'NSE:INFY': {
      instrumentId: 'NSE:INFY',
      exchange: 'NSE',
      symbol: 'INFY',
      companyName: 'Infosys Limited',
      instrumentType: 'EQUITY',
      currency: 'INR',
      lastPrice: downtrendCloses[downtrendCloses.length - 1],
      previousClose: downtrendCloses[downtrendCloses.length - 2],
      change: -11,
      changePercent: -2.4,
      open: 1210,
      high: 1215,
      low: 1185,
      volume: 1_850_000,
      freshness: 'DELAYED',
      isCached: false,
      cachedAt: null,
      provenance: makeProv(),
    },
    'NSE:RELIANCE': {
      instrumentId: 'NSE:RELIANCE',
      exchange: 'NSE',
      symbol: 'RELIANCE',
      companyName: 'Reliance Industries Limited',
      instrumentType: 'EQUITY',
      currency: 'INR',
      lastPrice: crossoverCloses[crossoverCloses.length - 1],
      previousClose: crossoverCloses[crossoverCloses.length - 2],
      change: 130,
      changePercent: 4.1,
      open: 1200,
      high: 1330,
      low: 1195,
      volume: 6_500_000,
      freshness: 'DELAYED',
      isCached: false,
      cachedAt: null,
      provenance: makeProv(),
    },
    'BSE:HDFCBANK': {
      instrumentId: 'BSE:HDFCBANK',
      exchange: 'BSE',
      symbol: 'HDFCBANK',
      companyName: 'HDFC Bank Limited',
      instrumentType: 'EQUITY',
      currency: 'INR',
      lastPrice: shortCloses[shortCloses.length - 1],
      previousClose: shortCloses[shortCloses.length - 2],
      change: 4,
      changePercent: 0.65,
      open: 612,
      high: 620,
      low: 610,
      volume: 850_000,
      freshness: 'DELAYED',
      isCached: false,
      cachedAt: null,
      provenance: makeProv(),
    },
  };

  const candlesMap: Record<string, NormalizedOhlcvBar[]> = {
    'NSE:TCS': makeDailyBars(uptrendCloses, { startIso: '2025-11-03T09:15:00.000Z' }),
    'NSE:INFY': makeDailyBars(downtrendCloses, { startIso: '2025-11-03T09:15:00.000Z' }),
    'NSE:RELIANCE': makeDailyBars(crossoverCloses, { startIso: '2025-11-03T09:15:00.000Z' }),
    // Starts 35 days later to test differing historical date range alignment
    'BSE:HDFCBANK': makeDailyBars(shortCloses, { startIso: '2025-12-08T09:15:00.000Z' }),
  };

  return {
    getCapabilities: () => ({
      providerId: 'twelvedata-delayed',
      displayName: 'Twelve Data (Delayed Test Feed)',
      supportedExchanges: ['NSE', 'BSE'],
      supportedModes: ['DELAYED'],
      supportedIntervals: ['5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'],
      requiresPaidLicenseForLive: true,
      commercialRedistributionAllowed: false,
      isConfigured: true,
      supportsQuotes: true,
      supportsHistorical: true,
      supportsIndices: false,
      supportsInstruments: true,
      supportsNews: false,
      rateLimitPerMinute: 60,
      notes: 'Deterministic delayed provider for Phase 7 automated verification.',
    }),
    healthCheck: async () => ({
      providerId: 'twelvedata-delayed',
      displayName: 'Twelve Data (Delayed Test Feed)',
      configured: true,
      operational: true,
      feedMode: 'DELAYED',
      checkedAt: new Date().toISOString(),
      message: 'Operational',
    }),
    getQuote: async (exchange: Exchange, symbol: string) => {
      const q = quotes[`${exchange}:${symbol.toUpperCase()}`];
      if (!q) throw new Error(`Symbol ${exchange}:${symbol} not found`);
      return q;
    },
    getBatchQuotes: async (requests) =>
      requests
        .map((r) => quotes[`${r.exchange}:${r.symbol.toUpperCase()}`])
        .filter((q): q is NormalizedMarketQuote => Boolean(q)),
    getHistoricalCandles: async (
      exchange: Exchange,
      symbol: string,
      interval: ChartInterval,
      limit: number,
    ): Promise<HistoricalCandleSeries> => {
      const bars = candlesMap[`${exchange}:${symbol.toUpperCase()}`] ?? [];
      return {
        instrumentId: `${exchange}:${symbol.toUpperCase()}`,
        exchange,
        symbol: symbol.toUpperCase(),
        interval,
        currency: 'INR',
        candles: bars.slice(-limit),
        freshness: 'DELAYED',
        isCached: false,
        cachedAt: null,
        provenance: makeProv(),
      };
    },
    searchInstruments: async (params): Promise<InstrumentSearchResponse> => {
      const q = (params.query ?? '').trim().toLowerCase();
      const filtered = directory.filter((item) => {
        if (params.exchange && params.exchange !== 'ALL' && item.exchange !== params.exchange) {
          return false;
        }
        if (!q) return true;
        return (
          item.symbol.toLowerCase().includes(q) ||
          item.companyName.toLowerCase().includes(q)
        );
      });
      return {
        items: filtered.slice(0, params.limit ?? 50),
        total: filtered.length,
        page: params.page ?? 1,
        limit: params.limit ?? 50,
        hasMore: false,
        isCached: false,
        provenance: makeProv(),
      };
    },
    getInstrument: async (exchange, symbol) => {
      const found = directory.find(
        (d) => d.exchange === exchange && d.symbol === symbol.toUpperCase(),
      );
      if (!found) throw new Error('Not found');
      return found;
    },
  };
}

function createTestFundamentalProvider(): FundamentalDataProvider {
  const map: Record<string, VerifiedFundamentalMetrics | null> = {
    'NSE:TCS': {
      marketCapInr: 14_500_000_000_000, // ₹14,50,000 Cr
      peRatio: 28.5,
      pbRatio: 14.2,
      epsInr: 135.4,
      roePct: 51.2,
      debtToEquity: 0.08,
      dividendYieldPct: 3.1,
      revenueGrowthPct: 9.4,
      profitGrowthPct: 11.2,
      asOf: '2026-03-31',
      sourceName: 'Verified Fundamental Test Feed',
    },
    'NSE:INFY': {
      marketCapInr: 6_200_000_000_000,
      peRatio: 22.1,
      pbRatio: 7.4,
      epsInr: 64.2,
      roePct: 31.8,
      debtToEquity: 0.11,
      dividendYieldPct: 2.9,
      revenueGrowthPct: 5.1,
      profitGrowthPct: 6.8,
      asOf: '2026-03-31',
      sourceName: 'Verified Fundamental Test Feed',
    },
    'NSE:RELIANCE': {
      marketCapInr: 19_000_000_000_000,
      peRatio: 26.8,
      pbRatio: 2.3,
      epsInr: 103.5,
      roePct: 9.5,
      debtToEquity: 0.44,
      dividendYieldPct: 0.4,
      revenueGrowthPct: 8.2,
      profitGrowthPct: 7.4,
      asOf: '2026-03-31',
      sourceName: 'Verified Fundamental Test Feed',
    },
    // Intentionally missing fundamentals for BSE:HDFCBANK to test null-safety!
    'BSE:HDFCBANK': null,
  };

  return {
    providerId: 'test-fundamentals',
    displayName: 'Verified Fundamental Test Feed',
    isConfigured: true,
    async getBatchFundamentals(requests) {
      const out: Record<string, VerifiedFundamentalMetrics | null> = {};
      for (const req of requests) {
        const key = `${req.exchange}:${req.symbol.toUpperCase()}`;
        out[key] = map[key] ?? null;
      }
      return out;
    },
  };
}

async function startTestServer(options: {
  configuredMarket?: boolean;
  fundamentalProvider?: FundamentalDataProvider;
  rateLimitMax?: number;
} = {}) {
  const store = new InMemoryRelationalStore();
  const baseEnv = loadEnvConfig({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'test-access-secret-key-minimum-32-chars-1234',
    JWT_REFRESH_SECRET: 'test-refresh-secret-key-minimum-32-chars-5678',
    MARKET_DATA_PROVIDER: options.configuredMarket ? 'twelvedata-delayed' : 'unconfigured',
    MARKET_DATA_ALLOWED_MODES: 'DELAYED,HISTORICAL',
    RATE_LIMIT_MAX_REQUESTS: String(options.rateLimitMax ?? 500),
  });

  const ctx = createBackendApp(baseEnv, {
    repository: store,
    extraMarketProviders: options.configuredMarket ? [createTestMarketProvider()] : [],
    fundamentalProvider: options.fundamentalProvider,
  });

  const server = http.createServer(ctx.app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  async function requestJson(
    path: string,
    init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(init.headers ?? {}),
    };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.token) headers.Authorization = `Bearer ${init.token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const json = (await res.json()) as {
      success: boolean;
      data: Record<string, unknown> | null;
      error: { code: string; message: string } | null;
    };
    return { status: res.status, body: json };
  }

  async function registerAndLogin(email: string, tier: 'FREE' | 'PAID' = 'FREE') {
    const reg = await requestJson('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Phase7 Test User',
        email,
        password: 'StrongPassword#2026',
        acceptedTerms: true,
      },
    });
    assert.equal(reg.status, 201);
    const userId = (reg.body.data as { user: { id: string } }).user.id;
    if (tier === 'PAID') {
      await store.upsertUserSubscription(userId, {
        tier: 'PAID',
        planCode: 'PAID_INTELLIGENCE',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        expiresAt: null,
      });
      const login = await requestJson('/auth/login', {
        method: 'POST',
        body: { email, password: 'StrongPassword#2026' },
      });
      assert.equal(login.status, 200);
      return {
        userId,
        token: (login.body.data as { accessToken: string }).accessToken,
      };
    }
    return {
      userId,
      token: (reg.body.data as { accessToken: string }).accessToken,
    };
  }

  return {
    server,
    store,
    requestJson,
    registerAndLogin,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// ---------------------------------------------------------------------------
// 1 & 2. Safe Filter Schema Validation & Injection / Invalid Input Rejection
// ---------------------------------------------------------------------------

test('Phase 7: Filter validation accepts valid market/technical/fundamental rules and rejects unknown fields, SQL injection, and invalid bounds', () => {
  const valid = validateScreenerFilters([
    { field: 'lastPrice', operator: 'between', value: 100, valueTo: 5000 },
    { field: 'rsi14', operator: 'lte', value: 30 },
    { field: 'smaCrossover', operator: 'eq', value: 'BULLISH_CROSS' },
  ]);
  assert.equal(valid.length, 3);
  assert.equal(valid[0].valueTo, 5000);

  // Unknown field
  assert.throws(
    () => validateScreenerFilters([{ field: 'guaranteedProfit', operator: 'gt', value: 10 }]),
    /Unsupported filter field/,
  );

  // SQL / arbitrary expression injection
  assert.throws(
    () => validateScreenerFilters([{ field: 'lastPrice; DROP TABLE users;--', operator: 'gt', value: 1 }]),
    /Arbitrary query expressions are not permitted/,
  );

  // Inverted between range
  assert.throws(
    () => validateScreenerFilters([{ field: 'rsi14', operator: 'between', value: 70, valueTo: 30 }]),
    /upper bound/,
  );

  // Invalid enum value
  assert.throws(
    () => validateScreenerFilters([{ field: 'macdStatus', operator: 'eq', value: 'BUY_NOW' }]),
    /Invalid enum value/,
  );

  // Prototype pollution guard
  const malicious = JSON.parse('{"__proto__":{"polluted":true},"exchangeScope":"NSE"}');
  assert.throws(() => validateScreenerRunRequest(malicious), /Invalid property "__proto__"/);

  // Unknown template ID
  assert.throws(
    () => validateScreenerRunRequest({ templateId: 'magic-multibagger' }),
    /Unknown screener template/,
  );

  // Watchlist notes length validation & query params validation
  assert.equal(validateWatchlistItemNotes('  Q4 watch  '), 'Q4 watch');
  assert.throws(() => validateWatchlistItemNotes('x'.repeat(501)), /at most 500/);
  assert.throws(() => validateWatchlistQueryParams({ sortBy: 'passwordHash' }), /Invalid watchlist sortBy/);

  // Stock compare request validation
  assert.throws(
    () => validateStockCompareRequest({ instruments: [{ exchange: 'NSE', symbol: 'TCS' }] }),
    /At least 2/,
  );
  assert.throws(
    () =>
      validateStockCompareRequest({
        instruments: [
          { exchange: 'NSE', symbol: 'TCS' },
          { exchange: 'NSE', symbol: 'TCS' },
        ],
      }),
    /Duplicate instrument/,
  );

  // Saved screener payload validation
  assert.throws(() => validateSavedScreenerPayload({ name: 'A', filters: [] }), /2–100 characters/);

  // All 10 prebuilt templates exist and carry explicit non-advisory notice
  assert.equal(PREBUILT_SCREENER_TEMPLATES.length, 10);
  for (const tpl of PREBUILT_SCREENER_TEMPLATES) {
    assert.match(tpl.nonAdvisoryNotice, /not an investment recommendation/i);
  }
});

// ---------------------------------------------------------------------------
// 3, 4 & 5. Technical Math, AND/OR Logic, Null-Safety (Missing != 0) & Sorting
// ---------------------------------------------------------------------------

test('Phase 7: Technical calculations match Phase 6 math and missing data NEVER coerces to 0', () => {
  const uptrend = makeDailyBars(
    Array.from({ length: 65 }, (_, i) => Number((1000 + i * 10 + i * i * 0.25).toFixed(2))),
  );
  const upMetrics = calculateScreenerTechnicalMetrics(
    uptrend,
    uptrend[uptrend.length - 1].close,
    2_500_000,
  );
  assert.ok(upMetrics.rsi14 !== null && upMetrics.rsi14 >= 70);
  assert.equal(upMetrics.macdStatus, 'BULLISH');
  assert.equal(upMetrics.priceVsSma20, 'ABOVE');
  assert.equal(upMetrics.priceVsSma50, 'ABOVE');
  assert.equal(upMetrics.sma200, null);
  assert.equal(upMetrics.priceVsSma200, 'UNAVAILABLE');
  assert.ok(upMetrics.high52Week !== null && upMetrics.pctFrom52WeekHigh !== null);

  const downtrend = makeDailyBars(
    Array.from({ length: 65 }, (_, i) => Number((3000 - i * 10 - i * i * 0.25).toFixed(2))),
  );
  const downMetrics = calculateScreenerTechnicalMetrics(
    downtrend,
    downtrend[downtrend.length - 1].close,
    1_100_000,
  );
  assert.ok(downMetrics.rsi14 !== null && downMetrics.rsi14 <= 30);
  assert.equal(downMetrics.macdStatus, 'BEARISH');
  assert.equal(downMetrics.priceVsSma20, 'BELOW');

  // Missing fundamentals must evaluate FALSE on lte/lt filters (NEVER treated as 0!)
  const stubProv = buildProvenance({
    sourceId: 'twelvedata-delayed',
    sourceName: 'Twelve Data',
    feedMode: 'DELAYED',
    isLive: false,
    isDelayed: true,
    delayMinutes: 15,
    exchangeTimestamp: new Date().toISOString(),
    disclaimer: 'Delayed NSE/BSE market data disclaimer for unit test verification.',
  });
  const stockMissingFundamentals: ScreenerStockResult = {
    instrumentId: 'NSE:TEST',
    exchange: 'NSE',
    symbol: 'TEST',
    companyName: 'Test Corp',
    sector: null,
    market: {
      lastPrice: 500,
      previousClose: 490,
      change: 10,
      changePercent: 2.04,
      open: 492,
      high: 505,
      low: 488,
      volume: 100_000,
      turnover: 50_000_000,
      high52Week: null,
      low52Week: null,
      pctFrom52WeekHigh: null,
      pctFrom52WeekLow: null,
    },
    technical: null,
    fundamentals: null,
    freshness: 'DELAYED',
    provenance: stubProv,
    dataLimitations: [],
  };

  assert.equal(
    evaluateFilterRule(stockMissingFundamentals, {
      field: 'debtToEquity',
      operator: 'lte',
      value: 0.5,
    }),
    false,
    'Null Debt-to-Equity MUST NOT evaluate as 0 <= 0.5',
  );
  assert.equal(
    evaluateFilterRule(stockMissingFundamentals, { field: 'rsi14', operator: 'lte', value: 30 }),
    false,
    'Null RSI MUST NOT evaluate as 0 <= 30',
  );

  // AND vs OR logic
  assert.equal(
    evaluateFilterSet(
      stockMissingFundamentals,
      [
        { field: 'changePercent', operator: 'gt', value: 1 },
        { field: 'debtToEquity', operator: 'lte', value: 0.5 },
      ],
      'AND',
    ),
    false,
  );
  assert.equal(
    evaluateFilterSet(
      stockMissingFundamentals,
      [
        { field: 'changePercent', operator: 'gt', value: 1 },
        { field: 'debtToEquity', operator: 'lte', value: 0.5 },
      ],
      'OR',
    ),
    true,
  );

  // Sorting places null values last regardless of asc/desc
  const stockWithPe: ScreenerStockResult = {
    ...stockMissingFundamentals,
    instrumentId: 'NSE:WITHPE',
    symbol: 'WITHPE',
    fundamentals: {
      marketCapInr: 100_000_000_000,
      peRatio: 24,
      pbRatio: null,
      epsInr: null,
      roePct: null,
      debtToEquity: null,
      dividendYieldPct: null,
      revenueGrowthPct: null,
      profitGrowthPct: null,
      asOf: null,
      sourceName: 'Test',
    },
  };
  const ascSorted = sortScreenerResults([stockMissingFundamentals, stockWithPe], 'peRatio', 'asc');
  const descSorted = sortScreenerResults([stockMissingFundamentals, stockWithPe], 'peRatio', 'desc');
  assert.equal(ascSorted[0].symbol, 'WITHPE');
  assert.equal(ascSorted[1].symbol, 'TEST');
  assert.equal(descSorted[0].symbol, 'WITHPE');
  assert.equal(descSorted[1].symbol, 'TEST');
});

// ---------------------------------------------------------------------------
// 12. Comparison Risk Math & Differing Date-Range Alignment
// ---------------------------------------------------------------------------

test('Phase 7: Volatility, max drawdown, and differing historical date-range alignment produce honest warnings', () => {
  const closes = [100, 120, 90, 110, 105, 130];
  const vol = computeAnnualizedVolatilityPct(closes);
  const dd = computeMaxDrawdownPct(closes);
  assert.ok(vol !== null && vol > 0);
  assert.equal(dd, -25); // 120 -> 90 is -25%

  const s1 = makeDailyBars([100, 105, 110, 115, 120], { startIso: '2026-01-01T09:15:00.000Z' });
  const s2 = makeDailyBars([200, 210, 220], { startIso: '2026-01-03T09:15:00.000Z' });
  const aligned = buildAlignedComparisonSeries({ 'NSE:A': s1, 'NSE:B': s2 });

  assert.equal(aligned.commonStartDate, '2026-01-03');
  assert.equal(aligned.commonEndDate, '2026-01-05');
  assert.equal(aligned.points.length, 3);
  assert.equal(aligned.points[0].values['NSE:A'], 0);
  assert.equal(aligned.points[0].values['NSE:B'], 0);
  assert.ok(aligned.dateRangeMismatchWarning && aligned.dateRangeMismatchWarning.includes('differed'));

  // Non-overlapping date ranges yield explicit warning and null normalized values (never fabricated)
  const s3 = makeDailyBars([300, 310], { startIso: '2026-03-01T09:15:00.000Z' });
  const noOverlap = buildAlignedComparisonSeries({ 'NSE:A': s1, 'NSE:C': s3 });
  assert.equal(noOverlap.commonStartDate, null);
  assert.match(noOverlap.dateRangeMismatchWarning ?? '', /do not share at least 2 overlapping/);
});

// ---------------------------------------------------------------------------
// 6. Honest Unconfigured Provider States via HTTP API
// ---------------------------------------------------------------------------

test('Phase 7 HTTP: Unconfigured market & fundamental providers return honest empty states with zero fabricated stocks', async () => {
  const harness = await startTestServer({ configuredMarket: false });
  try {
    const filtersRes = await harness.requestJson('/screener/filters');
    assert.equal(filtersRes.status, 200);
    assert.equal(
      (filtersRes.body.data as { fundamentalProviderStatus: { configured: boolean } })
        .fundamentalProviderStatus.configured,
      false,
    );

    const runRes = await harness.requestJson('/screener/run', {
      method: 'POST',
      body: { exchangeScope: 'NSE', logic: 'AND', filters: [] },
    });
    assert.equal(runRes.status, 200);
    const data = runRes.body.data as {
      items: unknown[];
      feedStatus: { configured: boolean; feedMode: string };
      fundamentalProviderStatus: { configured: boolean };
    };
    assert.equal(data.items.length, 0);
    assert.equal(data.feedStatus.configured, false);
    assert.equal(data.feedStatus.feedMode, 'UNCONFIGURED');
    assert.equal(data.fundamentalProviderStatus.configured, false);

    const compareRes = await harness.requestJson('/stocks/compare', {
      method: 'POST',
      body: {
        instruments: [
          { exchange: 'NSE', symbol: 'TCS' },
          { exchange: 'NSE', symbol: 'INFY' },
        ],
        period: '3M',
      },
    });
    assert.equal(compareRes.status, 200);
    const cmpData = compareRes.body.data as {
      items: Array<{ available: boolean; market: { lastPrice: number | null } }>;
      normalizedSeries: unknown[];
    };
    assert.equal(cmpData.items.length, 2);
    assert.equal(cmpData.items[0].available, false);
    assert.equal(cmpData.items[0].market.lastPrice, null);
    assert.equal(cmpData.normalizedSeries.length, 0);
  } finally {
    await harness.close();
  }
});

// ---------------------------------------------------------------------------
// 7, 8, 9, 13, 14. Full Screener Execution, Fundamental Provider, Saved Screens,
// IDOR Ownership, Free vs Paid Quotas & Anti-Spoofing
// ---------------------------------------------------------------------------

test('Phase 7 HTTP: Screener filtering, pagination, provenance, Free vs Paid server enforcement, anti-spoofing, and Saved Screen CRUD + IDOR', async () => {
  const harness = await startTestServer({
    configuredMarket: true,
    fundamentalProvider: createTestFundamentalProvider(),
  });

  try {
    const freeUser = await harness.registerAndLogin('free-screener@example.com', 'FREE');
    const paidUser = await harness.registerAndLogin('paid-screener@example.com', 'PAID');

    // Anti-spoofing: Free user sending spoofed X-Preview-Tier: PAID MUST STILL be blocked from Paid filters
    const spoofedPaidFilter = await harness.requestJson('/screener/run', {
      method: 'POST',
      token: freeUser.token,
      headers: { 'X-Preview-Tier': 'PAID' },
      body: {
        exchangeScope: 'ALL',
        logic: 'AND',
        filters: [{ field: 'macdStatus', operator: 'eq', value: 'BULLISH' }],
      },
    });
    assert.equal(spoofedPaidFilter.status, 403);
    assert.equal(spoofedPaidFilter.body.error?.code, 'SUBSCRIPTION_TIER_REQUIRED');

    // Free user exceeding max 2 filters is rejected server-side
    const tooManyFreeFilters = await harness.requestJson('/screener/run', {
      method: 'POST',
      token: freeUser.token,
      body: {
        filters: [
          { field: 'lastPrice', operator: 'gt', value: 100 },
          { field: 'changePercent', operator: 'gt', value: 0 },
          { field: 'volume', operator: 'gt', value: 1000 },
        ],
      },
    });
    assert.equal(tooManyFreeFilters.status, 403);
    assert.equal(tooManyFreeFilters.body.error?.code, 'SUBSCRIPTION_QUOTA_EXCEEDED');

    // Free user running Top Gainers template on NSE succeeds with provenance intact
    const topGainers = await harness.requestJson('/screener/run', {
      method: 'POST',
      token: freeUser.token,
      body: {
        templateId: 'top-gainers',
        exchangeScope: 'NSE',
        page: 1,
        limit: 1,
      },
    });
    assert.equal(topGainers.status, 200);
    const tgData = topGainers.body.data as {
      items: ScreenerStockResult[];
      pagination: { totalMatched: number; totalPages: number; page: number; limit: number };
      feedStatus: { configured: boolean; feedMode: string };
    };
    assert.equal(tgData.feedStatus.configured, true);
    assert.equal(tgData.feedStatus.feedMode, 'DELAYED');
    assert.equal(tgData.pagination.totalMatched, 2); // TCS (+2.85%) & RELIANCE (+4.10%)
    assert.equal(tgData.pagination.totalPages, 2);
    assert.equal(tgData.items.length, 1);
    assert.equal(tgData.items[0].symbol, 'RELIANCE');
    assert.equal(tgData.items[0].provenance.sourceName, 'Twelve Data (Delayed Test Feed)');
    assert.equal(tgData.items[0].provenance.isDelayed, true);

    // Paid user running fundamental screen "Low Debt-to-Equity" — BSE:HDFCBANK has null fundamentals and MUST NOT match!
    const lowDebt = await harness.requestJson('/screener/run', {
      method: 'POST',
      token: paidUser.token,
      body: { templateId: 'low-debt-to-equity' },
    });
    assert.equal(lowDebt.status, 200);
    const lowDebtItems = (lowDebt.body.data as { items: ScreenerStockResult[] }).items;
    const symbols = lowDebtItems.map((i) => i.symbol);
    assert.deepEqual(symbols, ['TCS', 'INFY', 'RELIANCE']); // sorted asc by debtToEquity (0.08, 0.11, 0.44); HDFCBANK null excluded!

    // Paid user running OR filter across RSI oversold OR high volume
    const orRun = await harness.requestJson('/screener/run', {
      method: 'POST',
      token: paidUser.token,
      body: {
        logic: 'OR',
        filters: [
          { field: 'rsi14', operator: 'lte', value: 30 },
          { field: 'volume', operator: 'gte', value: 5_000_000 },
        ],
      },
    });
    assert.equal(orRun.status, 200);
    const orSymbols = (orRun.body.data as { items: ScreenerStockResult[] }).items
      .map((i) => i.symbol)
      .sort();
    assert.deepEqual(orSymbols, ['INFY', 'RELIANCE']);

    // Saved Screener CRUD + Free quota (max 2) + IDOR ownership protection
    const save1 = await harness.requestJson('/screener/saved', {
      method: 'POST',
      token: freeUser.token,
      body: {
        name: 'NSE Positive Movers',
        description: 'Daily gainers screen',
        exchangeScope: 'NSE',
        logic: 'AND',
        filters: [{ field: 'changePercent', operator: 'gt', value: 0 }],
      },
    });
    assert.equal(save1.status, 201);
    const savedId1 = (save1.body.data as { savedScreener: { id: string } }).savedScreener.id;

    const save2 = await harness.requestJson('/screener/saved', {
      method: 'POST',
      token: freeUser.token,
      body: {
        name: 'Oversold RSI Watch',
        exchangeScope: 'ALL',
        logic: 'AND',
        filters: [{ field: 'rsi14', operator: 'lte', value: 30 }],
      },
    });
    assert.equal(save2.status, 201);

    // 3rd saved screen exceeds FREE quota (max 2)
    const save3 = await harness.requestJson('/screener/saved', {
      method: 'POST',
      token: freeUser.token,
      body: {
        name: 'Third Screen Blocked',
        exchangeScope: 'ALL',
        logic: 'AND',
        filters: [],
      },
    });
    assert.equal(save3.status, 403);
    assert.equal(save3.body.error?.code, 'SUBSCRIPTION_QUOTA_EXCEEDED');

    // IDOR: Paid user CANNOT update or delete Free user's saved screen
    const idorPatch = await harness.requestJson(`/screener/saved/${savedId1}`, {
      method: 'PATCH',
      token: paidUser.token,
      body: { name: 'Hijacked' },
    });
    assert.equal(idorPatch.status, 403);
    assert.equal(idorPatch.body.error?.code, 'FORBIDDEN_RESOURCE_OWNERSHIP');

    const idorDelete = await harness.requestJson(`/screener/saved/${savedId1}`, {
      method: 'DELETE',
      token: paidUser.token,
    });
    assert.equal(idorDelete.status, 403);
    assert.equal(idorDelete.body.error?.code, 'FORBIDDEN_RESOURCE_OWNERSHIP');

    // Owner can update & delete saved screen cleanly
    const ownerPatch = await harness.requestJson(`/screener/saved/${savedId1}`, {
      method: 'PATCH',
      token: freeUser.token,
      body: { name: 'NSE Positive Movers v2' },
    });
    assert.equal(ownerPatch.status, 200);
    assert.equal(
      (ownerPatch.body.data as { savedScreener: { name: string } }).savedScreener.name,
      'NSE Positive Movers v2',
    );

    const ownerDelete = await harness.requestJson(`/screener/saved/${savedId1}`, {
      method: 'DELETE',
      token: freeUser.token,
    });
    assert.equal(ownerDelete.status, 200);
  } finally {
    await harness.close();
  }
});

// ---------------------------------------------------------------------------
// 10, 11 & 13. Watchlist Intelligence (Notes, Sorting, Search, Duplicate Guard,
// Watchlist Compare) + Stock Comparison Tier Quotas
// ---------------------------------------------------------------------------

test('Phase 7 HTTP: Watchlist intelligence (notes, search, sort, duplicate prevention, compare) and comparison quotas', async () => {
  const harness = await startTestServer({
    configuredMarket: true,
    fundamentalProvider: createTestFundamentalProvider(),
  });

  try {
    const freeUser = await harness.registerAndLogin('wl-free@example.com', 'FREE');
    const paidUser = await harness.registerAndLogin('wl-paid@example.com', 'PAID');

    const wlCreate = await harness.requestJson('/watchlists', {
      method: 'POST',
      token: freeUser.token,
      body: { name: 'Core Research' },
    });
    assert.equal(wlCreate.status, 201);
    const wlId = (wlCreate.body.data as { watchlist: { id: string } }).watchlist.id;

    // Add TCS with custom note
    const add1 = await harness.requestJson(`/watchlists/${wlId}/items`, {
      method: 'POST',
      token: freeUser.token,
      body: { exchange: 'NSE', symbol: 'TCS', notes: 'Strong IT margins' },
    });
    assert.equal(add1.status, 201);
    const item1Id = (add1.body.data as { item: { id: string; notes: string } }).item.id;
    assert.equal((add1.body.data as { item: { notes: string } }).item.notes, 'Strong IT margins');

    // Duplicate prevention returns 409
    const dup = await harness.requestJson(`/watchlists/${wlId}/items`, {
      method: 'POST',
      token: freeUser.token,
      body: { exchange: 'NSE', symbol: 'TCS' },
    });
    assert.equal(dup.status, 409);

    // Add HDFCBANK (BSE) with differing history start date
    const add2 = await harness.requestJson(`/watchlists/${wlId}/items`, {
      method: 'POST',
      token: freeUser.token,
      body: { exchange: 'BSE', symbol: 'HDFCBANK', notes: 'Banking core' },
    });
    assert.equal(add2.status, 201);

    // Update custom note via PATCH
    const notePatch = await harness.requestJson(`/watchlists/${wlId}/items/${item1Id}`, {
      method: 'PATCH',
      token: freeUser.token,
      body: { notes: 'Updated Q4 earnings watch' },
    });
    assert.equal(notePatch.status, 200);
    assert.equal(
      (notePatch.body.data as { item: { notes: string } }).item.notes,
      'Updated Q4 earnings watch',
    );

    // IDOR: Other user cannot edit notes or compare user's watchlist
    const idorNote = await harness.requestJson(`/watchlists/${wlId}/items/${item1Id}`, {
      method: 'PATCH',
      token: paidUser.token,
      body: { notes: 'Unauthorized' },
    });
    assert.equal(idorNote.status, 403);

    // Query watchlists with sorting by changePercent desc & search by custom note text
    const sortedRes = await harness.requestJson('/watchlists?sortBy=changePercent&sortDir=desc', {
      token: freeUser.token,
    });
    assert.equal(sortedRes.status, 200);
    const sortedWl = (
      sortedRes.body.data as { watchlists: Array<{ items: Array<{ symbol: string }> }> }
    ).watchlists[0];
    assert.deepEqual(
      sortedWl.items.map((i) => i.symbol),
      ['TCS', 'HDFCBANK'], // +2.85% vs +0.65%
    );

    const searchRes = await harness.requestJson('/watchlists?q=earnings', {
      token: freeUser.token,
    });
    assert.equal(searchRes.status, 200);
    const searchedWl = (
      searchRes.body.data as { watchlists: Array<{ items: Array<{ symbol: string }> }> }
    ).watchlists[0];
    assert.deepEqual(
      searchedWl.items.map((i) => i.symbol),
      ['TCS'],
    );

    // Watchlist comparison succeeds and flags differing historical date ranges
    const wlCompare = await harness.requestJson(`/watchlists/${wlId}/compare`, {
      method: 'POST',
      token: freeUser.token,
      body: { period: '3M' },
    });
    assert.equal(wlCompare.status, 200);
    const cmp = (
      wlCompare.body.data as {
        comparison: {
          items: Array<{ symbol: string; available: boolean }>;
          alignment: { dateRangeMismatchWarning: string | null };
        };
      }
    ).comparison;
    assert.equal(cmp.items.length, 2);
    assert.equal(cmp.items[0].available, true);
    assert.ok(cmp.alignment.dateRangeMismatchWarning?.includes('differed'));

    // Comparison quota: FREE user blocked from comparing 3 instruments; PAID user allowed
    const freeCompare3 = await harness.requestJson('/stocks/compare', {
      method: 'POST',
      token: freeUser.token,
      body: {
        instruments: [
          { exchange: 'NSE', symbol: 'TCS' },
          { exchange: 'NSE', symbol: 'INFY' },
          { exchange: 'NSE', symbol: 'RELIANCE' },
        ],
        period: '3M',
      },
    });
    assert.equal(freeCompare3.status, 403);
    assert.equal(freeCompare3.body.error?.code, 'SUBSCRIPTION_QUOTA_EXCEEDED');

    const paidCompare3 = await harness.requestJson('/stocks/compare', {
      method: 'POST',
      token: paidUser.token,
      body: {
        instruments: [
          { exchange: 'NSE', symbol: 'TCS' },
          { exchange: 'NSE', symbol: 'INFY' },
          { exchange: 'NSE', symbol: 'RELIANCE' },
        ],
        period: '3M',
      },
    });
    assert.equal(paidCompare3.status, 200);
    assert.equal(
      (paidCompare3.body.data as { items: unknown[] }).items.length,
      3,
    );
  } finally {
    await harness.close();
  }
});

// ---------------------------------------------------------------------------
// 15. Verified CSV Export & Formula-Injection Neutralization
// ---------------------------------------------------------------------------

test('Phase 7: Verified CSV export embeds provenance metadata, marks nulls as Unavailable, and neutralizes formula injection', () => {
  assert.equal(sanitizeCsvCell('=HYPERLINK("http://evil")'), `"'=HYPERLINK(""http://evil"")"` );
  assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), `'+SUM(A1:A2)`);
  assert.equal(sanitizeCsvCell(null), 'Unavailable');

  const csv = buildVerifiedScreenerCsv({
    items: [
      {
        instrumentId: 'NSE:TCS',
        exchange: 'NSE',
        symbol: 'TCS',
        companyName: '=Tata, Consultancy',
        sector: 'IT',
        market: {
          lastPrice: 4100,
          previousClose: 4000,
          change: 100,
          changePercent: 2.5,
          open: 4010,
          high: 4120,
          low: 4000,
          volume: 1_500_000,
          turnover: 6_150_000_000,
          high52Week: 4200,
          low52Week: 3200,
          pctFrom52WeekHigh: 2.38,
          pctFrom52WeekLow: 28.13,
        },
        technical: null,
        fundamentals: null,
        freshness: 'DELAYED',
        provenance: {
          sourceId: 'twelvedata-delayed',
          sourceName: 'Twelve Data',
          feedMode: 'DELAYED',
          isLive: false,
          isDelayed: true,
          delayMinutes: 15,
          marketTimestamp: '2026-08-10T10:00:00.000Z',
          fetchedAt: '2026-08-10T10:15:00.000Z',
          disclaimer: 'Delayed',
        },
        dataLimitations: [],
      },
    ],
    pagination: {
      page: 1,
      limit: 20,
      totalMatched: 1,
      totalPages: 1,
      totalCandidatesEvaluated: 1,
      maxCandidatesPerScan: 50,
    },
    appliedQuery: {
      exchangeScope: 'NSE',
      logic: 'AND',
      filters: [],
      templateId: null,
      sortBy: 'changePercent',
      sortDir: 'desc',
      searchQuery: '',
    },
    feedStatus: {
      configured: true,
      providerId: 'twelvedata-delayed',
      providerName: 'Twelve Data',
      feedMode: 'DELAYED',
      freshness: 'DELAYED',
      lastUpdatedAt: '2026-08-10T10:00:00.000Z',
      message: 'OK',
    },
    fundamentalProviderStatus: {
      configured: false,
      providerName: null,
      message: 'Not connected',
    },
    dataLimitations: [],
    nonAdvisoryDisclaimer: 'Research only — not investment advice.',
  });

  assert.match(csv, /# Market Data Source: Twelve Data/);
  assert.match(csv, /# Fundamental Provider: Not Connected/);
  assert.match(csv, /"'=Tata, Consultancy",TCS,NSE,4100/);
  assert.match(csv, /Unavailable/);
});

// ---------------------------------------------------------------------------
// 16. Dedicated Screener Rate Limiting
// ---------------------------------------------------------------------------

test('Phase 7 HTTP: Dedicated screener rate limiter enforces 429 RATE_LIMIT_EXCEEDED on burst traffic', async () => {
  const harness = await startTestServer({ configuredMarket: false, rateLimitMax: 15 });
  try {
    // heavyQueryLimiter maxRequests = Math.max(5, Math.floor(15 * 0.4)) = 6
    let hit429 = false;
    for (let i = 0; i < 8; i++) {
      const res = await harness.requestJson('/screener/run', {
        method: 'POST',
        body: { exchangeScope: 'ALL', filters: [] },
      });
      if (res.status === 429) {
        assert.equal(res.body.error?.code, 'RATE_LIMIT_EXCEEDED');
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, 'Expected 429 RATE_LIMIT_EXCEEDED after exceeding screener burst limit');
  } finally {
    await harness.close();
  }
});
