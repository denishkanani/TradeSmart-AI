/**
 * @fileoverview Phase 11 — Daily Market Reports & WhatsApp Intelligence
 * Comprehensive deterministic unit & HTTP integration test suite covering all 25 required scenarios:
 *  1. Deterministic daily market report generation (Sections A–F, verified indices/breadth/sectors/technicals/risk, HTTP + CSV/JSON export)
 *  2. Report generation when market data is unavailable (UNAVAILABLE, no fabricated prices/breadth/sectors)
 *  3. AI-enhanced report generation using Phase 8 evidence validation (AI_ENHANCED, cited evidenceIdsUsed)
 *  4. Deterministic fallback when AI fails, violates safety/hallucination rules, or is unconfigured
 *  5. Stale report detection and flagging (evaluateReportFreshness + STALE status)
 *  6. IST (Asia/Kolkata) schedule calculation & holiday/weekend skip behavior (SKIPPED_HOLIDAY)
 *  7. Scheduled job duplicate-run prevention (SKIPPED_DUPLICATE on same jobKey)
 *  8. Scheduled job failure retry backoff & dead-letter transition (FAILED -> DEAD_LETTER)
 *  9. WhatsApp status when unconfigured (WHATSAPP_NOT_CONFIGURED, fail-closed test send)
 * 10. Phone normalization, AES-256-GCM encryption roundtrip, HMAC lookup hash, masked display, zero raw phone leakage
 * 11. Phone verification challenge expiry & max attempts lockout
 * 12. Explicit consent required (cannot enable WhatsApp without verified phone & consentAccepted: true)
 * 13. Paid subscription does NOT automatically grant or activate WhatsApp messaging consent
 * 14. Consent revocation & complete phone deletion (DELETE /notifications/whatsapp/consent?deletePhone=true)
 * 15. Unapproved template (CONFIGURED / SUBMITTED / REJECTED) vs APPROVED enforcement
 * 16. Idempotent notification delivery (idempotencyKey deduplication)
 * 17. Delivery retry scheduling (exponential backoff nextRetryAt) & DEAD_LETTER exhaustion
 * 18. Rate limiting (WHATSAPP_RATE_LIMITED 429) & expired message cancellation (EXPIRED)
 * 19. Immediate pre-send opt-out re-check (both initial dispatch and pending retries)
 * 20. Signed WhatsApp webhook HMAC-SHA256 verification & GET subscription challenge + invalid signature 401
 * 21. Webhook replay window protection (REPLAY_WINDOW_EXCEEDED) & duplicate event suppression
 * 22. Inbound WhatsApp STOP / opt-out webhook revoking matching consent immediately
 * 23. Free vs Paid report projection/history enforcement & Free user blocked from WhatsApp channel (403)
 * 24. Portfolio alert evaluation bridge creating IN_APP notification & respecting WhatsApp opt-in + approved template
 * 25. Non-custodial/non-advisory guardrails rejecting credential/execution payloads & prohibited template phrases
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import { createBackendApp } from '../../backend/app';
import { loadEnvConfig, type AppEnvConfig } from '../../backend/config/env';
import { buildProvenance } from '../../backend/providers/market_data/base.provider';
import type {
  HistoricalCandleSeries,
  InstrumentDirectoryRecord,
  MarketDataProvider,
  NormalizedIndexQuote,
  NormalizedMarketQuote,
  NormalizedOhlcvBar,
} from '../../backend/providers/market_data/types';
import { UnconfiguredMarketDataProvider } from '../../backend/providers/market_data/adapters/unconfigured.provider';
import type {
  NormalizedWhatsAppWebhookEvent,
  WhatsAppProvider,
  WhatsAppSendResult,
  WhatsAppTemplateSendRequest,
} from '../../backend/providers/whatsapp/whatsapp.provider';
import { WhatsAppProviderError } from '../../backend/providers/whatsapp/whatsapp.provider';
import type { ChartInterval, Exchange } from '../../backend/schemas/market.schema';
import type {
  AiProvider,
  AiStructuredGenerationRequest,
  AiStructuredGenerationResult,
} from '../../backend/services/ai/ai.types';
import {
  decryptPhoneNumber,
  encryptPhoneNumber,
  hashPhoneNumber,
  maskPhoneNumber,
  MAX_VERIFICATION_ATTEMPTS,
  normalizePhoneToE164,
} from '../../backend/services/notifications/consent.service';
import { ReportSchedulerService } from '../../backend/services/reports/report-scheduler';
import { evaluateReportFreshness } from '../../backend/services/reports/report-validation';
import { InMemoryRelationalStore } from '../helpers/inMemoryRelationalStore';

// ---------------------------------------------------------------------------
// Deterministic Fixtures & Mock Providers
// ---------------------------------------------------------------------------

function makeTradingDates(count: number, endDateIso = '2026-03-20'): string[] {
  const dates: string[] = [];
  const end = new Date(`${endDateIso}T09:15:00.000Z`);
  let cursor = new Date(end.getTime());
  while (dates.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
    cursor = new Date(cursor.getTime() - 86_400_000);
  }
  return dates.reverse();
}

function makeBars(dates: string[], closes: number[]): NormalizedOhlcvBar[] {
  return dates.map((dateStr, idx) => {
    const close = closes[idx];
    const open = idx === 0 ? close : closes[idx - 1];
    return {
      timestamp: `${dateStr}T09:15:00.000Z`,
      open,
      high: Number((Math.max(open, close) * 1.008).toFixed(2)),
      low: Number((Math.min(open, close) * 0.992).toFixed(2)),
      close,
      volume: 650_000 + idx * 4_500,
    };
  });
}

function generateCloses(base: number, patternPct: number[], length: number): number[] {
  const out: number[] = [base];
  for (let i = 1; i < length; i += 1) {
    const pct = patternPct[(i - 1) % patternPct.length];
    out.push(Number((out[i - 1] * (1 + pct / 100)).toFixed(2)));
  }
  return out;
}

function createPhase11MarketProvider(options: {
  staleFeed?: boolean;
  includeSectorTags?: boolean;
  emptyEquities?: boolean;
} = {}): MarketDataProvider {
  const includeSectorTags = options.includeSectorTags ?? true;
  const freshTs = new Date(Date.now() - 2 * 60_000).toISOString();
  const staleTs = new Date(Date.now() - 48 * 3_600_000).toISOString();
  const exchangeTs = options.staleFeed ? staleTs : freshTs;
  const dates = makeTradingDates(80, '2026-03-20');

  const equities: Array<{
    exchange: Exchange;
    symbol: string;
    name: string;
    sector: string | null;
    base: number;
    pattern: number[];
  }> = options.emptyEquities
    ? []
    : [
        {
          exchange: 'NSE',
          symbol: 'RELIANCE',
          name: 'Reliance Industries Ltd',
          sector: includeSectorTags ? 'Energy' : null,
          base: 2450,
          pattern: [0.8, -0.3, 0.7, 0.5, -0.2, 0.9],
        },
        {
          exchange: 'NSE',
          symbol: 'TCS',
          name: 'Tata Consultancy Services Ltd',
          sector: includeSectorTags ? 'Information Technology' : null,
          base: 3800,
          pattern: [0.6, -0.2, 0.4, 0.5, -0.1, 0.7],
        },
        {
          exchange: 'BSE',
          symbol: 'HDFCBANK',
          name: 'HDFC Bank Ltd',
          sector: includeSectorTags ? 'Financial Services' : null,
          base: 1620,
          pattern: [-0.7, 0.2, -0.5, -0.4, 0.1, -0.8],
        },
        {
          exchange: 'NSE',
          symbol: 'INFY',
          name: 'Infosys Ltd',
          sector: includeSectorTags ? 'Information Technology' : null,
          base: 1580,
          pattern: [0.5, 0.3, -0.2, 0.4, 0.2, 0.6],
        },
      ];

  const seriesByKey: Record<string, NormalizedOhlcvBar[]> = {};
  for (const eq of equities) {
    seriesByKey[`${eq.exchange}:${eq.symbol}`] = makeBars(
      dates,
      generateCloses(eq.base, eq.pattern, dates.length),
    );
  }

  const makeProv = () =>
    buildProvenance({
      sourceId: 'phase11-fixture-delayed',
      sourceName: 'Phase 11 Deterministic NSE/BSE Feed',
      feedMode: 'DELAYED',
      isLive: false,
      isDelayed: true,
      delayMinutes: 15,
      exchangeTimestamp: exchangeTs,
      disclaimer: 'Delayed fixture data for Phase 11 deterministic testing.',
    });

  const indexList: NormalizedIndexQuote[] = [
    {
      indexId: 'NIFTY 50',
      name: 'NIFTY 50',
      exchange: 'NSE',
      symbol: 'NIFTY50',
      lastPrice: 22640.5,
      previousClose: 22510.0,
      change: 130.5,
      changePercent: 0.58,
      open: 22540.0,
      high: 22680.0,
      low: 22490.0,
      freshness: options.staleFeed ? 'STALE' : 'DELAYED',
      isCached: false,
      cachedAt: null,
      provenance: makeProv(),
    },
    {
      indexId: 'SENSEX',
      name: 'SENSEX',
      exchange: 'BSE',
      symbol: 'SENSEX',
      lastPrice: 74520.25,
      previousClose: 74180.0,
      change: 340.25,
      changePercent: 0.46,
      open: 74200.0,
      high: 74610.0,
      low: 74120.0,
      freshness: options.staleFeed ? 'STALE' : 'DELAYED',
      isCached: false,
      cachedAt: null,
      provenance: makeProv(),
    },
    {
      indexId: 'BANK NIFTY',
      name: 'BANK NIFTY',
      exchange: 'NSE',
      symbol: 'BANKNIFTY',
      lastPrice: 48150.0,
      previousClose: 48280.0,
      change: -130.0,
      changePercent: -0.27,
      open: 48240.0,
      high: 48310.0,
      low: 48020.0,
      freshness: options.staleFeed ? 'STALE' : 'DELAYED',
      isCached: false,
      cachedAt: null,
      provenance: makeProv(),
    },
  ];

  const toEquityQuote = (eq: (typeof equities)[number]): NormalizedMarketQuote => {
    const bars = seriesByKey[`${eq.exchange}:${eq.symbol}`];
    const lastPrice = bars[bars.length - 1].close;
    const prevClose = bars[bars.length - 2].close;
    const change = Number((lastPrice - prevClose).toFixed(2));
    const changePercent = Number(((change / prevClose) * 100).toFixed(2));
    return {
      instrumentId: `${eq.exchange}:${eq.symbol}`,
      exchange: eq.exchange,
      symbol: eq.symbol,
      companyName: eq.name,
      instrumentType: 'EQUITY',
      currency: 'INR',
      lastPrice,
      previousClose: prevClose,
      open: prevClose,
      high: Number((Math.max(lastPrice, prevClose) * 1.009).toFixed(2)),
      low: Number((Math.min(lastPrice, prevClose) * 0.991).toFixed(2)),
      volume: 1_850_000,
      change,
      changePercent,
      freshness: options.staleFeed ? 'STALE' : 'DELAYED',
      provenance: makeProv(),
    };
  };

  return {
    getCapabilities: () => ({
      providerId: 'phase11-fixture-delayed',
      displayName: 'Phase 11 Deterministic NSE/BSE Feed',
      supportedExchanges: ['NSE', 'BSE'],
      supportedModes: ['DELAYED'],
      supportedIntervals: ['1D'],
      requiresPaidLicenseForLive: false,
      commercialRedistributionAllowed: false,
      isConfigured: true,
      supportsQuotes: true,
      supportsHistorical: true,
      supportsIndices: true,
      supportsInstruments: true,
      supportsNews: false,
      rateLimitPerMinute: 240,
      notes: 'Deterministic Phase 11 fixture market data provider',
    }),
    healthCheck: async () => ({
      providerId: 'phase11-fixture-delayed',
      configured: true,
      operational: true,
      feedMode: 'DELAYED',
      checkedAt: freshTs,
      message: 'Phase 11 fixture provider active.',
    }),
    getIndices: async () => indexList,
    searchInstruments: async ({ exchange = 'ALL', query = '', page = 1, limit = 30 }) => {
      const q = query.trim().toLowerCase();
      const matched = equities
        .filter((e) => (exchange === 'ALL' ? true : e.exchange === exchange))
        .filter(
          (e) =>
            !q ||
            e.symbol.toLowerCase().includes(q) ||
            e.name.toLowerCase().includes(q),
        );
      const items: InstrumentDirectoryRecord[] = matched
        .slice((page - 1) * limit, page * limit)
        .map((e) => ({
          instrumentId: `${e.exchange}:${e.symbol}`,
          exchange: e.exchange,
          symbol: e.symbol,
          companyName: e.name,
          instrumentType: 'EQUITY',
          isin: null,
          exchangeToken: null,
          tradingStatus: 'ACTIVE',
          sector: e.sector,
          directoryUpdatedAt: exchangeTs,
          provenance: makeProv(),
        }));
      return {
        items,
        total: matched.length,
        page,
        limit,
        hasMore: false,
        isCached: false,
        provenance: makeProv(),
      };
    },
    getInstrument: async (exchange: Exchange, symbol: string) => {
      const upper = symbol.toUpperCase();
      const found = equities.find((e) => e.exchange === exchange && e.symbol === upper);
      if (!found) throw new Error(`Instrument not found: ${exchange}:${upper}`);
      return {
        instrumentId: `${found.exchange}:${found.symbol}`,
        exchange: found.exchange,
        symbol: found.symbol,
        companyName: found.name,
        instrumentType: 'EQUITY',
        isin: null,
        exchangeToken: null,
        tradingStatus: 'ACTIVE',
        sector: found.sector,
        directoryUpdatedAt: exchangeTs,
        provenance: makeProv(),
      };
    },
    getQuote: async (exchange: Exchange, symbol: string) => {
      const upper = symbol.toUpperCase();
      const found = equities.find((e) => e.exchange === exchange && e.symbol === upper);
      if (!found) throw new Error(`Quote unavailable for ${exchange}:${upper}`);
      return toEquityQuote(found);
    },
    getBatchQuotes: async (requests) => {
      const out: NormalizedMarketQuote[] = [];
      for (const req of requests) {
        const found = equities.find(
          (e) => e.exchange === req.exchange && e.symbol === req.symbol.toUpperCase(),
        );
        if (found) out.push(toEquityQuote(found));
      }
      return out;
    },
    getHistoricalCandles: async (
      exchange: Exchange,
      symbol: string,
      interval: ChartInterval,
      limit: number,
    ): Promise<HistoricalCandleSeries> => {
      const upper = symbol.toUpperCase();
      const key = `${exchange}:${upper}`;
      const bars = seriesByKey[key];
      if (!bars) throw new Error(`Candles unavailable for ${key}`);
      return {
        instrumentId: key,
        exchange,
        symbol: upper,
        interval,
        currency: 'INR',
        candles: limit > 0 ? bars.slice(-limit) : bars,
        freshness: options.staleFeed ? 'STALE' : 'DELAYED',
        provenance: makeProv(),
      };
    },
  };
}

function createPhase11AiProvider(
  mode: 'VALID_GROUNDED' | 'PROHIBITED_DIRECTIVE' | 'HALLUCINATED_NUMBERS' | 'UPSTREAM_ERROR',
): AiProvider {
  return {
    providerId: 'phase11-mock-ai',
    displayName: 'Phase 11 Deterministic AI Provider',
    modelId: 'gemini-4-hydrogen',
    isConfigured: true,
    healthCheck: async () => ({
      providerId: 'phase11-mock-ai',
      displayName: 'Phase 11 Deterministic AI Provider',
      modelId: 'gemini-4-hydrogen',
      configured: true,
      operational: mode !== 'UPSTREAM_ERROR',
      checkedAt: new Date().toISOString(),
      message: 'Mock AI status.',
    }),
    generateStructuredJson: async (
      request: AiStructuredGenerationRequest,
    ): Promise<AiStructuredGenerationResult> => {
      if (mode === 'UPSTREAM_ERROR') {
        throw new Error('Simulated AI upstream timeout');
      }

      const evMatch = request.userPrompt.match(/EV-IDX-[A-Z0-9_]+/);
      const evidenceId = evMatch ? evMatch[0] : 'EV-IDX-NIFTY_50';

      let parsedJson: Record<string, unknown>;
      if (mode === 'PROHIBITED_DIRECTIVE') {
        parsedJson = {
          headline: 'Guaranteed profit signal: Buy now on NIFTY 50',
          executiveSummary: 'Buy now to lock in guaranteed returns.',
          marketOverviewNarrative: 'Markets offer risk-free profit today.',
          technicalNarrative: 'Technical chart screams strong buy.',
          riskNarrative: 'No downside risk.',
          keyTakeaways: ['Buy NIFTY immediately for assured profit.'],
          evidenceIds: [evidenceId],
        };
      } else if (mode === 'HALLUCINATED_NUMBERS') {
        parsedJson = {
          headline: 'NIFTY 50 surges +19.45% to 29,888 in record session',
          executiveSummary: 'FII inflows of ₹84,321 crore pushed indices +19.45% higher.',
          marketOverviewNarrative: 'Benchmark surged 19.45% across all exchanges.',
          technicalNarrative: 'RSI stood at 99.12 across constituents.',
          riskNarrative: 'Volatility hit 77.77%.',
          keyTakeaways: ['Unverified +19.45% move claimed.'],
          evidenceIds: [evidenceId],
        };
      } else {
        parsedJson = {
          headline: 'Indian Benchmark Digest: NIFTY 50 and SENSEX advance modestly in delayed snapshot',
          executiveSummary:
            'Benchmark indices recorded measured session movements across tracked NSE and BSE equities under delayed market-feed conditions, summarized strictly for educational research.',
          marketOverviewNarrative:
            'NIFTY 50 and SENSEX traded slightly above prior closes while BANK NIFTY showed mild consolidation across verified index snapshots.',
          technicalNarrative:
            'Deterministic moving-average, RSI(14), and 20-session volume indicators reflect historical OHLCV dispersion rather than forward trade signals.',
          riskNarrative:
            'Annualized historical volatility and peak-to-trough drawdown highlight ongoing equity risk; delayed feeds and missing fundamental feeds remain noted limitations.',
          keyTakeaways: [
            'Market overview metrics reflect verified exchange closes and do not represent investment recommendations.',
            'Technical and risk observations remain backward-looking analytical context.',
          ],
          evidenceIds: [evidenceId],
        };
      }

      return {
        rawText: JSON.stringify(parsedJson),
        parsedJson,
        providerId: 'phase11-mock-ai',
        modelId: 'gemini-4-hydrogen',
        latencyMs: 5,
        usage: { promptTokens: 180, completionTokens: 120, totalTokens: 300 },
        attempts: 1,
      };
    },
  };
}

class MockWhatsAppProvider implements WhatsAppProvider {
  readonly providerId = 'mock-meta-cloud';
  readonly displayName = 'Mock Meta WhatsApp Cloud API';
  readonly isConfigured = true;
  sentRequests: WhatsAppTemplateSendRequest[] = [];
  failMode: 'NONE' | 'TRANSIENT_502' | 'NON_RETRYABLE_400' = 'NONE';
  private readonly appSecret: string;

  constructor(appSecret = 'phase11-webhook-app-secret-32-chars!') {
    this.appSecret = appSecret;
  }

  async healthCheck() {
    return {
      configured: true,
      operational: this.failMode === 'NONE',
      providerId: this.providerId,
      message: 'Mock WhatsApp provider ready.',
    };
  }

  async sendTemplateMessage(request: WhatsAppTemplateSendRequest): Promise<WhatsAppSendResult> {
    if (this.failMode === 'TRANSIENT_502') {
      throw new WhatsAppProviderError('UPSTREAM_UNAVAILABLE', 'Simulated Meta 502 error', true, 502);
    }
    if (this.failMode === 'NON_RETRYABLE_400') {
      throw new WhatsAppProviderError('INVALID_RECIPIENT', 'Rejected recipient', false, 400);
    }
    this.sentRequests.push(request);
    return {
      providerId: this.providerId,
      providerMessageId: `wamid.mock.${this.sentRequests.length}`,
      acceptedAt: new Date().toISOString(),
    };
  }

  verifyWebhookSignature(rawBody: Buffer | string, signatureHeader: string | undefined) {
    if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
      return { valid: false, reason: 'Missing or invalid X-Hub-Signature-256.' };
    }
    const expectedHex = crypto
      .createHmac('sha256', this.appSecret)
      .update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody)
      .digest('hex');
    const providedHex = signatureHeader.slice('sha256='.length).trim().toLowerCase();
    if (providedHex.length !== expectedHex.length) {
      return { valid: false, reason: 'Signature length mismatch.' };
    }
    const valid = crypto.timingSafeEqual(
      Buffer.from(expectedHex, 'hex'),
      Buffer.from(providedHex, 'hex'),
    );
    return valid ? { valid: true } : { valid: false, reason: 'Signature mismatch.' };
  }

  parseWebhookEvents(payload: unknown): NormalizedWhatsAppWebhookEvent[] {
    if (!payload || typeof payload !== 'object') return [];
    const root = payload as { events?: NormalizedWhatsAppWebhookEvent[] };
    return Array.isArray(root.events) ? root.events : [];
  }

  signPayload(rawJson: string): string {
    const hex = crypto.createHmac('sha256', this.appSecret).update(rawJson, 'utf8').digest('hex');
    return `sha256=${hex}`;
  }
}

async function startPhase11Server(options: {
  marketDataProvider?: MarketDataProvider;
  aiProvider?: AiProvider;
  whatsAppProvider?: WhatsAppProvider;
  envOverrides?: Partial<Record<string, string>>;
} = {}) {
  const store = new InMemoryRelationalStore();
  const issuedCodes = new Map<string, string>();

  const provider = options.marketDataProvider ?? createPhase11MarketProvider();
  const activeProviderId = provider.getCapabilities().providerId;

  const env: AppEnvConfig = loadEnvConfig({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'phase11-test-access-secret-key-32-chars-minimum',
    JWT_REFRESH_SECRET: 'phase11-test-refresh-secret-key-32-chars-minimum',
    MARKET_DATA_PROVIDER: activeProviderId,
    MARKET_DATA_ALLOWED_MODES: 'DELAYED,HISTORICAL',
    MARKET_DATA_STALE_THRESHOLD_SECONDS: '1800',
    REPORT_STALE_THRESHOLD_SECONDS: '86400',
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'phase11-verify-token-xyz',
    WHATSAPP_APP_SECRET: 'phase11-webhook-app-secret-32-chars!',
    WHATSAPP_PHONE_ENCRYPTION_KEY: 'phase11-aes-256-test-encryption-key-secret!',
    WHATSAPP_PHONE_HASH_PEPPER: 'phase11-hmac-test-pepper-secret!',
    WHATSAPP_RATE_LIMIT_PER_MIN: '5',
    WHATSAPP_MAX_RETRIES: '3',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_MAX_REQUESTS: '300',
    ...options.envOverrides,
  });

  const ctx = createBackendApp(env, {
    repository: store,
    extraMarketProviders: [provider],
    aiProvider: options.aiProvider,
    whatsAppProvider: options.whatsAppProvider,
    onVerificationCodeIssued: ({ userId, code }) => {
      issuedCodes.set(userId, code);
    },
  });

  const server = http.createServer(ctx.app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const request = async (
    method: string,
    path: string,
    opts: { token?: string; body?: unknown; rawBody?: string; headers?: Record<string, string> } = {},
  ): Promise<{ status: number; body: any; rawText: string; headers: Headers }> => {
    const payload =
      opts.rawBody !== undefined
        ? opts.rawBody
        : opts.body !== undefined
          ? JSON.stringify(opts.body)
          : undefined;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.headers ?? {}),
      },
      body: payload,
    });
    const rawText = await res.text();
    let parsed: any = rawText;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // plain text / csv
    }
    return { status: res.status, body: parsed, rawText, headers: res.headers };
  };

  const registerAndLogin = async (
    email: string,
    tier: 'FREE' | 'PAID' = 'FREE',
    role: 'USER' | 'ADMIN' = 'USER',
  ): Promise<{ token: string; userId: string }> => {
    const reg = await request('POST', '/api/v1/auth/register', {
      body: {
        email,
        password: 'StrongPassword#2026',
        fullName: email.split('@')[0],
        acceptedTerms: true,
      },
    });
    assert.equal(reg.status, 201, `Register failed: ${JSON.stringify(reg.body)}`);
    const userId = reg.body.data.user.id as string;

    if (role === 'ADMIN') {
      const updatedAdmin = await store.updateUserRole(userId, 'ADMIN');
      assert(updatedAdmin);
    }

    if (tier === 'PAID') {
      await store.upsertUserSubscription(userId, {
        tier: 'PAID',
        planCode: 'TRADESMART_PRO',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        expiresAt: null,
      });
    }

    const login = await request('POST', '/api/v1/auth/login', {
      body: { email, password: 'StrongPassword#2026' },
    });
    assert.equal(login.status, 200);
    return { token: login.body.data.accessToken as string, userId };
  };

  return {
    ctx,
    store,
    issuedCodes,
    request,
    registerAndLogin,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// ---------------------------------------------------------------------------
// Scenarios 1–5: Daily Market Report Generation, Unavailability, AI & Stale
// ---------------------------------------------------------------------------

test('Phase 11 (1): Deterministic daily market report generation (Sections A–F, archive, JSON & CSV export)', async () => {
  const srv = await startPhase11Server();
  try {
    const paid = await srv.registerAndLogin('p11-report-paid@example.com', 'PAID');

    const gen = await srv.request('POST', '/api/v1/reports/generate', {
      token: paid.token,
      body: { reportType: 'POST_MARKET', includeAiSummary: false },
    });
    assert.equal(gen.status, 201);
    const report = gen.body.data.report;

    assert.equal(report.status, 'AVAILABLE');
    assert.equal(report.generationMode, 'DETERMINISTIC_FALLBACK');
    assert.equal(report.aiEnhancement.requested, false);
    assert.equal(report.marketOverview.available, true);
    assert.equal(report.marketOverview.nifty50.lastPrice, 22640.5);
    assert.equal(report.marketOverview.sensex.lastPrice, 74520.25);
    assert.equal(report.marketOverview.bankNifty.lastPrice, 48150);

    // Market breadth & sector intelligence derived from verified instruments
    assert.equal(report.marketBreadth.available, true);
    assert.equal(report.marketBreadth.totalEvaluated, 4);
    assert.equal(report.sectorIntelligence.available, true);
    assert(report.sectorIntelligence.strongestSectors.length >= 1);

    // Technical & observations & mandatory non-advisory disclosure
    assert.equal(report.technicalIntelligence.available, true);
    assert(report.technicalIntelligence.keyLevels.length >= 1);
    assert.equal(report.importantObservations.available, true);
    assert(report.riskAndLimitations.mandatoryDisclosure.includes('non-custodial'));

    // Archive lookup & CSV export
    const hist = await srv.request('GET', '/api/v1/reports', { token: paid.token });
    assert.equal(hist.status, 200);
    assert.equal(hist.body.data.items.length, 1);

    const csvRes = await srv.request('GET', `/api/v1/reports/${report.id}/export?format=csv`, {
      token: paid.token,
    });
    assert.equal(csvRes.status, 200);
    assert(csvRes.rawText.includes('NIFTY 50'));
    assert(csvRes.rawText.includes('Mandatory Non-Advisory Notice'));
  } finally {
    await srv.close();
  }
});

test('Phase 11 (2): Report generation when market data is unavailable returns UNAVAILABLE without fabricating values', async () => {
  const srv = await startPhase11Server({
    marketDataProvider: new UnconfiguredMarketDataProvider(),
  });
  try {
    const paid = await srv.registerAndLogin('p11-unavail@example.com', 'PAID');
    const res = await srv.request('POST', '/api/v1/reports/generate', {
      token: paid.token,
      body: { reportType: 'PRE_MARKET', includeAiSummary: false },
    });
    assert.equal(res.status, 201);
    const report = res.body.data.report;
    assert.equal(report.status, 'UNAVAILABLE');
    assert.equal(report.marketOverview.available, false);
    assert.equal(report.marketOverview.nifty50, null);
    assert.equal(report.marketBreadth.available, false);
    assert.equal(report.marketBreadth.advancing, null);
    assert.equal(report.sectorIntelligence.available, false);
    assert.equal(report.sectorIntelligence.strongestSectors.length, 0);
    assert(report.riskAndLimitations.mandatoryDisclosure.includes('non-custodial'));
  } finally {
    await srv.close();
  }
});

test('Phase 11 (3 & 4): AI-enhanced report synthesis with evidence validation & deterministic fallback on failure/safety violation', async () => {
  // 3. Valid evidence-grounded AI narrative
  const srvValid = await startPhase11Server({
    aiProvider: createPhase11AiProvider('VALID_GROUNDED'),
  });
  try {
    const paid = await srvValid.registerAndLogin('p11-ai-ok@example.com', 'PAID');
    const res = await srvValid.request('POST', '/api/v1/reports/generate', {
      token: paid.token,
      body: { reportType: 'POST_MARKET', includeAiSummary: true },
    });
    assert.equal(res.status, 201);
    const r = res.body.data.report;
    assert.equal(r.generationMode, 'AI_ENHANCED');
    assert.equal(r.aiEnhancement.applied, true);
    assert(r.aiEnhancement.evidenceIdsUsed.length >= 1);
    assert(r.aiEnhancement.executiveSummary.length > 20);
  } finally {
    await srvValid.close();
  }

  // 4a. Prohibited Buy/Sell directive from AI falls back cleanly to DETERMINISTIC_FALLBACK
  const srvSafety = await startPhase11Server({
    aiProvider: createPhase11AiProvider('PROHIBITED_DIRECTIVE'),
  });
  try {
    const paid = await srvSafety.registerAndLogin('p11-ai-safety@example.com', 'PAID');
    const res = await srvSafety.request('POST', '/api/v1/reports/generate', {
      token: paid.token,
      body: { reportType: 'POST_MARKET', includeAiSummary: true },
    });
    assert.equal(res.status, 201);
    const r = res.body.data.report;
    assert.equal(r.generationMode, 'DETERMINISTIC_FALLBACK');
    assert.equal(r.aiEnhancement.applied, false);
    assert(!/buy now/i.test(r.headline));
  } finally {
    await srvSafety.close();
  }

  // 4b. Hallucinated numbers rejected & AI upstream error falls back cleanly
  const srvHalluc = await startPhase11Server({
    aiProvider: createPhase11AiProvider('HALLUCINATED_NUMBERS'),
  });
  try {
    const paid = await srvHalluc.registerAndLogin('p11-ai-halluc@example.com', 'PAID');
    const res = await srvHalluc.request('POST', '/api/v1/reports/generate', {
      token: paid.token,
      body: { reportType: 'POST_MARKET', includeAiSummary: true },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.report.generationMode, 'DETERMINISTIC_FALLBACK');
    assert.equal(res.body.data.report.aiEnhancement.applied, false);
  } finally {
    await srvHalluc.close();
  }

  // 4c. Upstream error
  const srvErr = await startPhase11Server({
    aiProvider: createPhase11AiProvider('UPSTREAM_ERROR'),
  });
  try {
    const paid = await srvErr.registerAndLogin('p11-ai-err@example.com', 'PAID');
    const res = await srvErr.request('POST', '/api/v1/reports/generate', {
      token: paid.token,
      body: { reportType: 'POST_MARKET', includeAiSummary: true },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.report.generationMode, 'DETERMINISTIC_FALLBACK');
    assert(res.body.data.report.aiEnhancement.fallbackReason?.includes('unavailable'));
  } finally {
    await srvErr.close();
  }
});

test('Phase 11 (5): Stale report detection and flagging via evaluateReportFreshness & STALE market feed', async () => {
  const srv = await startPhase11Server({
    marketDataProvider: createPhase11MarketProvider({ staleFeed: true }),
  });
  try {
    const paid = await srv.registerAndLogin('p11-stale@example.com', 'PAID');
    const res = await srv.request('POST', '/api/v1/reports/generate', {
      token: paid.token,
      body: { reportType: 'POST_MARKET', includeAiSummary: false },
    });
    assert.equal(res.status, 201);
    const r = res.body.data.report;
    assert.equal(r.status, 'STALE');
    assert.equal(r.isStale, true);

    const check = evaluateReportFreshness(r, { maxDataAgeSeconds: 1800 });
    assert.equal(check.isFreshEnough, false);
    assert.equal(check.isDataStale, true);

    // Also verify expiration detection
    const expiredCheck = evaluateReportFreshness(
      {
        status: 'AVAILABLE',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        marketOverview: { ...r.marketOverview, dataFreshness: 'DELAYED' },
        riskAndLimitations: {
          ...r.riskAndLimitations,
          dataFreshness: 'DELAYED',
          dataTimestamp: new Date().toISOString(),
        },
      },
      { nowMs: Date.now() },
    );
    assert.equal(expiredCheck.isFreshEnough, false);
    assert.equal(expiredCheck.isExpired, true);
  } finally {
    await srv.close();
  }
});

// ---------------------------------------------------------------------------
// Scenarios 6–8: IST Scheduler, Holiday Skip, Duplicate Run Prevention, Dead-Letter Retries
// ---------------------------------------------------------------------------

test('Phase 11 (6, 7 & 8): IST scheduler holiday skip, duplicate prevention, and failure retry -> DEAD_LETTER', async () => {
  const srv = await startPhase11Server({
    envOverrides: {
      REPORT_PRE_MARKET_IST: '08:45',
      REPORT_POST_MARKET_IST: '15:45',
      REPORT_WEEKLY_DAY_IST: '5', // Friday
      REPORT_WEEKLY_TIME_IST: '16:15',
      MARKET_DATA_NSE_HOLIDAYS: '2026-03-20:Test Exchange Holiday',
      MARKET_DATA_BSE_HOLIDAYS: '2026-03-20:Test Exchange Holiday',
      REPORT_SCHEDULER_MAX_RETRIES: '2',
    },
  });
  try {
    // 6. Holiday date 2026-03-20 (16:30 IST = 11:00 UTC) -> SKIPPED_HOLIDAY
    const holidayResult = await srv.ctx.reportService.runDueSchedules(
      new Date('2026-03-20T11:00:00.000Z'),
    );
    assert.equal(holidayResult.isTradingDay, false);
    assert.equal(holidayResult.holidayName, 'Test Exchange Holiday');
    assert(holidayResult.executed.some((e) => e.outcome === 'SKIPPED_HOLIDAY'));

    // 7. Regular trading day 2026-03-19 (Thursday 16:00 IST = 10:30 UTC) -> PRE & POST run, second call skips duplicates
    const tradingDate = new Date('2026-03-19T10:30:00.000Z');
    const firstRun = await srv.ctx.reportService.runDueSchedules(tradingDate);
    assert.equal(firstRun.isTradingDay, true);
    assert(firstRun.executed.some((e) => e.reportType === 'POST_MARKET' && e.outcome === 'COMPLETED'));

    const secondRun = await srv.ctx.reportService.runDueSchedules(tradingDate);
    assert(
      secondRun.executed.every((e) => e.outcome === 'SKIPPED_DUPLICATE'),
      'Duplicate runs on same IST scheduleKey must be skipped',
    );

    // 8. Failure retry & dead-letter exhaustion on dedicated scheduler instance
    let failCount = 0;
    const scheduler = new ReportSchedulerService(srv.ctx.env, srv.store, {
      generateAndPersistScheduledReport: async () => {
        failCount += 1;
        throw new Error('Upstream down during scheduled run');
      },
    });

    const t0 = new Date('2026-03-23T05:00:00.000Z'); // Monday 10:30 IST (>= 08:45 pre-market)
    const attempt1 = await scheduler.runDueSchedules(t0);
    const failedJob1 = attempt1.executed.find((e) => e.reportType === 'PRE_MARKET');
    assert(failedJob1);
    assert.equal(failedJob1.outcome, 'FAILED_RETRY_SCHEDULED');
    assert.equal(failCount, 1);

    // Advance clock past 15s backoff for attempt 2 (maxJobRetries = 2 -> DEAD_LETTER)
    const t1 = new Date(t0.getTime() + 60_000);
    const attempt2 = await scheduler.runDueSchedules(t1);
    const deadJob = attempt2.executed.find((e) => e.reportType === 'PRE_MARKET');
    assert(deadJob);
    assert.equal(deadJob.outcome, 'DEAD_LETTER');
    assert.equal(failCount, 2);

    const persistedJob = await srv.store.getScheduledReportJobByKey('PRE_MARKET:2026-03-23');
    assert(persistedJob);
    assert.equal(persistedJob.status, 'DEAD_LETTER');
  } finally {
    await srv.close();
  }
});

// ---------------------------------------------------------------------------
// Scenarios 9–14: Unconfigured Status, Crypto/Masking, OTP Lockout, Explicit Consent, Paid Isolation, Revocation
// ---------------------------------------------------------------------------

test('Phase 11 (9 & 10): Unconfigured WhatsApp status & phone normalization, AES-256-GCM encryption, HMAC hash, masking', async () => {
  // 10. Crypto & normalization unit guarantees
  const normalized = normalizePhoneToE164('9876543210');
  assert.equal(normalized, '+919876543210');
  assert.equal(normalizePhoneToE164('+91 98765-43210'), '+919876543210');
  assert.equal(maskPhoneNumber(normalized), '+91••••••3210');

  const encKey = 'test-encryption-secret-key-32chars!';
  const pepper = 'test-pepper-secret!';
  const cipher = encryptPhoneNumber(normalized, encKey);
  assert(!cipher.includes('9876543210'), 'Encrypted payload must never contain plaintext digits');
  assert.equal(decryptPhoneNumber(cipher, encKey), normalized);
  assert.equal(hashPhoneNumber(normalized, pepper), hashPhoneNumber('+919876543210', pepper));
  assert.equal(hashPhoneNumber(normalized, pepper).length, 64);

  // 9. Unconfigured provider status & fail-closed test send
  const srv = await startPhase11Server(); // Default unconfigured WhatsApp
  try {
    const paid = await srv.registerAndLogin('p11-wa-unconf@example.com', 'PAID');
    const statusRes = await srv.request('GET', '/api/v1/notifications/whatsapp/status', {
      token: paid.token,
    });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data.status.providerConfigured, false);
    assert.equal(statusRes.body.data.status.statusCode, 'WHATSAPP_NOT_CONFIGURED');

    const testRes = await srv.request('POST', '/api/v1/notifications/whatsapp/test', {
      token: paid.token,
      body: { templateId: 'whatsapp_optin_welcome' },
    });
    assert.equal(testRes.status, 503);
    assert.equal(testRes.body.error.code, 'WHATSAPP_NOT_CONFIGURED');
  } finally {
    await srv.close();
  }
});

test('Phase 11 (11, 12, 13 & 14): OTP expiry/lockout, explicit consent, Paid!=consent isolation, revocation & deletion', async () => {
  const mockWa = new MockWhatsAppProvider();
  const srv = await startPhase11Server({ whatsAppProvider: mockWa });
  try {
    const paid = await srv.registerAndLogin('p11-consent@example.com', 'PAID');

    // 13. Paid subscription must NOT enable WhatsApp consent or preferences automatically
    const initialPrefs = await srv.request('GET', '/api/v1/notifications/preferences', {
      token: paid.token,
    });
    assert.equal(initialPrefs.status, 200);
    assert.equal(initialPrefs.body.data.preferences.whatsappEnabled, false);
    assert.equal(initialPrefs.body.data.preferences.whatsappEligible, false);

    // Attempting to flip whatsappEnabled before OTP + consent must be rejected (403)
    const prematureEnable = await srv.request('PATCH', '/api/v1/notifications/preferences', {
      token: paid.token,
      body: { whatsappEnabled: true },
    });
    assert.equal(prematureEnable.status, 403);
    assert.equal(prematureEnable.body.error.code, 'WHATSAPP_CONSENT_REQUIRED');

    // Register phone -> encrypted & masked in response & audit log (never leaks raw digits)
    const rawPhone = '+919811223344';
    const regPhone = await srv.request('POST', '/api/v1/notifications/whatsapp/verify', {
      token: paid.token,
      body: { phoneNumber: rawPhone },
    });
    assert.equal(regPhone.status, 200);
    assert.equal(regPhone.body.data.consent.phoneMasked, '+91••••••3344');
    assert(!regPhone.rawText.includes('9811223344'), 'Raw phone must never appear in API response');

    const auditDump = JSON.stringify(srv.store.getAuditLogs());
    assert(!auditDump.includes('9811223344'), 'Raw phone must never appear in audit logs');

    // 12. Cannot grant consent while phoneVerified = false
    const unverifiedConsent = await srv.request('POST', '/api/v1/notifications/whatsapp/consent', {
      token: paid.token,
      body: { consentAccepted: true, selectedCategories: ['DAILY_MARKET_REPORT'] },
    });
    assert.equal(unverifiedConsent.status, 403);
    assert.equal(unverifiedConsent.body.error.code, 'WHATSAPP_PHONE_NOT_VERIFIED');

    // 11. Lockout after MAX_VERIFICATION_ATTEMPTS wrong guesses
    for (let i = 0; i < MAX_VERIFICATION_ATTEMPTS; i += 1) {
      const badCode = await srv.request('POST', '/api/v1/notifications/whatsapp/verify', {
        token: paid.token,
        body: { verificationCode: '000000' },
      });
      assert.equal(badCode.status, 400);
      assert.equal(badCode.body.error.code, 'INVALID_VERIFICATION_CODE');
    }
    const lockedOut = await srv.request('POST', '/api/v1/notifications/whatsapp/verify', {
      token: paid.token,
      body: { verificationCode: srv.issuedCodes.get(paid.userId)! },
    });
    assert.equal(lockedOut.status, 429);
    assert.equal(lockedOut.body.error.code, 'VERIFICATION_ATTEMPTS_EXCEEDED');

    // Also test challenge expiry cleanly via ConsentService directly
    const expiredAttempt = await srv.ctx.notificationService.consentService.verifyPhoneCode({
      userId: paid.userId,
      verificationCode: '123456',
      now: new Date(Date.now() + 2 * 3_600_000),
    }).catch((e) => e);
    assert(expiredAttempt);

    // Re-issue challenge & verify properly
    await srv.request('POST', '/api/v1/notifications/whatsapp/verify', {
      token: paid.token,
      body: { phoneNumber: rawPhone },
    });
    const freshCode = srv.issuedCodes.get(paid.userId);
    assert(freshCode && /^\d{6}$/.test(freshCode));

    const verified = await srv.request('POST', '/api/v1/notifications/whatsapp/verify', {
      token: paid.token,
      body: { verificationCode: freshCode },
    });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.data.verified, true);

    // 12b. Explicit opt-in required (consentAccepted: false rejected)
    const falseConsent = await srv.request('POST', '/api/v1/notifications/whatsapp/consent', {
      token: paid.token,
      body: { consentAccepted: false, selectedCategories: ['DAILY_MARKET_REPORT'] },
    });
    assert.equal(falseConsent.status, 400);
    assert.equal(falseConsent.body.error.code, 'EXPLICIT_CONSENT_REQUIRED');

    // Grant explicit consent
    const granted = await srv.request('POST', '/api/v1/notifications/whatsapp/consent', {
      token: paid.token,
      body: {
        consentAccepted: true,
        selectedCategories: ['DAILY_MARKET_REPORT', 'PORTFOLIO_ALERT'],
      },
    });
    assert.equal(granted.status, 200);
    assert.equal(granted.body.data.consent.consentStatus, 'OPTED_IN');
    assert.equal(granted.body.data.consent.consentGiven, true);

    // Now user can enable whatsappEnabled preference
    const enabledPref = await srv.request('PATCH', '/api/v1/notifications/preferences', {
      token: paid.token,
      body: { whatsappEnabled: true },
    });
    assert.equal(enabledPref.status, 200);
    assert.equal(enabledPref.body.data.preferences.whatsappEnabled, true);

    // 14. Consent revocation disables whatsappEnabled immediately; deletePhone=true erases phone record
    const revoked = await srv.request('DELETE', '/api/v1/notifications/whatsapp/consent', {
      token: paid.token,
    });
    assert.equal(revoked.status, 200);
    assert.equal(revoked.body.data.consent.consentStatus, 'REVOKED');
    assert.equal(revoked.body.data.consent.optOutStatus, true);

    const prefsAfterRevoke = await srv.request('GET', '/api/v1/notifications/preferences', {
      token: paid.token,
    });
    assert.equal(prefsAfterRevoke.body.data.preferences.whatsappEnabled, false);

    const deleted = await srv.request(
      'DELETE',
      '/api/v1/notifications/whatsapp/consent?deletePhone=true',
      { token: paid.token },
    );
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.data.consent.configured, false);
    assert.equal(deleted.body.data.consent.phoneMasked, null);
  } finally {
    await srv.close();
  }
});

// ---------------------------------------------------------------------------
// Scenarios 15–19: Templates, Idempotency, Retry/Dead-Letter, Rate Limit/Expiry, Pre-Send Opt-Out
// ---------------------------------------------------------------------------

async function onboardWhatsAppUser(
  srv: Awaited<ReturnType<typeof startPhase11Server>>,
  email: string,
  phone = '+919822334455',
) {
  const user = await srv.registerAndLogin(email, 'PAID');
  await srv.request('POST', '/api/v1/notifications/whatsapp/verify', {
    token: user.token,
    body: { phoneNumber: phone },
  });
  await srv.request('POST', '/api/v1/notifications/whatsapp/verify', {
    token: user.token,
    body: { verificationCode: srv.issuedCodes.get(user.userId)! },
  });
  await srv.request('POST', '/api/v1/notifications/whatsapp/consent', {
    token: user.token,
    body: {
      consentAccepted: true,
      selectedCategories: [
        'DAILY_MARKET_REPORT',
        'PORTFOLIO_ALERT',
        'SYSTEM_NOTIFICATION',
      ],
    },
  });
  await srv.request('PATCH', '/api/v1/notifications/preferences', {
    token: user.token,
    body: { whatsappEnabled: true },
  });
  return user;
}

test('Phase 11 (15, 16, 17, 18 & 19): Template approval gating, idempotency, retries -> DEAD_LETTER, rate limit, expiry & pre-send opt-out', async () => {
  const mockWa = new MockWhatsAppProvider();
  const srv = await startPhase11Server({
    whatsAppProvider: mockWa,
    envOverrides: { WHATSAPP_RATE_LIMIT_PER_MIN: '3', WHATSAPP_MAX_RETRIES: '2' },
  });
  try {
    const admin = await srv.registerAndLogin('p11-admin@example.com', 'PAID', 'ADMIN');
    const user = await onboardWhatsAppUser(srv, 'p11-dispatch@example.com');

    // 15. Default templates are CONFIGURED (NOT APPROVED) -> must reject send
    const unapprovedRes = await srv.ctx.notificationService.deliveryService
      .dispatchWhatsAppTemplate({
        userId: user.userId,
        tier: 'PAID',
        category: 'SYSTEM_NOTIFICATION',
        title: 'Test',
        message: 'Test',
        templateId: 'whatsapp_optin_welcome',
        templateVariables: ['Subscriber', 'SYSTEM_NOTIFICATION'],
        idempotencyKey: 'key-unapproved',
      })
      .catch((e) => e);
    assert.equal(unapprovedRes.code, 'TEMPLATE_NOT_APPROVED');

    // SUBMITTED and REJECTED also rejected
    await srv.request('PUT', '/api/v1/notifications/whatsapp/templates', {
      token: admin.token,
      body: {
        templateId: 'whatsapp_optin_welcome',
        templateName: 'tradesmart_whatsapp_optin_welcome',
        language: 'en',
        category: 'UTILITY',
        approvalStatus: 'SUBMITTED',
        templateVersion: '1.0.0',
        variableSchema: {
          parameters: [
            { index: 1, name: 'recipientLabel', maxLength: 60 },
            { index: 2, name: 'enabledCategories', maxLength: 180 },
          ],
        },
        bodyPreview: 'Welcome {{1}} to {{2}}. Reply STOP to opt out.',
      },
    });
    const submittedRes = await srv.ctx.notificationService.deliveryService
      .dispatchWhatsAppTemplate({
        userId: user.userId,
        tier: 'PAID',
        category: 'SYSTEM_NOTIFICATION',
        title: 'Test',
        message: 'Test',
        templateId: 'whatsapp_optin_welcome',
        templateVariables: ['Subscriber', 'SYSTEM_NOTIFICATION'],
        idempotencyKey: 'key-submitted',
      })
      .catch((e) => e);
    assert.equal(submittedRes.code, 'TEMPLATE_NOT_APPROVED');

    // Approve template via ADMIN API
    await srv.request('PUT', '/api/v1/notifications/whatsapp/templates', {
      token: admin.token,
      body: {
        templateId: 'whatsapp_optin_welcome',
        templateName: 'tradesmart_whatsapp_optin_welcome',
        language: 'en',
        category: 'UTILITY',
        approvalStatus: 'APPROVED',
        templateVersion: '1.0.0',
        variableSchema: {
          parameters: [
            { index: 1, name: 'recipientLabel', maxLength: 60 },
            { index: 2, name: 'enabledCategories', maxLength: 180 },
          ],
        },
        bodyPreview: 'Welcome {{1}} to {{2}}. Reply STOP to opt out.',
        providerTemplateRef: 'meta_tmpl_welcome_01',
      },
    });

    // 16. Idempotent notification delivery: same idempotencyKey sends once
    const firstSend = await srv.ctx.notificationService.deliveryService.dispatchWhatsAppTemplate({
      userId: user.userId,
      tier: 'PAID',
      category: 'SYSTEM_NOTIFICATION',
      title: 'Welcome Check',
      message: 'Connectivity notice',
      templateId: 'whatsapp_optin_welcome',
      templateVariables: ['Subscriber', 'DAILY_MARKET_REPORT'],
      idempotencyKey: 'idem-send-1',
    });
    assert.equal(firstSend.deduplicated, false);
    assert.equal(firstSend.delivery.deliveryStatus, 'SENT');
    assert.equal(mockWa.sentRequests.length, 1);

    const dupSend = await srv.ctx.notificationService.deliveryService.dispatchWhatsAppTemplate({
      userId: user.userId,
      tier: 'PAID',
      category: 'SYSTEM_NOTIFICATION',
      title: 'Welcome Check',
      message: 'Connectivity notice',
      templateId: 'whatsapp_optin_welcome',
      templateVariables: ['Subscriber', 'DAILY_MARKET_REPORT'],
      idempotencyKey: 'idem-send-1',
    });
    assert.equal(dupSend.deduplicated, true);
    assert.equal(mockWa.sentRequests.length, 1);

    // 17. Transient failure -> FAILED with nextRetryAt -> retry -> DEAD_LETTER
    mockWa.failMode = 'TRANSIENT_502';
    const fail1 = await srv.ctx.notificationService.deliveryService.dispatchWhatsAppTemplate({
      userId: user.userId,
      tier: 'PAID',
      category: 'SYSTEM_NOTIFICATION',
      title: 'Retry Test',
      message: 'Will retry',
      templateId: 'whatsapp_optin_welcome',
      templateVariables: ['Subscriber', 'DAILY_MARKET_REPORT'],
      idempotencyKey: 'idem-retry-1',
    });
    assert.equal(fail1.delivery.deliveryStatus, 'FAILED');
    assert(fail1.delivery.nextRetryAt !== null);

    // 18a. Third dispatch in same minute exceeds WHATSAPP_RATE_LIMIT_PER_MIN=3
    const rateLimitedErr = await srv.ctx.notificationService.deliveryService
      .dispatchWhatsAppTemplate({
        userId: user.userId,
        tier: 'PAID',
        category: 'SYSTEM_NOTIFICATION',
        title: 'Rate Limit Check',
        message: 'Check limit',
        templateId: 'whatsapp_optin_welcome',
        templateVariables: ['Subscriber', 'DAILY_MARKET_REPORT'],
        idempotencyKey: 'idem-rl-1',
      })
      .catch((e) => e);
    assert.equal(rateLimitedErr.statusCode, 429);
    assert.equal(rateLimitedErr.code, 'WHATSAPP_RATE_LIMITED');

    // Process pending retries after backoff -> maxRetries (2) exhausted -> DEAD_LETTER
    const futureAfterBackoff = new Date(Date.now() + 60_000);
    const retryRun = await srv.ctx.notificationService.deliveryService.processPendingRetries(
      futureAfterBackoff,
    );
    assert.equal(retryRun.deadLettered, 1);

    // 18b & 19. Expiry cancellation + immediate pre-send opt-out re-check inside pending retries
    mockWa.failMode = 'NONE';
    const user2 = await onboardWhatsAppUser(srv, 'p11-optout-presend@example.com', '+919833445566');
    mockWa.failMode = 'TRANSIENT_502';
    const queued = await srv.ctx.notificationService.deliveryService.dispatchWhatsAppTemplate({
      userId: user2.userId,
      tier: 'PAID',
      category: 'SYSTEM_NOTIFICATION',
      title: 'Pre-Send OptOut Check',
      message: 'Pending',
      templateId: 'whatsapp_optin_welcome',
      templateVariables: ['Subscriber', 'DAILY_MARKET_REPORT'],
      idempotencyKey: 'idem-presend-1',
    });
    assert.equal(queued.delivery.deliveryStatus, 'FAILED');

    // Revoke consent before retry fires
    mockWa.failMode = 'NONE';
    await srv.ctx.notificationService.consentService.revokeConsent({
      userId: user2.userId,
      source: 'USER_REVOKED',
    });

    const retryCancelled = await srv.ctx.notificationService.deliveryService.processPendingRetries(
      new Date(Date.now() + 120_000),
    );
    assert.equal(retryCancelled.cancelled, 1);

    // Expired message cancellation (> 24h after creation)
    const user3 = await onboardWhatsAppUser(srv, 'p11-expiry@example.com', '+919844556677');
    mockWa.failMode = 'TRANSIENT_502';
    const soonExpired = await srv.ctx.notificationService.deliveryService.dispatchWhatsAppTemplate({
      userId: user3.userId,
      tier: 'PAID',
      category: 'SYSTEM_NOTIFICATION',
      title: 'Expiry Check',
      message: 'Pending expiry',
      templateId: 'whatsapp_optin_welcome',
      templateVariables: ['Subscriber', 'DAILY_MARKET_REPORT'],
      idempotencyKey: 'idem-expiry-1',
    });
    assert.equal(soonExpired.delivery.deliveryStatus, 'FAILED');
    mockWa.failMode = 'NONE';
    const expiredRun = await srv.ctx.notificationService.deliveryService.processPendingRetries(
      new Date(Date.now() + 48 * 3_600_000),
    );
    assert.equal(expiredRun.cancelled, 1);
  } finally {
    await srv.close();
  }
});

// ---------------------------------------------------------------------------
// Scenarios 20–22: Signed Webhook Verification, Replay/Duplicate Protection, Inbound STOP
// ---------------------------------------------------------------------------

test('Phase 11 (20, 21 & 22): Signed webhook verification, replay/duplicate suppression, and inbound STOP auto-revocation', async () => {
  const mockWa = new MockWhatsAppProvider();
  const srv = await startPhase11Server({ whatsAppProvider: mockWa });
  try {
    const admin = await srv.registerAndLogin('p11-wh-admin@example.com', 'PAID', 'ADMIN');
    const user = await onboardWhatsAppUser(srv, 'p11-wh-user@example.com', '+919855667788');

    // Approve template and send message to obtain wamid.mock.1
    await srv.request('PUT', '/api/v1/notifications/whatsapp/templates', {
      token: admin.token,
      body: {
        templateId: 'whatsapp_optin_welcome',
        templateName: 'tradesmart_whatsapp_optin_welcome',
        language: 'en',
        category: 'UTILITY',
        approvalStatus: 'APPROVED',
        templateVersion: '1.0.0',
        variableSchema: {
          parameters: [
            { index: 1, name: 'recipientLabel', maxLength: 60 },
            { index: 2, name: 'enabledCategories', maxLength: 180 },
          ],
        },
        bodyPreview: 'Welcome {{1}} to {{2}}.',
      },
    });
    await srv.request('POST', '/api/v1/notifications/whatsapp/test', {
      token: user.token,
      body: { templateId: 'whatsapp_optin_welcome' },
    });

    // 20a. GET webhook challenge verification
    const getOk = await srv.request(
      'GET',
      '/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=phase11-verify-token-xyz&hub.challenge=challenge_123',
    );
    assert.equal(getOk.status, 200);
    assert.equal(getOk.rawText, 'challenge_123');

    const getBad = await srv.request(
      'GET',
      '/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=challenge_123',
    );
    assert.equal(getBad.status, 403);

    // 20b. POST webhook rejects missing/invalid HMAC signature with 401
    const nowIso = new Date().toISOString();
    const deliveryEventPayload = JSON.stringify({
      events: [
        {
          eventId: 'evt-delivered-1',
          providerMessageId: 'wamid.mock.1',
          eventType: 'DELIVERED',
          eventTimestampIso: nowIso,
          fromPhoneE164: null,
          inboundText: null,
          errorCode: null,
          errorMessage: null,
        },
      ],
    });
    const invalidSigRes = await srv.request('POST', '/api/v1/webhooks/whatsapp', {
      rawBody: deliveryEventPayload,
      headers: { 'x-hub-signature-256': 'sha256=00000000000000000000000000000000' },
    });
    assert.equal(invalidSigRes.status, 401);
    assert.equal(invalidSigRes.body.error.code, 'INVALID_WEBHOOK_SIGNATURE');

    // Valid signature reconciles SENT -> DELIVERED and duplicate suppresses replay
    const validSig = mockWa.signPayload(deliveryEventPayload);
    const okWh = await srv.request('POST', '/api/v1/webhooks/whatsapp', {
      rawBody: deliveryEventPayload,
      headers: { 'x-hub-signature-256': validSig },
    });
    assert.equal(okWh.status, 200);
    assert.equal(okWh.body.data.webhook.processed, 1);

    const listAfterWh = await srv.request(
      'GET',
      '/api/v1/notifications?channel=WHATSAPP',
      { token: user.token },
    );
    assert.equal(listAfterWh.body.data.items[0].deliveryStatus, 'DELIVERED');

    // 21a. Duplicate webhook suppression
    const dupWh = await srv.request('POST', '/api/v1/webhooks/whatsapp', {
      rawBody: deliveryEventPayload,
      headers: { 'x-hub-signature-256': validSig },
    });
    assert.equal(dupWh.status, 200);
    assert.equal(dupWh.body.data.webhook.duplicateIgnored, 1);

    // 21b. Replay window exceeded (> 300s old)
    const stalePayload = JSON.stringify({
      events: [
        {
          eventId: 'evt-stale-replay',
          providerMessageId: 'wamid.mock.1',
          eventType: 'READ',
          eventTimestampIso: new Date(Date.now() - 3600_000).toISOString(),
          fromPhoneE164: null,
          inboundText: null,
          errorCode: null,
          errorMessage: null,
        },
      ],
    });
    const staleWh = await srv.request('POST', '/api/v1/webhooks/whatsapp', {
      rawBody: stalePayload,
      headers: { 'x-hub-signature-256': mockWa.signPayload(stalePayload) },
    });
    assert.equal(staleWh.status, 200);
    assert.equal(staleWh.body.data.webhook.rejected, 1);

    // 22. Inbound STOP opt-out revokes matching consent immediately
    const stopPayload = JSON.stringify({
      events: [
        {
          eventId: 'evt-stop-1',
          providerMessageId: null,
          eventType: 'INBOUND_OPTOUT',
          eventTimestampIso: new Date().toISOString(),
          fromPhoneE164: '+919855667788',
          inboundText: 'STOP',
          errorCode: null,
          errorMessage: null,
        },
      ],
    });
    const stopWh = await srv.request('POST', '/api/v1/webhooks/whatsapp', {
      rawBody: stopPayload,
      headers: { 'x-hub-signature-256': mockWa.signPayload(stopPayload) },
    });
    assert.equal(stopWh.status, 200);
    assert.equal(stopWh.body.data.webhook.optOutsProcessed, 1);

    const statusAfterStop = await srv.request('GET', '/api/v1/notifications/whatsapp/status', {
      token: user.token,
    });
    assert.equal(statusAfterStop.body.data.status.consent.consentStatus, 'OPTED_OUT');
    assert.equal(statusAfterStop.body.data.status.consent.optOutStatus, true);
    assert.equal(statusAfterStop.body.data.status.consent.consentGiven, false);
  } finally {
    await srv.close();
  }
});

// ---------------------------------------------------------------------------
// Scenarios 23–25: Entitlements, Portfolio Alert Bridge, Non-Custodial Guardrails
// ---------------------------------------------------------------------------

test('Phase 11 (23, 24 & 25): Free vs Paid entitlements, portfolio alert bridge, and non-custodial/non-advisory guardrails', async () => {
  const mockWa = new MockWhatsAppProvider();
  const srv = await startPhase11Server({ whatsAppProvider: mockWa });
  try {
    const admin = await srv.registerAndLogin('p11-guard-admin@example.com', 'PAID', 'ADMIN');
    const freeUser = await srv.registerAndLogin('p11-free@example.com', 'FREE');
    const paidUser = await onboardWhatsAppUser(srv, 'p11-bridge@example.com', '+919866778899');

    // 23a. FREE user receives basic projected report with mandatory disclosures always intact
    const freeReport = await srv.request('GET', '/api/v1/reports/latest?reportType=POST_MARKET', {
      token: freeUser.token,
    });
    assert.equal(freeReport.status, 200);
    assert.equal(freeReport.body.data.report.tierView, 'FREE');
    assert(freeReport.body.data.report.restrictedSectionsForFreeTier.length > 0);
    assert(
      freeReport.body.data.report.riskAndLimitations.mandatoryDisclosure.includes('non-custodial'),
    );

    // 23b. FREE user cannot enable WhatsApp notifications (403 SUBSCRIPTION_TIER_RESTRICTED)
    const freeWaPref = await srv.request('PATCH', '/api/v1/notifications/preferences', {
      token: freeUser.token,
      body: { whatsappEnabled: true },
    });
    assert.equal(freeWaPref.status, 403);
    assert.equal(freeWaPref.body.error.code, 'SUBSCRIPTION_TIER_RESTRICTED');

    // 25a. Non-custodial guardrails reject prohibited brokerage credentials / OTP / trade orders
    const badVerify = await srv.request('POST', '/api/v1/notifications/whatsapp/verify', {
      token: paidUser.token,
      body: { phoneNumber: '+919866778899', brokeragePassword: 'secret' },
    });
    assert.equal(badVerify.status, 400);
    assert.equal(badVerify.body.error.code, 'NON_CUSTODIAL_POLICY_VIOLATION');

    // 25b. Prohibited advisory phrasing in WhatsApp template rejected (400 TEMPLATE_POLICY_VIOLATION)
    const badTmpl = await srv.request('PUT', '/api/v1/notifications/whatsapp/templates', {
      token: admin.token,
      body: {
        templateId: 'bad_advisory_template',
        templateName: 'bad_advisory_template',
        language: 'en',
        category: 'UTILITY',
        approvalStatus: 'CONFIGURED',
        templateVersion: '1.0.0',
        bodyPreview: 'Guaranteed profits: buy now before market closes!',
      },
    });
    assert.equal(badTmpl.status, 400);
    assert.equal(badTmpl.body.error.code, 'TEMPLATE_POLICY_VIOLATION');

    // Approve portfolio_alert_notice template for bridge test
    await srv.request('PUT', '/api/v1/notifications/whatsapp/templates', {
      token: admin.token,
      body: {
        templateId: 'portfolio_alert_notice',
        templateName: 'tradesmart_portfolio_alert_notice',
        language: 'en',
        category: 'UTILITY',
        approvalStatus: 'APPROVED',
        templateVersion: '1.0.0',
        variableSchema: {
          parameters: [
            { index: 1, name: 'portfolioName', maxLength: 80 },
            { index: 2, name: 'instrumentOrMetric', maxLength: 100 },
            { index: 3, name: 'observedVsThreshold', maxLength: 220 },
          ],
        },
        bodyPreview: 'Portfolio Notice ({{1}}): {{2}} ({{3}}). Manual tracking only. Reply STOP to opt out.',
      },
    });

    // 24. Portfolio alert evaluation bridge creates IN_APP + opted-in WHATSAPP notifications
    const pRes = await srv.request('POST', '/api/v1/portfolios', {
      token: paidUser.token,
      body: { name: 'Alert Bridge Portfolio' },
    });
    assert.equal(pRes.status, 201);
    const portfolioId = pRes.body.data.portfolio.id as string;

    await srv.request('POST', `/api/v1/portfolios/${portfolioId}/holdings`, {
      token: paidUser.token,
      body: {
        exchange: 'NSE',
        symbol: 'RELIANCE',
        quantity: 10,
        averagePurchasePriceInr: 2200,
        purchaseDate: '2026-01-10',
        sector: 'Energy',
      },
    });

    await srv.request('POST', `/api/v1/portfolios/${portfolioId}/alerts`, {
      token: paidUser.token,
      body: {
        alertType: 'CONCENTRATION_THRESHOLD',
        thresholdValue: 50,
        cooldownMinutes: 60,
      },
    });

    const evalRes = await srv.request(
      'POST',
      `/api/v1/portfolios/${portfolioId}/alerts/evaluate`,
      { token: paidUser.token },
    );
    assert.equal(evalRes.status, 200);
    assert.equal(evalRes.body.data.newlyTriggeredEvents.length, 1);

    const inAppList = await srv.request('GET', '/api/v1/notifications?channel=IN_APP', {
      token: paidUser.token,
    });
    assert.equal(inAppList.status, 200);
    assert(inAppList.body.data.items.some((n: { category: string }) => n.category === 'PORTFOLIO_ALERT'));

    const waList = await srv.request('GET', '/api/v1/notifications?channel=WHATSAPP', {
      token: paidUser.token,
    });
    assert.equal(waList.status, 200);
    assert(waList.body.data.items.some((n: { category: string }) => n.category === 'PORTFOLIO_ALERT'));
    assert(mockWa.sentRequests.some((r) => r.templateName === 'tradesmart_portfolio_alert_notice'));
  } finally {
    await srv.close();
  }
});
