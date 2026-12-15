/**
 * @fileoverview JWT access token signing/verification (via jose) and opaque token hashing utilities.
 */

import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { AppEnvConfig } from '../config/env';
import type { SubscriptionTier, UserRole } from '../models/entities';
import type { AuthSessionClaims } from '../auth.types';

const JWT_ISSUER = 'tradesmart-ai';
const JWT_AUDIENCE = 'tradesmart-ai-api';

function getAccessSecretKey(env: AppEnvConfig): Uint8Array {
  return new TextEncoder().encode(env.auth.effectiveAccessSecret);
}

export async function signAccessToken(
  env: AppEnvConfig,
  payload: {
    userId: string;
    email: string;
    role: UserRole;
    tier: SubscriptionTier;
    sessionId?: string;
  },
): Promise<{ token: string; expiresInSeconds: number }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + env.auth.accessTtlSeconds;

  const token = await new SignJWT({
    email: payload.email,
    role: payload.role,
    tier: payload.tier,
    ...(payload.sessionId ? { sid: payload.sessionId } : {}),
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(payload.userId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setJti(crypto.randomUUID())
    .setIssuedAt(nowSec)
    .setExpirationTime(expSec)
    .sign(getAccessSecretKey(env));

  return {
    token,
    expiresInSeconds: env.auth.accessTtlSeconds,
  };
}

export async function verifyJwtAccessToken(
  env: AppEnvConfig,
  token: string,
): Promise<AuthSessionClaims> {
  const { payload } = await jwtVerify(token, getAccessSecretKey(env), {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    algorithms: ['HS256'],
  });

  if (
    typeof payload.sub !== 'string' ||
    typeof payload.email !== 'string' ||
    typeof payload.role !== 'string' ||
    typeof payload.tier !== 'string'
  ) {
    throw new Error('INVALID_TOKEN_CLAIMS');
  }

  return {
    userId: payload.sub,
    email: payload.email,
    role: payload.role as UserRole,
    tier: payload.tier as SubscriptionTier,
    sessionId: typeof payload.sid === 'string' ? payload.sid : undefined,
    issuedAt: payload.iat ?? 0,
    expiresAt: payload.exp ?? 0,
  };
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

