import test from 'node:test';
import assert from 'node:assert/strict';

import {
  decryptSecret,
  encryptSecret,
  parseCredentialEncryptionKey,
} from './secret-encryption';

const TEST_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

test('parses a valid 32-byte hexadecimal key', () => {
  const key = parseCredentialEncryptionKey(TEST_KEY);

  assert.equal(key.length, 32);
});

test('rejects a missing encryption key', () => {
  assert.throws(
    () => parseCredentialEncryptionKey(''),
    /not configured/,
  );
});

test('rejects an invalid encryption key', () => {
  assert.throws(
    () => parseCredentialEncryptionKey('weak-key'),
    /Invalid encryption key/,
  );
});

test('encrypts and decrypts a credential successfully', () => {
  const plaintext = 'test-private-angelone-api-key';

  const encrypted = encryptSecret(plaintext, TEST_KEY);
  const decrypted = decryptSecret(encrypted, TEST_KEY);

  assert.equal(decrypted, plaintext);
});

test('uses a different random IV for each encryption', () => {
  const plaintext = 'same-credential';

  const first = encryptSecret(plaintext, TEST_KEY);
  const second = encryptSecret(plaintext, TEST_KEY);

  assert.notEqual(first, second);
});

test('rejects decryption with the wrong key', () => {
  const encrypted = encryptSecret(
    'private-credential',
    TEST_KEY,
  );

  const wrongKey =
    'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';

  assert.throws(
    () => decryptSecret(encrypted, wrongKey),
  );
});

test('rejects a modified encrypted payload', () => {
  const encrypted = encryptSecret(
    'private-credential',
    TEST_KEY,
  );

  const parts = encrypted.split(':');
  parts[3] = `${parts[3].slice(0, -2)}00`;

  assert.throws(
    () => decryptSecret(parts.join(':'), TEST_KEY),
  );
});

test('rejects unsupported encryption versions', () => {
  assert.throws(
    () => decryptSecret(
      'v2:00112233445566778899aabb:00112233445566778899aabbccddeeff:abcd',
      TEST_KEY,
    ),
    /Unsupported credential encryption version/,
  );
});