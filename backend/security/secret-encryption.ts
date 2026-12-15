/**
 * TradeSmart AI
 * Secure encryption for private user credentials.
 *
 * Algorithm: AES-256-GCM
 * - 32-byte encryption key
 * - Random 12-byte IV
 * - Authentication tag
 * - Versioned encrypted payload
 *
 * IMPORTANT:
 * Never use this for storing PIN, TOTP, JWT or feed tokens.
 */

import crypto from 'node:crypto';

const ENCRYPTION_VERSION = 'v1';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

/**
 * Reads and validates the dedicated encryption key.
 *
 * Accepted formats:
 * 1. Exactly 64 hexadecimal characters.
 * 2. Base64 encoding of exactly 32 bytes.
 *
 * Weak or missing keys are rejected.
 */
export function parseCredentialEncryptionKey(
  configuredKey: string,
): Buffer {
  const value = configuredKey.trim();

  if (!value) {
    throw new Error(
      'Angel One credential encryption key is not configured.',
    );
  }

  let key: Buffer;

  if (/^[a-fA-F0-9]{64}$/.test(value)) {
    key = Buffer.from(value, 'hex');
  } else {
    key = Buffer.from(value, 'base64');

    if (
      key.length !== KEY_LENGTH ||
      key.toString('base64').replace(/=+$/, '') !==
        value.replace(/=+$/, '')
    ) {
      throw new Error(
        'Invalid encryption key. Use 32 bytes encoded as 64 hex characters or base64.',
      );
    }
  }

  if (key.length !== KEY_LENGTH) {
    throw new Error(
      'Encryption key must contain exactly 32 bytes.',
    );
  }

  return key;
}

/**
 * Encrypts a sensitive credential using AES-256-GCM.
 *
 * Output format:
 * v1:iv:authTag:ciphertext
 */
export function encryptSecret(
  plaintext: string,
  configuredKey: string,
): string {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    throw new Error('Cannot encrypt an empty credential.');
  }

  const key = parseCredentialEncryptionKey(configuredKey);
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    key,
    iv,
    {
      authTagLength: AUTH_TAG_LENGTH,
    },
  );

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return [
    ENCRYPTION_VERSION,
    iv.toString('hex'),
    authTag.toString('hex'),
    encrypted.toString('hex'),
  ].join(':');
}

/**
 * Decrypts a credential encrypted by encryptSecret().
 *
 * Authentication failure throws an error.
 */
export function decryptSecret(
  encryptedPayload: string,
  configuredKey: string,
): string {
  if (
    typeof encryptedPayload !== 'string' ||
    encryptedPayload.length === 0
  ) {
    throw new Error('Encrypted credential payload is empty.');
  }

  const parts = encryptedPayload.split(':');

  if (parts.length !== 4) {
    throw new Error('Malformed encrypted credential payload.');
  }

  const [
    version,
    ivHex,
    authTagHex,
    ciphertextHex,
  ] = parts;

  if (version !== ENCRYPTION_VERSION) {
    throw new Error('Unsupported credential encryption version.');
  }

  if (!/^[a-fA-F0-9]{24}$/.test(ivHex)) {
    throw new Error('Invalid credential encryption IV.');
  }

  if (!/^[a-fA-F0-9]{32}$/.test(authTagHex)) {
    throw new Error('Invalid credential authentication tag.');
  }

  if (
    ciphertextHex.length === 0 ||
    ciphertextHex.length % 2 !== 0 ||
    !/^[a-fA-F0-9]+$/.test(ciphertextHex)
  ) {
    throw new Error('Invalid encrypted credential data.');
  }

  const key = parseCredentialEncryptionKey(configuredKey);

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(ciphertextHex, 'hex');

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    iv,
    {
      authTagLength: AUTH_TAG_LENGTH,
    },
  );

  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}
