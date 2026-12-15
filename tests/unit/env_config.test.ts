import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getSafeConfigSummary,
  loadEnvConfig,
} from '../../backend/config/env';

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
  assert.throws(
    () => loadEnvConfig({ PORT: '99999' }),
    /Invalid numeric environment value/,
  );

  assert.throws(
    () => loadEnvConfig({
      MARKET_DATA_ALLOWED_MODES: 'MOCK,REALTIME_HACK',
    }),
    /Unsupported MARKET_DATA_ALLOWED_MODES/,
  );
});

test('Angel One per-user connections remain disabled by default', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'development',
  });

  assert.equal(config.angelOne.userConnectionsEnabled, false);
  assert.equal(config.angelOne.commercialApprovalConfirmed, false);
  assert.equal(config.angelOne.credentialEncryptionKey, null);
});

test('Angel One Personal Local Mode is disabled by default', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'development',
  });

  assert.equal(config.angelOne.personalLocalMode, false);
});

test('Angel One Personal Local Mode can be enabled in development', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'development',
    ANGELONE_PERSONAL_LOCAL_MODE: 'true',
  });

  assert.equal(config.angelOne.personalLocalMode, true);
  assert.equal(config.angelOne.commercialApprovalConfirmed, false);
});

test('Angel One Personal Local Mode is rejected in production', () => {
  assert.throws(
    () => loadEnvConfig({
      NODE_ENV: 'production',
      ANGELONE_PERSONAL_LOCAL_MODE: 'true',
    }),
    /ANGELONE_PERSONAL_LOCAL_MODE is only permitted outside production/,
  );
});

test('Angel One safe summary reports Personal Local Mode without exposing secrets', () => {
  const secretKey = 'b'.repeat(64);

  const config = loadEnvConfig({
    NODE_ENV: 'development',
    ANGELONE_PERSONAL_LOCAL_MODE: 'true',
    ANGELONE_COMMERCIAL_APPROVAL_CONFIRMED: 'false',
    ANGELONE_CREDENTIAL_ENCRYPTION_KEY: secretKey,
  });

  const summary = getSafeConfigSummary(config);
  const serialized = JSON.stringify(summary);

  assert.equal(summary.angelOne.personalLocalMode, true);
  assert.equal(summary.angelOne.commercialApprovalConfirmed, false);
  assert.equal(serialized.includes(secretKey), false);
});
test('Angel One private credential storage can be enabled without commercial approval', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'development',
    ANGELONE_USER_CONNECTIONS_ENABLED: 'true',
    ANGELONE_COMMERCIAL_APPROVAL_CONFIRMED: 'false',
    ANGELONE_CREDENTIAL_ENCRYPTION_KEY: 'a'.repeat(64),
  });

  assert.equal(config.angelOne.userConnectionsEnabled, true);
  assert.equal(config.angelOne.commercialApprovalConfirmed, false);
});

test('Angel One connections remain disabled when feature flag is false', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'development',
    ANGELONE_USER_CONNECTIONS_ENABLED: 'false',
    ANGELONE_COMMERCIAL_APPROVAL_CONFIRMED: 'true',
    ANGELONE_CREDENTIAL_ENCRYPTION_KEY: 'a'.repeat(64),
  });

  assert.equal(config.angelOne.userConnectionsEnabled, false);
  assert.equal(config.angelOne.commercialApprovalConfirmed, true);
});

test('Angel One encryption key must encode exactly 32 bytes when feature is requested', () => {
  assert.throws(
    () => loadEnvConfig({
      NODE_ENV: 'development',
      ANGELONE_USER_CONNECTIONS_ENABLED: 'true',
      ANGELONE_COMMERCIAL_APPROVAL_CONFIRMED: 'false',
      ANGELONE_CREDENTIAL_ENCRYPTION_KEY: 'too-short',
    }),
    /ANGELONE_CREDENTIAL_ENCRYPTION_KEY must encode exactly 32 bytes/,
  );
});

test('Angel One safe summary never exposes encryption key', () => {
  const secretKey = 'a'.repeat(64);

  const config = loadEnvConfig({
    NODE_ENV: 'development',
    ANGELONE_USER_CONNECTIONS_ENABLED: 'true',
    ANGELONE_COMMERCIAL_APPROVAL_CONFIRMED: 'true',
    ANGELONE_CREDENTIAL_ENCRYPTION_KEY: secretKey,
  });

  const summary = JSON.stringify(getSafeConfigSummary(config));

  assert.equal(summary.includes(secretKey), false);
  assert.equal(config.angelOne.userConnectionsEnabled, true);
  assert.equal(config.angelOne.commercialApprovalConfirmed, true);
});

test('Angel One network identity is reported without exposing credentials', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'development',
    ANGELONE_CLIENT_LOCAL_IP: '192.168.1.10',
    ANGELONE_CLIENT_PUBLIC_IP: '203.0.113.10',
    ANGELONE_MAC_ADDRESS: '00:11:22:33:44:55',
  });

  const summary = getSafeConfigSummary(config);

  assert.equal(summary.angelOne.networkIdentityConfigured, true);
  assert.equal(summary.angelOne.userConnectionsEnabled, false);
});
