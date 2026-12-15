/**
 * @fileoverview Memory-hard scrypt password hashing, verification, and password policy validation.
 * Uses Node.js built-in crypto.scrypt (N=16384, r=8, p=1, keylen=64) with per-password random salts
 * and timing-safe comparison.
 */

import crypto from 'node:crypto';

function scryptDerive(
  password: string,
  salt: Buffer,
  keylen: number,
  options: crypto.ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) {
        reject(err);
      } else {
        resolve(derivedKey);
      }
    });
  });
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

const COMMON_WEAK_PASSWORDS = new Set([
  'password123!',
  'qwerty12345!',
  'admin123456!',
  'tradesmart123!',
  'welcome1234!',
]);

// Pre-computed dummy scrypt hash used to equalize login timing when a user record does not exist
const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$000102030405060708090a0b0c0d0e0f$' + '00'.repeat(64);

export function normalizeEmail(rawEmail: string): string {
  const email = rawEmail.trim().toLowerCase();
  if (
    email.length < 5 ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
  ) {
    throw new Error('Please provide a valid email address.');
  }
  return email;
}

export function validatePasswordStrength(password: string, email?: string): void {
  if (typeof password !== 'string') {
    throw new Error('Password must be a string.');
  }
  if (password.length < 10 || password.length > 128) {
    throw new Error('Password must be between 10 and 128 characters long.');
  }
  if (password.trim() !== password) {
    throw new Error('Password must not begin or end with spaces.');
  }
  if (!/[A-Z]/.test(password)) {
    throw new Error('Password must include at least one uppercase letter.');
  }
  if (!/[a-z]/.test(password)) {
    throw new Error('Password must include at least one lowercase letter.');
  }
  if (!/[0-9]/.test(password)) {
    throw new Error('Password must include at least one digit.');
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    throw new Error('Password must include at least one special character.');
  }

  const lower = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    throw new Error('Password is too predictable. Choose a stronger passphrase.');
  }

  if (email) {
    const localPart = email.split('@')[0]?.toLowerCase() ?? '';
    if (localPart.length >= 4 && lower.includes(localPart)) {
      throw new Error('Password must not contain your email username.');
    }
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = await scryptDerive(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });

  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  try {
    const parts = storedHash.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') {
      return false;
    }
    const N = Number.parseInt(parts[1], 10);
    const r = Number.parseInt(parts[2], 10);
    const p = Number.parseInt(parts[3], 10);
    const salt = Buffer.from(parts[4], 'hex');
    const expected = Buffer.from(parts[5], 'hex');

    if (!N || !r || !p || salt.length < 8 || expected.length === 0) {
      return false;
    }

    const derived = await scryptDerive(password, salt, expected.length, { N, r, p });
    if (derived.length !== expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export async function runConstantTimeDummyVerify(password: string): Promise<void> {
  await verifyPassword(password, DUMMY_PASSWORD_HASH);
}
