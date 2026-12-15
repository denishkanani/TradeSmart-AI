/**
 * @fileoverview Phase 13 — Production Security Hardening, Migration Integrity,
 * Observability Metrics, RBAC, SSRF Prevention, and Concurrent Load Tests.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createBackendApp } from '../../backend/app';
import { buildRefreshCookieOptions } from '../../backend/auth/cookies';
import {
  assertProductionStartupConfig,
  loadEnvConfig,
  validateProductionConfig,
} from '../../backend/config/env';
import {
  assertSafeExternalUrl,
  sanitizeLogMessage,
  sanitizeUrlPathForLogs,
  validateExternalHttpUrl,
} from '../../backend/config/security';
import { probeDatabaseHealth } from '../../backend/db/client';
import { verifyMigrationSqlIntegrity } from '../../backend/db/migrate';
import { InMemoryRelationalStore } from '../helpers/inMemoryRelationalStore';

function buildValidProdEnv(overrides: Record<string, string | undefined> = {}) {
  return loadEnvConfig({
    NODE_ENV: 'production',
    PORT: '3000',
    APP_ORIGIN: 'https://app.tradesmart.example.in',
    CORS_ALLOWED_ORIGINS: 'https://app.tradesmart.example.in',
    DATABASE_URL: 'postgresql://app:strong_db_pass@db.internal:5432/tradesmart_prod',
    REDIS_URL: 'rediss://cache.internal:6379',
    JWT_ACCESS_SECRET: 'prod_jwt_access_secret_minimum_32_characters_01',
    JWT_REFRESH_SECRET: 'prod_jwt_refresh_secret_minimum_32_characters_02',
    MARKET_DATA_PROVIDER: 'twelvedata',
    MARKET_DATA_ALLOW_MOCK_ENDPOINTS: 'false',
    MARKET_DATA_LICENSE_VERIFIED: 'true',
    PAYMENT_PROVIDER: 'unconfigured',
    COMPLIANCE_GATE_ENABLED: 'true',
    GRIEVANCE_OFFICER_NAME: 'Aarav Mehta',
    GRIEVANCE_OFFICER_EMAIL: 'grievance@tradesmart.example.in',
    ...overrides,
  });
}

async function startTestServer(envOverrides?: Record<string, string | undefined>) {
  const store = new InMemoryRelationalStore();
  const env = loadEnvConfig({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'test_access_secret_minimum_32_characters_alpha',
    JWT_REFRESH_SECRET: 'test_refresh_secret_minimum_32_characters_beta',
    MARKET_DATA_PROVIDER: 'mock-deterministic',
    MARKET_DATA_ALLOW_MOCK_ENDPOINTS: 'true',
    MARKET_DATA_ALLOWED_MODES: 'MOCK,DELAYED,HISTORICAL',
    PAYMENT_PROVIDER: 'razorpay',
    RAZORPAY_KEY_ID: 'rzp_test_phase13_key',
    RAZORPAY_KEY_SECRET: 'rzp_test_phase13_secret_value',
    RAZORPAY_WEBHOOK_SECRET: 'rzp_test_phase13_webhook_secret',
    RATE_LIMIT_MAX_REQUESTS: '2000',
    ...envOverrides,
  });
  const ctx = createBackendApp(env, { repository: store });
  const server = http.createServer(ctx.app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    store,
    ctx,
    close: async () => {
      await ctx.shutdown();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test('Phase 13: validateProductionConfig fails closed on insecure/missing settings and passes on valid prod config', () => {
  const emptyProd = loadEnvConfig({ NODE_ENV: 'production' });
  const emptyCheck = validateProductionConfig(emptyProd);
  assert.equal(emptyCheck.valid, false);
  assert.ok(emptyCheck.errors.some((e) => e.includes('JWT_ACCESS_SECRET')));
  assert.ok(emptyCheck.errors.some((e) => e.includes('JWT_REFRESH_SECRET')));
  assert.ok(emptyCheck.errors.some((e) => e.includes('DATABASE_URL')));
  assert.throws(() => assertProductionStartupConfig(emptyProd));

  const sameJwtProd = buildValidProdEnv({
    JWT_ACCESS_SECRET: 'identical_secret_value_minimum_32_characters_xyz',
    JWT_REFRESH_SECRET: 'identical_secret_value_minimum_32_characters_xyz',
  });
  assert.equal(validateProductionConfig(sameJwtProd).valid, false);

  const wildcardCorsProd = buildValidProdEnv({
    CORS_ALLOWED_ORIGINS: '*',
  });
  assert.equal(validateProductionConfig(wildcardCorsProd).valid, false);

  const mockInProd = buildValidProdEnv({
    MARKET_DATA_ALLOW_MOCK_ENDPOINTS: 'true',
    MARKET_DATA_PROVIDER: 'mock-deterministic',
  });
  assert.equal(validateProductionConfig(mockInProd).valid, false);

  const incompleteGatewayProd = buildValidProdEnv({
    PAYMENT_PROVIDER: 'razorpay',
    RAZORPAY_KEY_ID: 'rzp_live_only_key_id',
  });
  assert.equal(validateProductionConfig(incompleteGatewayProd).valid, false);

  const validProd = buildValidProdEnv();
  const validCheck = validateProductionConfig(validProd);
  assert.equal(validCheck.valid, true, `Unexpected errors: ${validCheck.errors.join(', ')}`);
  assert.doesNotThrow(() => assertProductionStartupConfig(validProd));
});

test('Phase 13: production startup permits restricted mode when commercial market data is unlicensed', () => {
  const restrictedProd = buildValidProdEnv({
    MARKET_DATA_PROVIDER: 'unconfigured',
    MARKET_DATA_LICENSE_VERIFIED: 'false',
    COMPLIANCE_GATE_ENABLED: 'true',
  });

  const result = validateProductionConfig(restrictedProd);

  assert.equal(result.valid, true, `Unexpected errors: ${result.errors.join(', ')}`);
  assert.equal(result.errors.some((e) => e.toLowerCase().includes('market data')), false);
  assert.ok(
    result.warnings.some((warning) => warning.includes('Commercial market data is unavailable')),
  );
  assert.doesNotThrow(() => assertProductionStartupConfig(restrictedProd));
});
test('Phase 13: SSRF guards block metadata, private IPs, embedded creds, and non-HTTP schemes', () => {
  const blockedUrls = [
    'http://169.254.169.254/latest/meta-data',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://10.0.0.15:8080/internal',
    'http://172.16.0.12/admin',
    'http://192.168.1.50/router',
    'http://[::1]:3000/loopback',
    'http://[::ffff:169.254.169.254]/meta',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@api.example.com/hook',
  ];

  for (const url of blockedUrls) {
    const check = validateExternalHttpUrl(url, { allowLocalhost: false });
    assert.equal(check.valid, false, `Expected blocked SSRF URL: ${url}`);
    assert.throws(() => assertSafeExternalUrl(url, 'EXTERNAL_TEST_URL'));
  }

  assert.equal(
    validateExternalHttpUrl('https://api.twelvedata.com', { requireHttps: true }).valid,
    true,
  );
  assert.equal(
    validateExternalHttpUrl('http://127.0.0.1:4100', { allowLocalhost: true }).valid,
    true,
  );
  assert.throws(() =>
    loadEnvConfig({
      NODE_ENV: 'production',
      MARKET_DATA_BASE_URL: 'http://169.254.169.254/latest',
    }),
  );
});

test('Phase 13: log sanitizers redact secrets and production refresh cookies enforce Secure flag', () => {
  // URL query parameter redaction
  const sanitizedPath = sanitizeUrlPathForLogs(
    '/api/v1/market/quote?symbol=RELIANCE&token=secret_jwt_123&api_key=abc999&exchange=NSE',
  );

  assert.ok(!sanitizedPath.includes('secret_jwt_123'));
  assert.ok(!sanitizedPath.includes('abc999'));
  assert.ok(sanitizedPath.includes('symbol=RELIANCE'));
  assert.ok(sanitizedPath.includes('token=%5BREDACTED%5D'));

  // Angel One credential query parameter redaction
  const angelOnePath = sanitizeUrlPathForLogs(
    '/api/v1/users/me/angelone?clientCode=CLIENT123&pin=1234&totp=654321&feedToken=FEED_SECRET&jwt=JWT_SECRET',
  );

  for (const secret of [
    'CLIENT123',
    '1234',
    '654321',
    'FEED_SECRET',
    'JWT_SECRET',
  ]) {
    assert.ok(
      !angelOnePath.includes(secret),
      `Sensitive URL value leaked: ${secret}`,
    );
  }

  assert.ok(angelOnePath.includes('%5BREDACTED%5D'));

  // Log message redaction
  const sanitizedMsg = sanitizeLogMessage(
    'Failed connecting postgresql://admin:super_secret_pw@db:5432/prod Bearer eyJhbGciOi.payload.sig api_key=my_secret_key',
  );

  assert.ok(!sanitizedMsg.includes('super_secret_pw'));
  assert.ok(!sanitizedMsg.includes('eyJhbGciOi'));
  assert.ok(!sanitizedMsg.includes('my_secret_key'));

  // Angel One credential log redaction
  const angelOneLog = sanitizeLogMessage(
    'apiKey=ANGEL_API_SECRET clientCode=CLIENT_SECRET pin=123456 totp=654321 feedToken=FEED_SECRET jwt=JWT_SECRET password=PASSWORD_SECRET',
  );

  for (const secret of [
    'ANGEL_API_SECRET',
    'CLIENT_SECRET',
    '123456',
    '654321',
    'FEED_SECRET',
    'JWT_SECRET',
    'PASSWORD_SECRET',
  ]) {
    assert.ok(
      !angelOneLog.includes(secret),
      `Sensitive log value leaked: ${secret}`,
    );
  }

  // JSON-style quoted values
  const jsonLog = sanitizeLogMessage(
    '{"clientCode":"CLIENT_JSON_SECRET","apiKey":"API_JSON_SECRET","feedToken":"FEED_JSON_SECRET"}',
  );

  assert.ok(!jsonLog.includes('CLIENT_JSON_SECRET'));
  assert.ok(!jsonLog.includes('API_JSON_SECRET'));
  assert.ok(!jsonLog.includes('FEED_JSON_SECRET'));

  // Production cookie security
  const prodEnv = buildValidProdEnv();

  const prodCookie = buildRefreshCookieOptions(
    { headers: { host: 'app.tradesmart.example.in' }, secure: false },
    prodEnv,
  );

  assert.equal(prodCookie.httpOnly, true);
  assert.equal(prodCookie.secure, true);
  assert.equal(prodCookie.sameSite, 'none');
});

test('Phase 13: PostgreSQL migration SQL files and rollback scripts pass integrity verification', async () => {
  const report = verifyMigrationSqlIntegrity();
  assert.equal(report.valid, true, `Migration integrity errors: ${report.errors.join(', ')}`);
  assert.ok(report.forwardMigrations.length >= 7);
  assert.ok(report.rollbackScripts.length >= 7);
  assert.equal(report.errors.length, 0);

  const env = loadEnvConfig({ NODE_ENV: 'test' });
  const dbHealth = await probeDatabaseHealth(env, null);
  assert.equal(dbHealth.configured, false);
  assert.equal(dbHealth.status, 'NOT_CONFIGURED');
});

test('Phase 13: HTTP security headers, RBAC boundaries, SSRF checkout rejection, and concurrent load telemetry', async () => {
  const srv = await startTestServer();
  try {
    // 1. Verify security headers & CSP
    const healthRes = await fetch(`${srv.baseUrl}/api/v1/health`, {
      headers: { 'x-forwarded-proto': 'https' },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(healthRes.headers.get('x-dns-prefetch-control'), 'off');
    assert.equal(healthRes.headers.get('cross-origin-resource-policy'), 'same-site');
    assert.match(healthRes.headers.get('content-security-policy') || '', /default-src 'none'/);
    assert.match(healthRes.headers.get('strict-transport-security') || '', /max-age=31536000/);

    // 2. Register standard user & verify ADMIN RBAC fails closed (403)
    const regRes = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'phase13.user@example.in',
        password: 'StrongPassword#2026',
        fullName: 'Phase 13 Tester',
        acceptedTerms: true,
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as { data: { accessToken: string } };
    const userToken = regJson.data.accessToken;

    const adminForbiddenRes = await fetch(`${srv.baseUrl}/api/v1/admin/monitoring/overview`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(adminForbiddenRes.status, 403);

    const adminUnauthRes = await fetch(`${srv.baseUrl}/api/v1/admin/monitoring/overview`);
    assert.equal(adminUnauthRes.status, 401);

    // 3. Reject SSRF returnUrl on checkout endpoint
    const ssrfCheckoutRes = await fetch(`${srv.baseUrl}/api/v1/subscription/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        billingCycle: 'MONTHLY',
        returnUrl: 'http://169.254.169.254/latest/meta-data',
      }),
    });
    assert.equal(ssrfCheckoutRes.status, 400);

    // 4. Reject SQL/XSS-like symbol query safely
    const badSymbolRes = await fetch(
      `${srv.baseUrl}/api/v1/market/quotes?symbols=${encodeURIComponent("NSE:RELIANCE'; DROP TABLE users;--")}`,
    );
    assert.equal(badSymbolRes.status, 400);

    // 5. Intentional auth & webhook failures increment observability failure counters
    const badLoginRes = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'phase13.user@example.in',
        password: 'WrongPassword#999',
      }),
    });
    assert.equal(badLoginRes.status, 401);

    const badWebhookRes = await fetch(`${srv.baseUrl}/api/v1/webhooks/payments/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': 'invalid_sig',
      },
      body: JSON.stringify({ event: 'payment.captured' }),
    });
    assert.ok(badWebhookRes.status >= 400 && badWebhookRes.status < 600);

    // 6. Concurrent load test (150 concurrent requests across health, plans, market status, auth/me)
    const loadTasks: Array<Promise<Response>> = [];
    for (let i = 0; i < 50; i += 1) {
      loadTasks.push(fetch(`${srv.baseUrl}/api/v1/health`));
      loadTasks.push(fetch(`${srv.baseUrl}/api/v1/subscription/plans`));
      loadTasks.push(
        i % 2 === 0
          ? fetch(`${srv.baseUrl}/api/v1/market/status`)
          : fetch(`${srv.baseUrl}/api/v1/auth/me`, {
              headers: { Authorization: `Bearer ${userToken}` },
            }),
      );
    }

    const loadResponses = await Promise.all(loadTasks);
    assert.equal(loadResponses.length, 150);
    for (const r of loadResponses) {
      assert.ok(r.status < 500, `Unexpected 5xx status during concurrent load: ${r.status}`);
    }

    // 7. Verify observability snapshot via /api/v1/health
    const finalHealthRes = await fetch(`${srv.baseUrl}/api/v1/health`);
    const finalHealthJson = (await finalHealthRes.json()) as {
      data: {
        currentPhase: string;
        productionPhase: string;
        observability: {
          requests: { total: number; errors5xx: number };
          failures: { authFailuresCount: number; webhookFailuresCount: number };
          latencyMs: { p95: number; avg: number; sampleCount: number };
          process: { memoryRssMb: number; heapUsedMb: number };
        };
      };
    };

    assert.equal(finalHealthJson.data.productionPhase, 'PHASE_13_PRODUCTION_HARDENING');
    assert.ok(finalHealthJson.data.observability.requests.total >= 156);
    assert.equal(finalHealthJson.data.observability.requests.errors5xx, 0);
    assert.ok(finalHealthJson.data.observability.failures.authFailuresCount >= 1);
    assert.ok(finalHealthJson.data.observability.failures.webhookFailuresCount >= 1);
    assert.ok(finalHealthJson.data.observability.latencyMs.p95 < 1000);
    assert.ok(finalHealthJson.data.observability.process.memoryRssMb > 0);
  } finally {
    await srv.close();
  }
});
