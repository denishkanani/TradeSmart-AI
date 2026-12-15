/**
 * TradeSmart AI
 *
 * Angel One Per-User Credential Vault
 *
 * Responsibilities:
 * - Encrypt each user's Angel One API key.
 * - Encrypt each user's Angel One client code.
 * - Decrypt credentials only when required by backend services.
 *
 * Security:
 * - No global Angel One account credentials.
 * - No PIN or TOTP storage.
 * - No JWT or feed-token storage.
 * - No logging of plaintext credentials.
 */

import {
  decryptSecret,
  encryptSecret,
} from '../../security/secret-encryption';

export interface AngelOneCredentialsInput {
  apiKey: string;
  clientCode: string;
}

export interface EncryptedAngelOneCredentials {
  apiKeyCiphertext: string;
  clientCodeCiphertext: string;
  encryptionVersion: 'v1';
}

export interface DecryptedAngelOneCredentials {
  apiKey: string;
  clientCode: string;
}

/**
 * Validates the user's credentials before encryption.
 */
function validateCredentials(
  credentials: AngelOneCredentialsInput,
): void {
  if (!credentials || typeof credentials !== 'object') {
    throw new Error('Angel One credentials are required.');
  }

  if (
    typeof credentials.apiKey !== 'string' ||
    credentials.apiKey.trim().length === 0
  ) {
    throw new Error('Angel One API key is required.');
  }

  if (
    typeof credentials.clientCode !== 'string' ||
    credentials.clientCode.trim().length === 0
  ) {
    throw new Error('Angel One client code is required.');
  }

  if (
    credentials.apiKey.length > 512 ||
    credentials.clientCode.length > 128
  ) {
    throw new Error('Angel One credential length is invalid.');
  }
}

/**
 * Encrypts credentials belonging to one user.
 *
 * The returned values can be stored in that user's database row.
 * Never return plaintext values from this function.
 */
export function encryptAngelOneCredentials(
  credentials: AngelOneCredentialsInput,
  encryptionKey: string,
): EncryptedAngelOneCredentials {
  validateCredentials(credentials);

  return {
    apiKeyCiphertext: encryptSecret(
      credentials.apiKey.trim(),
      encryptionKey,
    ),

    clientCodeCiphertext: encryptSecret(
      credentials.clientCode.trim(),
      encryptionKey,
    ),

    encryptionVersion: 'v1',
  };
}

/**
 * Decrypts credentials for an authenticated user's backend operation.
 *
 * The caller is responsible for loading the correct user's database row.
 * Never accept an arbitrary user ID from an unauthenticated request.
 */
export function decryptAngelOneCredentials(
  encrypted: EncryptedAngelOneCredentials,
  encryptionKey: string,
): DecryptedAngelOneCredentials {
  if (!encrypted || typeof encrypted !== 'object') {
    throw new Error('Encrypted Angel One credentials are required.');
  }

  if (encrypted.encryptionVersion !== 'v1') {
    throw new Error('Unsupported Angel One credential encryption version.');
  }

  if (
    typeof encrypted.apiKeyCiphertext !== 'string' ||
    typeof encrypted.clientCodeCiphertext !== 'string'
  ) {
    throw new Error('Encrypted Angel One credentials are malformed.');
  }

  const apiKey = decryptSecret(
    encrypted.apiKeyCiphertext,
    encryptionKey,
  );

  const clientCode = decryptSecret(
    encrypted.clientCodeCiphertext,
    encryptionKey,
  );

  if (!apiKey || !clientCode) {
    throw new Error('Decrypted Angel One credentials are invalid.');
  }

  return {
    apiKey,
    clientCode,
  };
}