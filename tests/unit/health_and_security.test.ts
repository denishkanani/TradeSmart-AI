import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadEnvConfig } from '../../backend/config/env';
import { createBackendApp } from '../../backend/app';
import { InMemoryRateLimiter } from '../../backend/middleware/rateLimiter';
import { sanitizeSymbolInput } from '../../backend/schemas/common.schema';
import { validateHistoricalQuery, validateQuoteQuery } from '../../backend/schemas/market.schema';
import { sanitizeAuditMetadata } from '../../backend/services/audit/audit.logger';

test('symbol and market query validators enforce NSE/BSE rules and sanitize inputs', () => {
  assert.equal(sanitizeSymbolInput(' tcs '), 'TCS');
  assert.throws(() => sanitizeSymbolInput('TCS; DROP TABLE'), /Invalid Indian equity/);

  const validQuote = validateQuoteQuery({ exchange: 'bse', symbol: '500325' });
  assert.deepEqual(validQuote, { exchange: 'BSE', symbol: '500325' });

  assert.throws(() => validateQuoteQuery({ exchange: 'NASDAQ', symbol: 'AAPL' }), /NSE or BSE/);
  assert.throws(
    () => validateHistoricalQuery({ exchange: 'NSE', symbol: 'TCS', interval: '1D', limit: 5000 }),
    /Candle limit/,
  );
});

test('InMemoryRateLimiter enforces request ceilings and resets after window', () => {
  const limiter = new InMemoryRateLimiter({ windowMs: 10_000, maxRequests: 2 });
  assert.equal(limiter.consume('127.0.0.1', 1000).allowed, true);
  assert.equal(limiter.consume('127.0.0.1', 2000).allowed, true);
  assert.equal(limiter.consume('127.0.0.1', 3000).allowed, false);
  assert.equal(limiter.consume('127.0.0.1', 11_500).allowed, true);
});

test('sanitizeAuditMetadata redacts sensitive keys', () => {
  const result = sanitizeAuditMetadata({ symbol: 'TCS', apiKey: 'secret-123', token: 'jwt-abc' });
  assert.equal(result.symbol, 'TCS');
  assert.equal(result.apiKey, '[REDACTED]');
  assert.equal(result.token, '[REDACTED]');
});

test('Express foundation endpoints serve /api/v1/health, /api/v1/architecture, security headers, and 404 envelope', async () => {
  const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '3000' });
  const { app } = createBackendApp(env);

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected ephemeral TCP port');
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok(healthRes.headers.get('x-request-id'));

    const healthJson = (await healthRes.json()) as {
      success: boolean;
      data: { status: string; phase: string };
    };
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.data.status, 'ok');
    assert.equal(healthJson.data.phase, 'PHASE_1_FOUNDATION');

    const archRes = await fetch(`${baseUrl}/api/v1/architecture`);
    assert.equal(archRes.status, 200);
    const archJson = (await archRes.json()) as {
      success: boolean;
      data: { marketsSupported: string[]; registeredMarketProviders: unknown[] };
    };
    assert.equal(archJson.success, true);
    assert.deepEqual(archJson.data.marketsSupported, ['NSE', 'BSE']);
    assert.ok(archJson.data.registeredMarketProviders.length >= 4);

    const missingRes = await fetch(`${baseUrl}/api/v1/does-not-exist`);
    assert.equal(missingRes.status, 404);
    const missingJson = (await missingRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    assert.equal(missingJson.success, false);
    assert.equal(missingJson.error.code, 'API_ENDPOINT_NOT_FOUND');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
