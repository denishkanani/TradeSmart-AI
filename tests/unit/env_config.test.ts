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

test('Angel One credentials cannot enable connections without commercial approval', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'development',
    ANGELONE_USER_CONNECTIONS_ENABLED: 'true',
    ANGELONE_COMMERCIAL_APPROVAL_CONFIRMED: 'false',
    ANGELONE_CREDENTIAL_ENCRYPTION_KEY: 'a'.repeat(64),
  });

  assert.equal(config.angelOne.userConnectionsEnabled, false);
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
test('production compliance gate remains enabled when environment flag is missing', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'production',
  });

  assert.equal(config.compliance.gateEnabled, true);
});

test('production compliance gate cannot be disabled by an explicit false flag', () => {
  const config = loadEnvConfig({
    NODE_ENV: 'production',
    COMPLIANCE_GATE_ENABLED: 'false',
  });

  assert.equal(config.compliance.gateEnabled, true);
});

test('development and test compliance gate still follow the explicit feature flag', () => {
  const developmentDefault = loadEnvConfig({
    NODE_ENV: 'development',
  });
  const testEnabled = loadEnvConfig({
    NODE_ENV: 'test',
    COMPLIANCE_GATE_ENABLED: 'true',
  });
  const developmentDisabled = loadEnvConfig({
    NODE_ENV: 'development',
    COMPLIANCE_GATE_ENABLED: 'false',
  });

  assert.equal(developmentDefault.compliance.gateEnabled, false);
  assert.equal(testEnabled.compliance.gateEnabled, true);
  assert.equal(developmentDisabled.compliance.gateEnabled, false);
});
