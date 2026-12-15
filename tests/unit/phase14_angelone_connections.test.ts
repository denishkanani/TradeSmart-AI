/**
 * @fileoverview Phase 14 — Angel One private connection persistence,
 * user isolation, credential privacy and account deletion.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { InMemoryRelationalStore } from '../helpers/inMemoryRelationalStore';
import { RepositoryError } from '../../backend/db/repository.types';

async function createTestUser(
  store: InMemoryRelationalStore,
  email: string,
) {
  return store.createUser({
    fullName: 'Angel One Test User',
    email,
    passwordHash: 'test-password-hash',
    role: 'USER',
    accountStatus: 'ACTIVE',
    termsAcceptedAt: new Date().toISOString(),
  });
}

function buildConnectionInput(userId: string, suffix: string) {
  return {
    userId,
    apiKeyCiphertext: `encrypted-api-key-${suffix}`,
    clientCodeCiphertext: `encrypted-client-code-${suffix}`,
    encryptionVersion: 'v1',
    connectionStatus: 'PENDING' as const,
    consentVersion: 'angelone-consent-v1',
    consentGrantedAt: new Date().toISOString(),
  };
}

test('Phase 14: creates and retrieves a private Angel One connection', async () => {
  const store = new InMemoryRelationalStore();
  const user = await createTestUser(store, 'angel1@example.com');

  const created = await store.upsertAngelOneConnection(
    buildConnectionInput(user.id, 'user1'),
  );

  assert.equal(created.userId, user.id);
  assert.equal(created.connectionStatus, 'PENDING');
  assert.equal(created.encryptionVersion, 'v1');
  assert.equal(created.apiKeyCiphertext, 'encrypted-api-key-user1');
  assert.equal(
    created.clientCodeCiphertext,
    'encrypted-client-code-user1',
  );

  const fetched = await store.getAngelOneConnectionByUserId(user.id);

  assert.ok(fetched);
  assert.equal(fetched.id, created.id);
  assert.equal(fetched.userId, user.id);
});

test('Phase 14: isolates connections between two different users', async () => {
  const store = new InMemoryRelationalStore();

  const userA = await createTestUser(store, 'alpha@example.com');
  const userB = await createTestUser(store, 'beta@example.com');

  await store.upsertAngelOneConnection(
    buildConnectionInput(userA.id, 'alpha'),
  );

  await store.upsertAngelOneConnection(
    buildConnectionInput(userB.id, 'beta'),
  );

  const connectionA =
    await store.getAngelOneConnectionByUserId(userA.id);

  const connectionB =
    await store.getAngelOneConnectionByUserId(userB.id);

  assert.ok(connectionA);
  assert.ok(connectionB);

  assert.notEqual(connectionA.id, connectionB.id);
  assert.equal(connectionA.userId, userA.id);
  assert.equal(connectionB.userId, userB.id);

  assert.equal(connectionA.apiKeyCiphertext, 'encrypted-api-key-alpha');
  assert.equal(connectionB.apiKeyCiphertext, 'encrypted-api-key-beta');
});

test('Phase 14: upsert updates only the specified user connection', async () => {
  const store = new InMemoryRelationalStore();

  const userA = await createTestUser(store, 'upsert-a@example.com');
  const userB = await createTestUser(store, 'upsert-b@example.com');

  const originalA = await store.upsertAngelOneConnection(
    buildConnectionInput(userA.id, 'original-a'),
  );

  await store.upsertAngelOneConnection(
    buildConnectionInput(userB.id, 'original-b'),
  );

  const updatedA = await store.upsertAngelOneConnection({
    ...buildConnectionInput(userA.id, 'updated-a'),
    connectionStatus: 'PENDING',
  });

  const unchangedB =
    await store.getAngelOneConnectionByUserId(userB.id);

  assert.equal(updatedA.id, originalA.id);
  assert.equal(updatedA.apiKeyCiphertext, 'encrypted-api-key-updated-a');

  assert.ok(unchangedB);
  assert.equal(unchangedB.apiKeyCiphertext, 'encrypted-api-key-original-b');
});

test('Phase 14: updates connection status only for the specified user', async () => {
  const store = new InMemoryRelationalStore();

  const userA = await createTestUser(store, 'update-a@example.com');
  const userB = await createTestUser(store, 'update-b@example.com');

  await store.upsertAngelOneConnection(
    buildConnectionInput(userA.id, 'update-a'),
  );

  await store.upsertAngelOneConnection(
    buildConnectionInput(userB.id, 'update-b'),
  );

  const updated = await store.updateAngelOneConnection(userA.id, {
    connectionStatus: 'CONNECTED',
    connectedAt: new Date().toISOString(),
    lastConnectedAt: new Date().toISOString(),
    lastErrorCode: null,
  });

  assert.ok(updated);
  assert.equal(updated.connectionStatus, 'CONNECTED');
  assert.ok(updated.connectedAt);
  assert.ok(updated.lastConnectedAt);

  const connectionB =
    await store.getAngelOneConnectionByUserId(userB.id);

  assert.ok(connectionB);
  assert.equal(connectionB.connectionStatus, 'PENDING');
});

test('Phase 14: deleting one connection does not delete another user connection', async () => {
  const store = new InMemoryRelationalStore();

  const userA = await createTestUser(store, 'delete-a@example.com');
  const userB = await createTestUser(store, 'delete-b@example.com');

  await store.upsertAngelOneConnection(
    buildConnectionInput(userA.id, 'delete-a'),
  );

  await store.upsertAngelOneConnection(
    buildConnectionInput(userB.id, 'delete-b'),
  );

  const deleted = await store.deleteAngelOneConnectionByUserId(userA.id);

  assert.equal(deleted, true);

  const connectionA =
    await store.getAngelOneConnectionByUserId(userA.id);

  const connectionB =
    await store.getAngelOneConnectionByUserId(userB.id);

  assert.equal(connectionA, null);
  assert.ok(connectionB);
  assert.equal(connectionB.userId, userB.id);
});

test('Phase 14: deleting a user account also removes private Angel One credentials', async () => {
  const store = new InMemoryRelationalStore();

  const user = await createTestUser(store, 'account-delete@example.com');

  await store.upsertAngelOneConnection(
    buildConnectionInput(user.id, 'account-delete'),
  );

  const deleted = await store.deleteUserAccountData(user.id);

  assert.equal(deleted, true);

  const connection =
    await store.getAngelOneConnectionByUserId(user.id);

  assert.equal(connection, null);
});

test('Phase 14: rejects creating a connection for a nonexistent user', async () => {
  const store = new InMemoryRelationalStore();

  const nonexistentUserId = crypto.randomUUID();

  await assert.rejects(
    store.upsertAngelOneConnection(
      buildConnectionInput(nonexistentUserId, 'invalid'),
    ),
    (error: unknown) => {
      assert.ok(error instanceof RepositoryError);
      assert.equal(error.code, 'FOREIGN_KEY_VIOLATION');
      return true;
    },
  );
});