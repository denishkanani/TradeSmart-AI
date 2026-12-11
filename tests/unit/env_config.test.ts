import test from 'node:test';
import assert from 'node:assert/strict';
import { getSafeConfigSummary, loadEnvConfig } from '../../backend/config/env';

test('loadEnvConfig treats placeholder secrets as unconfigured and never leaks secrets in summary', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'development',
    PORT: '3000',
    GEMINI_API_KEY: 'MY_GEMINI_API_KEY',
    DATABASE_URL: '',
    JWT_ACCESS_SECRET: 'super-secret-value-that-must-not-leak',
    JWT_REFRESH_SECRET: 'another-secret-value-that-must-not-leak',
  });

  assert.equal(config.port, 3000);
  assert.equal(config.gemini.configured, false);
  assert.equal(config.database.configured, false);
  assert.equal(config.auth.configured, true);

  const summary = getSafeConfigSummary(config);
  const serialized = JSON.stringify(summary);
  assert.equal(serialized.includes('super-secret-value'), false);
  assert.equal(serialized.includes('another-secret-value'), false);
  assert.equal(summary.services.postgresql.configured, false);
  assert.equal(summary.marketData.activeProviderId, 'mock-deterministic');
});

test('loadEnvConfig rejects invalid port numbers and unsupported feed modes', () => {
  assert.throws(() => loadEnvConfig({ PORT: '99999' }), /Invalid numeric environment value/);
  assert.throws(() => loadEnvConfig({ MARKET_DATA_ALLOWED_MODES: 'MOCK,REALTIME_HACK' }), /Unsupported MARKET_DATA_ALLOWED_MODES/);
});
