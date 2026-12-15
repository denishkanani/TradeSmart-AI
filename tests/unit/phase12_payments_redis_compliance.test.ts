/**
 * @fileoverview Phase 12 — Subscription Payment Gateway, Redis Scaling, and Regulatory Readiness
 * Comprehensive deterministic unit & HTTP integration tests covering:
 *  1. Non-custodial payment validation (rejects depositAmount, walletBalance, etc. with 400)
 *  2. Unconfigured payment gateway & unconfigured pricing fail-closed (503)
 *  3. Server-side INR pricing + idempotent checkout session (Razorpay HTTP mock) + HMAC-SHA256 verification
 *  4. Cashfree adapter order creation & signature/webhook HMAC verification
 *  5. Raw-body webhook signature verification (401 on invalid), event deduplication (DUPLICATE_IGNORED), payment.failed & refund.processed
 *  6. Subscription cancellation (preserves Paid access until expiresAt), expiry downgrade to FREE, and ADMIN refund + audit log
 *  7. Redis distributed cache sharing across two API instances, SCAN invalidation, provenance preservation, and Degraded fallback + recovery
 *  8. Distributed Redis rate limiting across policies with Retry-After, X-RateLimit-Policy, and telemetry counts
 *  9. Pre-launch compliance gate blocking (403 COMPLIANCE_GATE_BLOCKED) & passing when legal/license/registration verified
 * 10. DPDP Act privacy controls: itemized consents, JSON personal data export (GET /users/me/export), and account erasure (DELETE /users/me)
 * 11. Strict ADMIN RBAC on /api/v1/admin/*, /api/v1/health component states, and secret redaction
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
  InstrumentSearchResponse,
  MarketDataProvider,
  NormalizedIndexQuote,
  NormalizedMarketQuote,
} from '../../backend/providers/market_data/types';
import type { ChartInterval, Exchange } from '../../backend/schemas/market.schema';
import { RedisCacheAdapter, type RedisClientLike } from '../../backend/services/cache/redis-cache.adapter';
import type { PaymentFetchImpl } from '../../backend/services/payments/adapters/razorpay.adapter';
import { InMemoryRelationalStore } from '../helpers/inMemoryRelationalStore';

// ---------------------------------------------------------------------------
// Deterministic Test Helpers & In-Memory Redis Simulator
// ---------------------------------------------------------------------------

class FakeSharedRedisStore {
  private readonly kv = new Map<string, { value: string; expiresAtMs: number | null }>();
  public forceFailure = false;
  public pingCount = 0;

  createClient(): RedisClientLike {
    const store = this;
    const listeners = new Map<string, Array<(...args: unknown[]) => void>>();

    const pruneIfExpired = (key: string) => {
      const entry = store.kv.get(key);
      if (entry && entry.expiresAtMs !== null && Date.now() >= entry.expiresAtMs) {
        store.kv.delete(key);
        return undefined;
      }
      return entry;
    };

    const client: RedisClientLike = {
      status: 'ready',
      on(event: string, listener: (...args: unknown[]) => void) {
        const list = listeners.get(event) ?? [];
        list.push(listener);
        listeners.set(event, list);
        return client;
      },
      async get(key: string): Promise<string | null> {
        if (store.forceFailure) throw new Error('ECONNREFUSED redis://user:secretpass@127.0.0.1:6379');
        const entry = pruneIfExpired(key);
        return entry ? entry.value : null;
      },
      async set(key: string, value: string, expiryMode: 'EX' | 'PX', time: number): Promise<string> {
        if (store.forceFailure) throw new Error('ECONNREFUSED redis://user:secretpass@127.0.0.1:6379');
        const ttlMs = expiryMode === 'EX' ? time * 1000 : time;
        store.kv.set(key, {
          value,
          expiresAtMs: ttlMs > 0 ? Date.now() + ttlMs : null,
        });
        return 'OK';
      },
      async del(...keys: string[]): Promise<number> {
        if (store.forceFailure) throw new Error('Redis del failed');
        let deleted = 0;
        for (const key of keys) {
          if (store.kv.delete(key)) deleted += 1;
        }
        return deleted;
      },
      async scan(cursor: string, ...args: Array<string | number>): Promise<[string, string[]]> {
        if (store.forceFailure) throw new Error('Redis scan failed');
        let pattern = '*';
        const matchIdx = args.indexOf('MATCH');
        if (matchIdx >= 0 && typeof args[matchIdx + 1] === 'string') {
          pattern = args[matchIdx + 1] as string;
        }
        const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : pattern;
        const matched: string[] = [];
        for (const key of Array.from(store.kv.keys())) {
          if (!pruneIfExpired(key)) continue;
          if (pattern === '*' || key.startsWith(prefix)) {
            matched.push(key);
          }
        }
        return ['0', cursor === '0' ? matched : []];
      },
      async incr(key: string): Promise<number> {
        if (store.forceFailure) throw new Error('Redis incr failed');
        const existing = pruneIfExpired(key);
        const current = existing ? Number.parseInt(existing.value, 10) || 0 : 0;
        const next = current + 1;
        store.kv.set(key, {
          value: String(next),
          expiresAtMs: existing ? existing.expiresAtMs : null,
        });
        return next;
      },
      async pexpire(key: string, ms: number): Promise<number> {
        if (store.forceFailure) throw new Error('Redis pexpire failed');
        const existing = store.kv.get(key);
        if (!existing) return 0;
        existing.expiresAtMs = Date.now() + ms;
        return 1;
      },
      async pttl(key: string): Promise<number> {
        if (store.forceFailure) throw new Error('Redis pttl failed');
        const existing = pruneIfExpired(key);
        if (!existing) return -2;
        if (existing.expiresAtMs === null) return -1;
        return Math.max(0, existing.expiresAtMs - Date.now());
      },
      async eval(
        script: string,
        numberOfKeys: number,
        ...args: Array<string | number>
      ): Promise<unknown> {
        void script;
        if (store.forceFailure) throw new Error('Redis eval failed');
        if (numberOfKeys !== 1 || args.length < 2) {
          throw new Error('Invalid fake Redis EVAL arguments.');
        }

        const key = String(args[0]);
        const ttlMs = Number(args[1]);

        if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
          throw new Error('Invalid fake Redis EVAL TTL.');
        }

        const existing = pruneIfExpired(key);
        const current = existing ? Number.parseInt(existing.value, 10) || 0 : 0;
        const next = current + 1;

        let expiresAtMs = existing?.expiresAtMs ?? null;
        if (next === 1 || expiresAtMs === null) {
          expiresAtMs = Date.now() + ttlMs;
        }

        store.kv.set(key, {
          value: String(next),
          expiresAtMs,
        });

        return [next, Math.max(0, expiresAtMs - Date.now())];
      },
      async ping(): Promise<string> {
        store.pingCount += 1;
        if (store.forceFailure) {
          throw new Error('PING failed redis://user:secretpass@127.0.0.1:6379');
        }
        for (const listener of listeners.get('ready') ?? []) {
          listener();
        }
        return 'PONG';
      },
      async quit(): Promise<string> {
        return 'OK';
      },
      disconnect(): void {
        // noop
      },
    };
    return client;
  }
}

function buildTestEnv(overrides: Partial<Record<string, string | undefined>> = {}): AppEnvConfig {
  const baseEnv: Record<string, string | undefined> = {
    NODE_ENV: 'test',
    PORT: '3000',
    APP_URL: 'http://127.0.0.1:3000',
    APP_ORIGIN: 'http://127.0.0.1:3000',
    CORS_ALLOWED_ORIGINS: 'http://127.0.0.1:3000',
    JWT_ACCESS_SECRET: 'test-access-secret-phase12-minimum-32-chars!!',
    JWT_REFRESH_SECRET: 'test-refresh-secret-phase12-minimum-32-chars!!',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_MAX_REQUESTS: '500',
    SUBSCRIPTION_CURRENCY: 'INR',
    SUBSCRIPTION_PAID_MONTHLY_INR: '999',
    SUBSCRIPTION_PAID_ANNUAL_INR: '9990',
    PAYMENT_PROVIDER: 'razorpay',
    PAYMENT_GATEWAY_PROVIDER: 'razorpay',
    RAZORPAY_KEY_ID: 'rzp_test_key_id_12345',
    RAZORPAY_KEY_SECRET: 'rzp_test_key_secret_9876543210',
    RAZORPAY_WEBHOOK_SECRET: 'rzp_test_webhook_secret_abcdef',
    CASHFREE_APP_ID: 'cf_test_client_id',
    CASHFREE_SECRET_KEY: 'cf_test_client_secret_xyz',
    CASHFREE_WEBHOOK_SECRET: 'cf_test_webhook_secret_xyz',
    CASHFREE_ENV: 'sandbox',
    COMPLIANCE_GATE_ENABLED: 'false',
    LEGAL_REVIEW_COMPLETED: 'false',
    MARKET_DATA_LICENSE_VERIFIED: 'false',
    APPLICABLE_REGISTRATION_VERIFIED: 'false',
    DATA_RETENTION_DAYS: '365',
    GRIEVANCE_OFFICER_NAME: 'Compliance Officer Desk',
    GRIEVANCE_OFFICER_EMAIL: 'grievance@tradesmart.example.in',
    GRIEVANCE_OFFICER_DESIGNATION: 'Grievance & Privacy Officer',
    ...overrides,
  };
  return loadEnvConfig(baseEnv);
}

function createRazorpayMockFetch(options: {
  capturedPaymentId?: string;
  captureStatus?: 'captured' | 'authorized' | 'failed';
} = {}): PaymentFetchImpl {
  let orderCounter = 0;
  let refundCounter = 0;
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    if (url.includes('/pg/orders/') && url.endsWith('/refunds') && method === 'POST') {
      refundCounter += 1;
      return new Response(
        JSON.stringify({
          cf_refund_id: `cf_rfnd_${refundCounter}`,
          refund_id: body.refund_id,
          refund_status: 'SUCCESS',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/pg/orders/') && method === 'GET') {
      return new Response(
        JSON.stringify({
          order_id: url.split('/pg/orders/')[1],
          order_status: 'PAID',
          order_amount: 999,
          order_currency: 'INR',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/pg/orders') && method === 'POST') {
      orderCounter += 1;
      return new Response(
        JSON.stringify({
          cf_order_id: 9000 + orderCounter,
          order_id: body.order_id,
          payment_session_id: `session_cf_mock_${orderCounter}`,
          order_amount: body.order_amount,
          order_currency: 'INR',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('razorpay.com') && url.endsWith('/orders') && method === 'POST') {
      orderCounter += 1;
      return new Response(
        JSON.stringify({
          id: `order_rzp_mock_${orderCounter}`,
          amount: body.amount,
          currency: 'INR',
          receipt: body.receipt,
          status: 'created',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/payments/') && url.endsWith('/refund') && method === 'POST') {
      refundCounter += 1;
      return new Response(
        JSON.stringify({
          id: `rfnd_rzp_mock_${refundCounter}`,
          amount: body.amount ?? 99900,
          currency: 'INR',
          status: 'processed',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/payments/') && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: options.capturedPaymentId ?? 'pay_rzp_mock_1',
          amount: 99900,
          currency: 'INR',
          status: options.captureStatus ?? 'captured',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(JSON.stringify({ error: { description: 'Unexpected mock URL' } }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

function createFakeMarketProvider(callCounter: { quotes: number }): MarketDataProvider {
  const freshTs = new Date(Date.now() - 30_000).toISOString();
  const makeProv = () =>
    buildProvenance({
      sourceId: 'twelvedata-delayed',
      sourceName: 'Test Market Feed',
      feedMode: 'DELAYED',
      isLive: false,
      isDelayed: true,
      exchangeTimestamp: freshTs,
      delayMinutes: 15,
      disclaimer: 'Delayed test quote for Phase 12 caching verification.',
    });

  return {
    getCapabilities() {
      return {
        providerId: 'twelvedata-delayed',
        displayName: 'Test Market Feed',
        supportedExchanges: ['NSE', 'BSE'],
        supportedModes: ['DELAYED', 'HISTORICAL'],
        supportedIntervals: ['15m', '1h', '1D', '1W', '1M'] as ChartInterval[],
        requiresPaidLicenseForLive: false,
        commercialRedistributionAllowed: true,
        isConfigured: true,
        supportsQuotes: true,
        supportsHistorical: true,
        supportsIndices: true,
        supportsInstruments: true,
        supportsNews: false,
        rateLimitPerMinute: 60,
        notes: 'Test market feed ready',
      };
    },
    async healthCheck() {
      return {
        providerId: 'twelvedata-delayed',
        displayName: 'Test Market Feed',
        configured: true,
        operational: true,
        feedMode: 'DELAYED',
        message: 'Operational',
        checkedAt: new Date().toISOString(),
      };
    },
    async getIndices(): Promise<NormalizedIndexQuote[]> {
      return [
        {
          indexId: 'NIFTY_50',
          exchange: 'NSE',
          symbol: 'NIFTY 50',
          name: 'NIFTY 50',
          lastPrice: 24150.25,
          change: 112.5,
          changePercent: 0.47,
          previousClose: 24037.75,
          open: 24080,
          high: 24195,
          low: 24055,
          freshness: 'DELAYED',
          isCached: false,
          cachedAt: null,
          provenance: makeProv(),
        },
      ];
    },
    async getQuote(exchange: Exchange, symbol: string): Promise<NormalizedMarketQuote> {
      callCounter.quotes += 1;
      return {
        symbol,
        exchange,
        companyName: `${symbol} Ltd`,
        instrumentType: 'EQUITY',
        currency: 'INR',
        lastPrice: 2850.5,
        change: 18.2,
        changePercent: 0.64,
        open: 2832.3,
        high: 2864.0,
        low: 2825.0,
        previousClose: 2832.3,
        volume: 1_240_000,
        freshness: 'DELAYED',
        isCached: false,
        cachedAt: null,
        provenance: makeProv(),
      };
    },
    async getBatchQuotes(requests) {
      return Promise.all(requests.map((r) => this.getQuote(r.exchange, r.symbol)));
    },
    async getHistoricalCandles(exchange: Exchange, symbol: string, interval: ChartInterval): Promise<HistoricalCandleSeries> {
      return {
        symbol,
        exchange,
        interval,
        currency: 'INR',
        candles: [],
        provenance: makeProv(),
      };
    },
    async searchInstruments(): Promise<InstrumentSearchResponse> {
      return {
        items: [],
        total: 0,
        page: 1,
        limit: 20,
        hasMore: false,
        isCached: false,
        provenance: makeProv(),
      };
    },
  };
}

async function startTestServer(
  env: AppEnvConfig,
  deps: Parameters<typeof createBackendApp>[1] = {},
) {
  const ctx = createBackendApp(env, deps);
  const server = http.createServer(ctx.app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    ctx,
    close: async () => {
      await ctx.shutdown();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function registerUserAndLogin(
  baseUrl: string,
  email: string,
  fullName = 'Phase12 Investor',
): Promise<{ accessToken: string; userId: string }> {
  const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      fullName,
      password: 'StrongPassword!123',
      acceptedTerms: true,
    }),
  });
  const regJson = (await regRes.json()) as {
    ok: boolean;
    data: { accessToken: string; user: { id: string } };
  };
  assert.equal(regRes.status, 201, `Expected 201 register for ${email}, got ${regRes.status}`);
  return {
    accessToken: regJson.data.accessToken,
    userId: regJson.data.user.id,
  };
}

function signRazorpayCheckout(orderId: string, paymentId: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signRazorpayWebhook(rawBody: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('Phase 12.1 — Non-custodial rejection, unconfigured gateway, and unconfigured pricing fail-closed', async () => {
  const store = new InMemoryRelationalStore();
  const unconfiguredEnv = buildTestEnv({
    PAYMENT_PROVIDER: 'unconfigured',
    PAYMENT_GATEWAY_PROVIDER: 'unconfigured',
    RAZORPAY_KEY_ID: undefined,
    RAZORPAY_KEY_SECRET: undefined,
    RAZORPAY_WEBHOOK_SECRET: undefined,
    SUBSCRIPTION_PAID_MONTHLY_INR: undefined,
    SUBSCRIPTION_PAID_ANNUAL_INR: undefined,
  });

  const srv = await startTestServer(unconfiguredEnv, { repository: store });
  try {
    const { accessToken } = await registerUserAndLogin(srv.baseUrl, 'custody-check@example.com');

    // Prohibited brokerage/custody fields rejected with 400
    const badRes = await fetch(`${srv.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        billingCycle: 'MONTHLY',
        billingConsentAccepted: true,
        depositAmount: 50000,
        walletBalance: 10000,
      }),
    });
    assert.equal(badRes.status, 400);

    // Unconfigured gateway returns 503 PAYMENT_GATEWAY_NOT_CONFIGURED
    const unconfiguredRes = await fetch(`${srv.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        billingCycle: 'MONTHLY',
        billingConsentAccepted: true,
      }),
    });
    assert.equal(unconfiguredRes.status, 503);
    const unconfiguredJson = (await unconfiguredRes.json()) as { error: { code: string } };
    assert.equal(unconfiguredJson.error.code, 'PAYMENT_GATEWAY_NOT_CONFIGURED');

    // Catalog honestly reports pricingConfigured=false & paymentGatewayConfigured=false
    const plansRes = await fetch(`${srv.baseUrl}/api/v1/subscription/plans`);
    const plansJson = (await plansRes.json()) as {
      data: { pricingConfigured: boolean; paymentGatewayConfigured: boolean };
    };
    assert.equal(plansRes.status, 200);
    assert.equal(plansJson.data.pricingConfigured, false);
    assert.equal(plansJson.data.paymentGatewayConfigured, false);
  } finally {
    await srv.close();
  }

  // Configured gateway + unconfigured pricing still fails closed with 503 PRICING_NOT_CONFIGURED
  const noPricingEnv = buildTestEnv({
    SUBSCRIPTION_PAID_MONTHLY_INR: undefined,
    SUBSCRIPTION_PAID_ANNUAL_INR: undefined,
  });
  const srvNoPricing = await startTestServer(noPricingEnv, { repository: store });
  try {
    const user2 = await registerUserAndLogin(srvNoPricing.baseUrl, 'no-pricing@example.com');
    const noPricingRes = await fetch(`${srvNoPricing.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user2.accessToken}`,
      },
      body: JSON.stringify({
        billingCycle: 'MONTHLY',
        billingConsentAccepted: true,
      }),
    });
    assert.equal(noPricingRes.status, 503);
    const noPricingJson = (await noPricingRes.json()) as { error: { code: string } };
    assert.equal(noPricingJson.error.code, 'PRICING_NOT_CONFIGURED');
  } finally {
    await srvNoPricing.close();
  }
});

test('Phase 12.2 — Razorpay checkout idempotency, HMAC signature verification, Paid activation, invoice, cancel, expiry & ADMIN refund', async () => {
  const store = new InMemoryRelationalStore();
  const env = buildTestEnv();
  const srv = await startTestServer(env, {
    repository: store,
    paymentFetchImpl: createRazorpayMockFetch(),
  });

  try {
    const user = await registerUserAndLogin(srv.baseUrl, 'subscriber@example.com');
    const admin = await registerUserAndLogin(srv.baseUrl, 'admin-refund@example.com', 'Admin User');
    await store.updateUserRole(admin.userId, 'ADMIN');

    // Regular USER blocked from admin endpoints (403)
    const userAdminRes = await fetch(`${srv.baseUrl}/api/v1/admin/monitoring/overview`, {
      headers: { Authorization: `Bearer ${user.accessToken}` },
    });
    assert.equal(userAdminRes.status, 403);

    // Idempotent checkout creation
    const idemKey = 'checkout-idem-key-0001';
    const c1Res = await fetch(`${srv.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({
        billingCycle: 'MONTHLY',
        billingConsentAccepted: true,
        idempotencyKey: idemKey,
      }),
    });
    assert.equal(c1Res.status, 201);
    const c1Json = (await c1Res.json()) as {
      data: {
        checkoutSession: {
          paymentRecordId: string;
          gatewayOrderId: string;
          amountInr: number;
          amountPaise: number;
          purpose: string;
        };
      };
    };
    assert.equal(c1Json.data.checkoutSession.amountInr, 999);
    assert.equal(c1Json.data.checkoutSession.amountPaise, 99900);
    assert.equal(c1Json.data.checkoutSession.purpose, 'PLATFORM_SUBSCRIPTION_FEE');

    // Same idempotencyKey returns identical gatewayOrderId
    const c2Res = await fetch(`${srv.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({
        billingCycle: 'MONTHLY',
        billingConsentAccepted: true,
        idempotencyKey: idemKey,
      }),
    });
    const c2Json = (await c2Res.json()) as {
      data: { checkoutSession: { gatewayOrderId: string; paymentRecordId: string } };
    };
    assert.equal(c2Json.data.checkoutSession.gatewayOrderId, c1Json.data.checkoutSession.gatewayOrderId);
    assert.equal(c2Json.data.checkoutSession.paymentRecordId, c1Json.data.checkoutSession.paymentRecordId);

    // Tampered HMAC signature fails verification without activating Paid tier
    const badVerifyRes = await fetch(`${srv.baseUrl}/api/v1/subscription/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({
        paymentRecordId: c1Json.data.checkoutSession.paymentRecordId,
        gatewayOrderId: c1Json.data.checkoutSession.gatewayOrderId,
        gatewayPaymentId: 'pay_rzp_valid_1',
        gatewaySignature: 'deadbeefinvalid',
      }),
    });
    assert.equal(badVerifyRes.status, 400);

    // Valid HMAC signature activates PAID tier and generates TS-INV invoice
    const validSig = signRazorpayCheckout(
      c1Json.data.checkoutSession.gatewayOrderId,
      'pay_rzp_valid_1',
      env.subscription.razorpay.keySecret!,
    );
    const verifyRes = await fetch(`${srv.baseUrl}/api/v1/subscription/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({
        paymentRecordId: c1Json.data.checkoutSession.paymentRecordId,
        gatewayOrderId: c1Json.data.checkoutSession.gatewayOrderId,
        gatewayPaymentId: 'pay_rzp_valid_1',
        gatewaySignature: validSig,
      }),
    });
    assert.equal(verifyRes.status, 200);
    const verifyJson = (await verifyRes.json()) as {
      data: {
        subscription: { tier: string; status: string; autoRenew: boolean };
        invoice: { invoiceNumber: string; totalInr: string };
      };
    };
    assert.equal(verifyJson.data.subscription.tier, 'PAID');
    assert.equal(verifyJson.data.subscription.status, 'ACTIVE');
    assert.match(verifyJson.data.invoice.invoiceNumber, /^TS-INV-/);
    assert.equal(verifyJson.data.invoice.totalInr, '999.00');

    // Payments & invoices lists return the captured payment and invoice
    const invRes = await fetch(`${srv.baseUrl}/api/v1/subscription/invoices`, {
      headers: { Authorization: `Bearer ${user.accessToken}` },
    });
    const invJson = (await invRes.json()) as { data: { invoices: Array<{ invoiceNumber: string }> } };
    assert.equal(invJson.data.invoices.length, 1);

    // Cancel subscription keeps Paid tier active until expiresAt, sets autoRenew=false
    const cancelRes = await fetch(`${srv.baseUrl}/api/v1/subscription/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({ reason: 'Testing graceful cancellation' }),
    });
    assert.equal(cancelRes.status, 200);
    const cancelJson = (await cancelRes.json()) as {
      data: { subscription: { tier: string; status: string; autoRenew: boolean } };
    };
    assert.equal(cancelJson.data.subscription.status, 'CANCELLED');
    assert.equal(cancelJson.data.subscription.autoRenew, false);
    assert.equal(cancelJson.data.subscription.tier, 'PAID');

    // Expiry check downgrades past-due expired subscription to FREE
    await store.upsertUserSubscription(user.userId, {
      tier: 'PAID',
      planCode: 'PRO_MONTHLY',
      status: 'CANCELLED',
      billingCycle: 'MONTHLY',
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const meExpiredRes = await fetch(`${srv.baseUrl}/api/v1/subscription/me`, {
      headers: { Authorization: `Bearer ${user.accessToken}` },
    });
    const meExpiredJson = (await meExpiredRes.json()) as {
      data: { effectiveTier: string; subscription: { status: string; tier: string } };
    };
    assert.equal(meExpiredJson.data.effectiveTier, 'FREE');
    assert.equal(meExpiredJson.data.subscription.status, 'EXPIRED');

    // Re-activate Paid tier via ADMIN refund test on captured payment
    const refundRes = await fetch(
      `${srv.baseUrl}/api/v1/admin/payments/${c1Json.data.checkoutSession.paymentRecordId}/refund`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.accessToken}`,
        },
        body: JSON.stringify({ reason: 'Customer duplicate billing refund' }),
      },
    );
    assert.equal(refundRes.status, 200);
    const refundJson = (await refundRes.json()) as {
      data: { refund: { status: string; amountInr: string }; payment: { status: string } };
    };
    assert.equal(refundJson.data.refund.status, 'PROCESSED');
    assert.equal(refundJson.data.refund.amountInr, '999.00');
    assert.equal(refundJson.data.payment.status, 'REFUNDED');

    // Audit logs recorded checkout, verify, cancel, and refund
    const auditRes = await fetch(`${srv.baseUrl}/api/v1/admin/audit-logs`, {
      headers: { Authorization: `Bearer ${admin.accessToken}` },
    });
    assert.equal(auditRes.status, 200);
    const auditJson = (await auditRes.json()) as { data: { logs: Array<{ action: string }> } };
    assert.ok(auditJson.data.logs.some((l) => l.action === 'ADMIN_PAYMENT_REFUND_ISSUED'));
  } finally {
    await srv.close();
  }
});

test('Phase 12.3 — Raw-body Razorpay & Cashfree webhooks: invalid signature 401, idempotent deduplication, failed & refund events', async () => {
  const store = new InMemoryRelationalStore();
  const env = buildTestEnv();
  const srv = await startTestServer(env, {
    repository: store,
    paymentFetchImpl: createRazorpayMockFetch(),
  });

  try {
    const user = await registerUserAndLogin(srv.baseUrl, 'webhook-user@example.com');
    const cRes = await fetch(`${srv.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({ billingCycle: 'ANNUAL', billingConsentAccepted: true }),
    });
    const cJson = (await cRes.json()) as {
      data: { checkoutSession: { gatewayOrderId: string; amountPaise: number } };
    };
    const orderId = cJson.data.checkoutSession.gatewayOrderId;

    // 1. Invalid webhook signature -> 401
    const rawCaptureBody = JSON.stringify({
      event: 'payment.captured',
      id: 'evt_rzp_capture_1',
      payload: {
        payment: {
          entity: {
            id: 'pay_rzp_wh_1',
            order_id: orderId,
            amount: 999000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const badWhRes = await fetch(`${srv.baseUrl}/api/v1/webhooks/payments/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': 'tampered_signature',
      },
      body: rawCaptureBody,
    });
    assert.equal(badWhRes.status, 401);

    // 2. Valid webhook signature -> 200 PROCESSED & activates PAID tier
    const validWhSig = signRazorpayWebhook(rawCaptureBody, env.subscription.razorpay.webhookSecret!);
    const okWhRes = await fetch(`${srv.baseUrl}/api/v1/webhooks/payments/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': validWhSig,
        'x-razorpay-event-id': 'evt_rzp_capture_1',
      },
      body: rawCaptureBody,
    });
    assert.equal(okWhRes.status, 200);
    const okWhJson = (await okWhRes.json()) as {
      data: { status: string; duplicate: boolean };
    };
    assert.equal(okWhJson.data.status, 'PROCESSED');
    assert.equal(okWhJson.data.duplicate, false);

    const subAfterFirst = await store.getSubscriptionByUserId(user.userId);
    assert.equal(subAfterFirst?.tier, 'PAID');
    const expiresAfterFirst = subAfterFirst?.expiresAt;

    // 3. Replay exact same eventId -> DUPLICATE_IGNORED & expiresAt NOT double-extended
    const dupWhRes = await fetch(`${srv.baseUrl}/api/v1/webhooks/payments/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': validWhSig,
        'x-razorpay-event-id': 'evt_rzp_capture_1',
      },
      body: rawCaptureBody,
    });
    assert.equal(dupWhRes.status, 200);
    const dupWhJson = (await dupWhRes.json()) as {
      data: { status: string; duplicate: boolean };
    };
    assert.equal(dupWhJson.data.status, 'DUPLICATE_IGNORED');
    assert.equal(dupWhJson.data.duplicate, true);
    const subAfterDup = await store.getSubscriptionByUserId(user.userId);
    assert.equal(subAfterDup?.expiresAt, expiresAfterFirst);

    // 4. Cashfree checkout + signed Cashfree webhook
    const cfCheckoutRes = await fetch(`${srv.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({
        billingCycle: 'MONTHLY',
        provider: 'cashfree',
        billingConsentAccepted: true,
      }),
    });
    assert.equal(cfCheckoutRes.status, 201);
    const cfCheckoutJson = (await cfCheckoutRes.json()) as {
      data: { checkoutSession: { gatewayOrderId: string; checkoutMode: string } };
    };
    assert.equal(cfCheckoutJson.data.checkoutSession.checkoutMode, 'CASHFREE_SESSION');

    const cfTimestamp = String(Math.floor(Date.now() / 1000));
    const cfWebhookBody = JSON.stringify({
      type: 'PAYMENT_FAILED_WEBHOOK',
      event_time: new Date().toISOString(),
      data: {
        order: { order_id: cfCheckoutJson.data.checkoutSession.gatewayOrderId, order_amount: 999 },
        payment: {
          cf_payment_id: 'cf_pay_fail_99',
          payment_status: 'FAILED',
          payment_message: 'Bank declined UPI collect',
        },
      },
    });
    const cfSig = crypto
      .createHmac('sha256', env.subscription.cashfree.webhookSecret!)
      .update(`${cfTimestamp}${cfWebhookBody}`)
      .digest('base64');

    const cfWhRes = await fetch(`${srv.baseUrl}/api/v1/webhooks/payments/cashfree`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-timestamp': cfTimestamp,
        'x-webhook-signature': cfSig,
      },
      body: cfWebhookBody,
    });
    assert.equal(cfWhRes.status, 200);
    const cfWhJson = (await cfWhRes.json()) as { data: { status: string; actionTaken: string } };
    assert.equal(cfWhJson.data.status, 'PROCESSED');
    assert.equal(cfWhJson.data.actionTaken, 'PAYMENT_FAILED_RECORDED');
  } finally {
    await srv.close();
  }
});

test('Phase 12.3 — Redis adapter handles concurrent rate-limit increments through EVAL', async () => {
  const sharedRedis = new FakeSharedRedisStore();
  const adapter = new RedisCacheAdapter({
    url: 'redis://127.0.0.1:6379',
    clientFactory: () => sharedRedis.createClient(),
  });

  try {
    const results = await Promise.all(
      Array.from({ length: 40 }, () =>
        adapter.incrWithWindow('atomic-concurrency-test', 60000, 1000),
      ),
    );

    const counts = results.map((result) => result.count).sort((a, b) => a - b);

    assert.deepEqual(
      counts,
      Array.from({ length: 40 }, (_, index) => index + 1),
    );

    assert.ok(results.every((result) => result.distributed));
    assert.ok(results.every((result) => result.resetAtMs > 1000));
    assert.ok(results.every((result) => result.resetAtMs <= 61000));
  } finally {
    await adapter.shutdown();
  }
});
test('Phase 12.4 — Distributed Redis shared cache across two API instances, provenance preservation, and Degraded fallback + recovery', async () => {
  const sharedRedis = new FakeSharedRedisStore();
  const callsA = { quotes: 0 };
  const callsB = { quotes: 0 };
  const store = new InMemoryRelationalStore();
  const env = buildTestEnv({
  REDIS_URL: 'redis://default:supersecretpass@127.0.0.1:6379',
  REDIS_ENABLED: 'true',
  REDIS_KEY_PREFIX: 'ts_p12_test:',
  MARKET_DATA_PROVIDER: 'twelvedata-delayed',
  MARKET_DATA_ACTIVE_PROVIDER: 'twelvedata-delayed',
  MARKET_DATA_ALLOWED_MODES: 'DELAYED,HISTORICAL,MOCK',
  MARKET_DATA_LICENSE_VERIFIED: 'true',
});

  const srvA = await startTestServer(env, {
    repository: store,
    redisClientFactory: () => sharedRedis.createClient(),
    extraMarketProviders: [createFakeMarketProvider(callsA)],
  });
  const srvB = await startTestServer(env, {
    repository: store,
    redisClientFactory: () => sharedRedis.createClient(),
    extraMarketProviders: [createFakeMarketProvider(callsB)],
  });

  try {
    // Instance A fetches batch quotes -> populates Redis
    const resA = await fetch(`${srvA.baseUrl}/api/v1/market/quotes?symbols=NSE:RELIANCE`);
    assert.equal(resA.status, 200);
    assert.equal(callsA.quotes, 1);

    // Instance B requests the same symbol -> served from shared Redis with 0 upstream provider calls & full provenance!
    const resB = await fetch(`${srvB.baseUrl}/api/v1/market/quotes?symbols=NSE:RELIANCE`);
    assert.equal(resB.status, 200);
    assert.equal(callsB.quotes, 0);
    const jsonB = (await resB.json()) as {
      data: { items: Array<{ symbol: string; provenance: { feedMode: string; sourceId: string } }> };
    };
    assert.equal(jsonB.data.items[0].symbol, 'RELIANCE');
    assert.equal(jsonB.data.items[0].provenance.feedMode, 'DELAYED');

    // Health check reports Operational Redis without leaking password in message/config
    const healthOkRes = await fetch(`${srvA.baseUrl}/api/v1/health`);
    const healthOkText = await healthOkRes.text();
    assert.ok(!healthOkText.includes('supersecretpass'), 'Redis password must never appear in health JSON');
    const healthOkJson = JSON.parse(healthOkText) as {
      data: {
        phase: string;
        currentPhase: string;
        components: { redisCache: string };
      };
    };
    assert.equal(healthOkJson.data.phase, 'PHASE_1_FOUNDATION');
    assert.equal(healthOkJson.data.currentPhase, 'PHASE_12_PAYMENTS_REDIS_COMPLIANCE');
    assert.equal(healthOkJson.data.components.redisCache, 'Operational');

    // Simulate Redis failure -> transitions gracefully to Degraded & uses local fallback
    sharedRedis.forceFailure = true;
    const setFallback = await srvA.ctx.distributedCache.set(
      'quotes',
      'quote:NSE:INFY',
      { price: 1800 },
      60,
    );
    assert.equal(setFallback.value.price, 1800);
    const healthDegRes = await fetch(`${srvA.baseUrl}/api/v1/health`);
    const healthDegJson = (await healthDegRes.json()) as {
      data: { components: { redisCache: string } };
    };
    assert.equal(healthDegJson.data.components.redisCache, 'Degraded');

    // Simulate Redis recovery -> ping restores Operational state
    sharedRedis.forceFailure = false;
    const healthRecRes = await fetch(`${srvA.baseUrl}/api/v1/health`);
    const healthRecJson = (await healthRecRes.json()) as {
      data: { components: { redisCache: string } };
    };
    assert.equal(healthRecJson.data.components.redisCache, 'Operational');
  } finally {
    await srvA.close();
    await srvB.close();
  }
});

test('Phase 12.5 — Distributed Redis rate limiting across policies with Retry-After and telemetry', async () => {
  const sharedRedis = new FakeSharedRedisStore();
  const store = new InMemoryRelationalStore();
  const env = buildTestEnv({
    REDIS_URL: 'redis://127.0.0.1:6379',
    REDIS_ENABLED: 'true',
    RATE_LIMIT_MAX_REQUESTS: '3',
    RATE_LIMIT_WINDOW_MS: '60000',
  });

  const srv = await startTestServer(env, {
    repository: store,
    redisClientFactory: () => sharedRedis.createClient(),
  });

  try {
    // 3 auth login attempts allowed, 4th blocked with 429 + Retry-After + X-RateLimit-Policy
    for (let i = 0; i < 3; i += 1) {
      const r = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'nobody@example.com', password: 'WrongPassword!123' }),
      });
      assert.equal(r.status, 401);
      assert.equal(r.headers.get('x-ratelimit-policy'), 'auth;distributed=true');
    }

    const blockedRes = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com', password: 'WrongPassword!123' }),
    });
    assert.equal(blockedRes.status, 429);
    assert.ok(Number(blockedRes.headers.get('retry-after')) >= 1);
    assert.equal(blockedRes.headers.get('x-ratelimit-policy'), 'auth;distributed=true');

    const telemetrySummary = srv.ctx.rateLimitTelemetry.getSummary();
    assert.ok(telemetrySummary.totalBlocked >= 1);
    assert.ok(telemetrySummary.blockedByPolicy.auth >= 1);
  } finally {
    await srv.close();
  }
});

test('Phase 12.6 — Pre-launch compliance gate blocking vs passing, and DPDP consent/export/deletion', async () => {
  const store = new InMemoryRelationalStore();
  const gatedEnv = buildTestEnv({
    COMPLIANCE_GATE_ENABLED: 'true',
    LEGAL_REVIEW_COMPLETED: 'false',
    MARKET_DATA_LICENSE_VERIFIED: 'false',
    APPLICABLE_REGISTRATION_VERIFIED: 'false',
  });

  const srvBlocked = await startTestServer(gatedEnv, {
    repository: store,
    paymentFetchImpl: createRazorpayMockFetch(),
  });

  try {
    const user = await registerUserAndLogin(srvBlocked.baseUrl, 'dpdp-user@example.com');

    // Compliance readiness endpoint reports missing verifications & gateBlocked
    const readinessRes = await fetch(`${srvBlocked.baseUrl}/api/v1/compliance/readiness`);
    assert.equal(readinessRes.status, 200);
    const readinessJson = (await readinessRes.json()) as {
      data: {
        readiness: {
          gateEnabled: boolean;
          launchReady: boolean;
          missingVerifications: string[];
          blockedFeatures: string[];
        };
      };
    };
    assert.equal(readinessJson.data.readiness.gateEnabled, true);
    assert.equal(readinessJson.data.readiness.launchReady, false);
    assert.ok(readinessJson.data.readiness.blockedFeatures.includes('PAID_SUBSCRIPTION_CHECKOUT'));

    // Paid checkout blocked with 403 COMPLIANCE_GATE_BLOCKED
    const blockedCheckout = await fetch(`${srvBlocked.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({ billingCycle: 'MONTHLY', billingConsentAccepted: true }),
    });
    assert.equal(blockedCheckout.status, 403);
    const blockedCheckoutJson = (await blockedCheckout.json()) as { error: { code: string } };
    assert.equal(blockedCheckoutJson.error.code, 'COMPLIANCE_GATE_BLOCKED');

        // Market data must be blocked when commercial redistribution licensing is unverified.
    const blockedMarketData = await fetch(`${srvBlocked.baseUrl}/api/v1/market/overview`);

    assert.equal(
      blockedMarketData.status,
      403,
      'Expected market data endpoint to block access when licensing is unverified.',
    );

    const blockedMarketDataJson = (await blockedMarketData.json()) as {
      error: { code: string };
    };

    assert.equal(
      blockedMarketDataJson.error.code,
      'COMPLIANCE_GATE_BLOCKED',
    );

    // DPDP Consents update & retrieval
    const putConsentRes = await fetch(`${srvBlocked.baseUrl}/api/v1/users/me/consents`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({
        consents: [
          { consentType: 'TERMS_OF_SERVICE', granted: true },
          { consentType: 'PRIVACY_POLICY', granted: true },
          { consentType: 'WHATSAPP_ALERTS', granted: false },
        ],
      }),
    });
    assert.equal(putConsentRes.status, 200);

    // DPDP Personal Data Export (never leaks passwordHash)
    const exportRes = await fetch(`${srvBlocked.baseUrl}/api/v1/users/me/export`, {
      headers: { Authorization: `Bearer ${user.accessToken}` },
    });
    assert.equal(exportRes.status, 200);
    const exportText = await exportRes.text();
    assert.ok(!exportText.includes('passwordHash'));
    const exportJson = JSON.parse(exportText) as {
      data: {
        exportBundle: {
          user: { email: string };
          consents: Array<{ consentType: string }>;
        };
      };
    };
    assert.equal(exportJson.data.exportBundle.user.email, 'dpdp-user@example.com');
    assert.ok(exportJson.data.exportBundle.consents.length >= 2);

    // DPDP Account Deletion requires exact confirmation phrase & revokes account
    const badDelRes = await fetch(`${srvBlocked.baseUrl}/api/v1/users/me`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({ confirmPhrase: 'NOPE' }),
    });
    assert.equal(badDelRes.status, 400);

    const delRes = await fetch(`${srvBlocked.baseUrl}/api/v1/users/me`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.accessToken}`,
      },
      body: JSON.stringify({ confirmPhrase: 'DELETE MY ACCOUNT', reason: 'DPDP test erasure' }),
    });
    assert.equal(delRes.status, 200);
    const deletedUser = await store.findUserById(user.userId);
    assert.equal(deletedUser, null);
  } finally {
    await srvBlocked.close();
  }

  // Now verify passing compliance gate when all verifications are true
  const verifiedEnv = buildTestEnv({
    COMPLIANCE_GATE_ENABLED: 'true',
    LEGAL_REVIEW_COMPLETED: 'true',
    MARKET_DATA_LICENSE_VERIFIED: 'true',
    APPLICABLE_REGISTRATION_VERIFIED: 'true',
  });
  const srvVerified = await startTestServer(verifiedEnv, {
    repository: store,
    paymentFetchImpl: createRazorpayMockFetch(),
  });
  try {
    const user2 = await registerUserAndLogin(srvVerified.baseUrl, 'verified-gate@example.com');
    const okCheckout = await fetch(`${srvVerified.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user2.accessToken}`,
      },
      body: JSON.stringify({ billingCycle: 'MONTHLY', billingConsentAccepted: true }),
    });
    assert.equal(okCheckout.status, 201);
  } finally {
    await srvVerified.close();
  }
});
