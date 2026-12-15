import test from 'node:test';
import assert from 'node:assert/strict';

import {
  decryptAngelOneCredentials,
  encryptAngelOneCredentials,
} from './credential-vault.service';

const TEST_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

test('encrypts and decrypts per-user Angel One credentials', () => {
  const original = {
    apiKey: 'private-user-api-key',
    clientCode: 'PRIVATECLIENT123',
  };

  const encrypted = encryptAngelOneCredentials(
    original,
    TEST_KEY,
  );

  assert.notEqual(encrypted.apiKeyCiphertext, original.apiKey);
  assert.notEqual(encrypted.clientCodeCiphertext, original.clientCode);
  assert.equal(encrypted.encryptionVersion, 'v1');

  const decrypted = decryptAngelOneCredentials(
    encrypted,
    TEST_KEY,
  );

  assert.deepEqual(decrypted, original);
});

test('does not produce identical ciphertext for repeated encryption', () => {
  const credentials = {
    apiKey: 'same-api-key',
    clientCode: 'same-client-code',
  };

  const first = encryptAngelOneCredentials(credentials, TEST_KEY);
  const second = encryptAngelOneCredentials(credentials, TEST_KEY);

  assert.notEqual(first.apiKeyCiphertext, second.apiKeyCiphertext);
  assert.notEqual(first.clientCodeCiphertext, second.clientCodeCiphertext);
});

test('rejects missing API key', () => {
  assert.throws(
    () => encryptAngelOneCredentials(
      {
        apiKey: '',
        clientCode: 'PRIVATECLIENT123',
      },
      TEST_KEY,
    ),
    /API key is required/,
  );
});

test('rejects missing client code', () => {
  assert.throws(
    () => encryptAngelOneCredentials(
      {
        apiKey: 'private-api-key',
        clientCode: '',
      },
      TEST_KEY,
    ),
    /client code is required/,
  );
});

test('rejects oversized credentials', () => {
  assert.throws(
    () => encryptAngelOneCredentials(
      {
        apiKey: 'A'.repeat(513),
        clientCode: 'PRIVATECLIENT123',
      },
      TEST_KEY,
    ),
    /length is invalid/,
  );
});

test('rejects unsupported encryption version', () => {
  assert.throws(
    () => decryptAngelOneCredentials(
      {
        apiKeyCiphertext: 'v1:invalid',
        clientCodeCiphertext: 'v1:invalid',
        encryptionVersion: 'v2' as 'v1',
      },
      TEST_KEY,
    ),
    /Unsupported Angel One credential encryption version/,
  );
});

test('rejects malformed encrypted credentials', () => {
  assert.throws(
    () => decryptAngelOneCredentials(
      {
        apiKeyCiphertext: 'malformed',
        clientCodeCiphertext: 'malformed',
        encryptionVersion: 'v1',
      },
      TEST_KEY,
    ),
    /Malformed encrypted credential payload/,
  );
});