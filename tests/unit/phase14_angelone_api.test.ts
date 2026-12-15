/**
 * @fileoverview Phase 14 — Angel One HTTP API security tests.
 *
 * Tests authentication, user isolation, consent validation,
 * credential privacy, feature gating and deletion.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { createBackendApp } from '../../backend/app';
import { loadEnvConfig } from '../../backend/config/env';
import { InMemoryRelationalStore } from '../helpers/inMemoryRelationalStore';

const TEST_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

async function withServer(
  run: (baseUrl: string) => Promise<void>,
  options: {
    store?: InMemoryRelationalStore;
    angelOneEnabled?: boolean;
    commercialApprovalConfirmed?: boolean;
  } = {},
) {
  const env = loadEnvConfig({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'test-access-secret-minimum-32-chars-ok',
    JWT_REFRESH_SECRET: 'test-refresh-secret-minimum-32-chars-ok',

    ANGELONE_USER_CONNECTIONS_ENABLED:
      options.angelOneEnabled === false ? 'false' : 'true',

    ANGELONE_COMMERCIAL_APPROVAL_CONFIRMED:
      options.angelOneEnabled === false ||
      options.commercialApprovalConfirmed === false
        ? 'false'
        : 'true',

    ANGELONE_CREDENTIAL_ENCRYPTION_KEY:
      options.angelOneEnabled === false ? '' : TEST_ENCRYPTION_KEY,
  });

  const { app } = createBackendApp(
    env,
    options.store ? { repository: options.store } : {},
  );

  const server = http.createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();

  if (!address || typeof address === 'string') {
    throw new Error('Expected TCP port address.');
  }

  const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
}

async function registerUser(
  baseUrl: string,
  email: string,
): Promise<string> {
  const response = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fullName: 'Angel One API Test User',
      email,
      password: 'StrongPassword!2026',
      acceptedTerms: true,
    }),
  });

  assert.equal(
    response.status,
    201,
    `Registration failed for ${email}`,
  );

  const body = await response.json();

  assert.ok(body.data.accessToken);

  return body.data.accessToken as string;
}

function authHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

test('Phase 14 API: unauthenticated requests are rejected', async () => {
  await withServer(async (baseUrl) => {
    const getResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
    );

    assert.equal(getResponse.status, 401);

    const putResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          apiKey: 'UNAUTHORIZED_API_KEY',
          clientCode: 'UNAUTHORIZED_CLIENT',
          consentAccepted: true,
        }),
      },
    );

    assert.equal(putResponse.status, 401);

    const deleteResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'DELETE',
      },
    );

    assert.equal(deleteResponse.status, 401);
  }, { store: new InMemoryRelationalStore() });
});

test('Phase 14 API: saves credentials securely and never exposes secrets', async () => {
  const store = new InMemoryRelationalStore();

  const apiKey = 'ANGELONE_TEST_API_KEY_SECRET';
  const clientCode = 'ANGELONE_TEST_CLIENT_SECRET';

  await withServer(async (baseUrl) => {
    const token = await registerUser(
      baseUrl,
      'angel-api-user@example.com',
    );

    const saveResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({
          apiKey,
          clientCode,
          consentAccepted: true,
        }),
      },
    );

    assert.equal(saveResponse.status, 200);

    const saveBody = await saveResponse.json();
    const saveText = JSON.stringify(saveBody);

    assert.equal(saveBody.data.connection.configured, true);
    assert.equal(saveBody.data.connection.status, 'PENDING');

    assert.ok(!saveText.includes(apiKey));
    assert.ok(!saveText.includes(clientCode));
    assert.ok(!saveText.includes('apiKeyCiphertext'));
    assert.ok(!saveText.includes('clientCodeCiphertext'));

    const statusResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        headers: authHeaders(token),
      },
    );

    assert.equal(statusResponse.status, 200);

    const statusBody = await statusResponse.json();
    const statusText = JSON.stringify(statusBody);

    assert.equal(statusBody.data.connection.configured, true);
    assert.equal(statusBody.data.connection.status, 'PENDING');

    assert.ok(!statusText.includes(apiKey));
    assert.ok(!statusText.includes(clientCode));
    assert.ok(!statusText.includes('apiKeyCiphertext'));
    assert.ok(!statusText.includes('clientCodeCiphertext'));
  }, { store });
});

test('Phase 14 API: users cannot access or delete another user connection', async () => {
  const store = new InMemoryRelationalStore();

  const apiKey = 'USER_A_PRIVATE_API_KEY';
  const clientCode = 'USER_A_PRIVATE_CLIENT';

  await withServer(async (baseUrl) => {
    const tokenA = await registerUser(
      baseUrl,
      'angel-user-a@example.com',
    );

    const tokenB = await registerUser(
      baseUrl,
      'angel-user-b@example.com',
    );

    const saveResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'PUT',
        headers: authHeaders(tokenA),
        body: JSON.stringify({
          apiKey,
          clientCode,
          consentAccepted: true,
        }),
      },
    );

    assert.equal(saveResponse.status, 200);

    // User B can only see their own connection.
    const userBStatus = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        headers: authHeaders(tokenB),
      },
    );

    assert.equal(userBStatus.status, 200);

    const userBBody = await userBStatus.json();

    assert.equal(
      userBBody.data.connection.configured,
      false,
    );

    assert.equal(
      userBBody.data.connection.status,
      'DISCONNECTED',
    );

    // User B cannot delete User A's connection.
    const userBDelete = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'DELETE',
        headers: authHeaders(tokenB),
      },
    );

    assert.equal(userBDelete.status, 200);

    const deleteBody = await userBDelete.json();

    assert.equal(deleteBody.data.deleted, false);

    // User A's connection must remain intact.
    const userAStatus = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        headers: authHeaders(tokenA),
      },
    );

    assert.equal(userAStatus.status, 200);

    const userABody = await userAStatus.json();

    assert.equal(userABody.data.connection.configured, true);
    assert.equal(userABody.data.connection.status, 'PENDING');
  }, { store });
});

test('Phase 14 API: consent is mandatory and unexpected fields are rejected', async () => {
  const store = new InMemoryRelationalStore();

  await withServer(async (baseUrl) => {
    const token = await registerUser(
      baseUrl,
      'angel-consent@example.com',
    );

    const missingConsent = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({
          apiKey: 'TEST_API_KEY',
          clientCode: 'TEST_CLIENT',
        }),
      },
    );

    assert.equal(missingConsent.status, 400);

    const falseConsent = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({
          apiKey: 'TEST_API_KEY',
          clientCode: 'TEST_CLIENT',
          consentAccepted: false,
        }),
      },
    );

    assert.equal(falseConsent.status, 400);

    // A caller cannot provide another user's owner ID.
    const unexpectedOwner = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({
          apiKey: 'TEST_API_KEY',
          clientCode: 'TEST_CLIENT',
          consentAccepted: true,
          userId: 'another-user-id',
        }),
      },
    );

    assert.equal(unexpectedOwner.status, 400);

    const statusResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        headers: authHeaders(token),
      },
    );

    const statusBody = await statusResponse.json();

    assert.equal(statusBody.data.connection.configured, false);
  }, { store });
});

test('Phase 14 API: private credentials can be saved without commercial approval', async () => {
  const store = new InMemoryRelationalStore();

  await withServer(async (baseUrl) => {
    const token = await registerUser(
      baseUrl,
      'angel-private-storage@example.com',
    );
    const headers = authHeaders(token);

    const statusResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      { headers },
    );

    assert.equal(statusResponse.status, 200);
    const statusBody = await statusResponse.json();
    assert.equal(statusBody.data.connectionAvailable, true);
    assert.equal(statusBody.data.connection.configured, false);

    const apiKey = 'PRIVATE_STORAGE_TEST_API_KEY';
    const clientCode = 'PRIVATE_STORAGE_TEST_CLIENT';

    const saveResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          apiKey,
          clientCode,
          consentAccepted: true,
        }),
      },
    );

    assert.equal(saveResponse.status, 200);
    const saveBody = await saveResponse.json();
    const responseText = JSON.stringify(saveBody);

    assert.equal(saveBody.data.connection.configured, true);
    assert.equal(saveBody.data.connection.status, 'PENDING');
    assert.ok(!responseText.includes(apiKey));
    assert.ok(!responseText.includes(clientCode));
    assert.ok(!responseText.includes('apiKeyCiphertext'));
    assert.ok(!responseText.includes('clientCodeCiphertext'));
  }, {
    store,
    angelOneEnabled: true,
    commercialApprovalConfirmed: false,
  });
});
test('Phase 14 API: feature disabled blocks saving but permits status and deletion', async () => {
  const store = new InMemoryRelationalStore();

  await withServer(async (baseUrl) => {
    const token = await registerUser(
      baseUrl,
      'angel-disabled@example.com',
    );

    const headers = authHeaders(token);

    const saveResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          apiKey: 'DISABLED_TEST_KEY',
          clientCode: 'DISABLED_TEST_CLIENT',
          consentAccepted: true,
        }),
      },
    );

    assert.equal(saveResponse.status, 503);

    const saveBody = await saveResponse.json();

    assert.equal(
      saveBody.error.code,
      'ANGELONE_CREDENTIAL_STORAGE_UNAVAILABLE',
    );

    const statusResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        headers,
      },
    );

    assert.equal(statusResponse.status, 200);

    const statusBody = await statusResponse.json();

    assert.equal(statusBody.data.connection.configured, false);

    const deleteResponse = await fetch(
      `${baseUrl}/users/me/angelone`,
      {
        method: 'DELETE',
        headers,
      },
    );

    assert.equal(deleteResponse.status, 200);

    const deleteBody = await deleteResponse.json();

    assert.equal(deleteBody.data.deleted, false);
  }, {
    store,
    angelOneEnabled: false,
  });
});