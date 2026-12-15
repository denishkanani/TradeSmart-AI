/**
 * @fileoverview HttpOnly refresh cookie management and CSRF protection for cookie-authenticated endpoints.
 */

import type { CookieOptions, Request, Response } from 'express';
import type { AppEnvConfig } from '../config/env';
import { isOriginAllowed } from '../config/security';

export const REFRESH_COOKIE_NAME = 'ts_refresh_token';
const REFRESH_COOKIE_PATH = '/api/v1/auth';

function isSecureRequest(req: Pick<Request, 'headers' | 'secure'>): boolean {
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https') {
    return true;
  }
  return Boolean(req.secure);
}

function isLocalhostRequest(req: Pick<Request, 'headers'>): boolean {
  const rawHost = req.headers['x-forwarded-host'] || req.headers.host || '';
  const host = (Array.isArray(rawHost) ? rawHost[0] : rawHost).split(':')[0].trim().toLowerCase();
  return host === 'localhost' || host === '127.0.0.1';
}

export function buildRefreshCookieOptions(
  req: Pick<Request, 'headers' | 'secure'>,
  env: AppEnvConfig,
  maxAgeMs: number = env.auth.refreshTtlSeconds * 1000,
): CookieOptions {
  const https = isSecureRequest(req);
  const secure = https || (env.nodeEnv === 'production' && !isLocalhostRequest(req));
  const options: CookieOptions & { partitioned?: boolean } = {
    httpOnly: true,
    path: REFRESH_COOKIE_PATH,
    maxAge: maxAgeMs,
    sameSite: secure ? 'none' : 'lax',
    secure,
  };
  if (secure) {
    options.partitioned = true;
  }
  if (env.auth.cookieDomain) {
    options.domain = env.auth.cookieDomain;
  }
  return options;
}

export function setRefreshTokenCookie(
  req: Request,
  res: Response,
  env: AppEnvConfig,
  rawRefreshToken: string,
): void {
  res.cookie(
    REFRESH_COOKIE_NAME,
    rawRefreshToken,
    buildRefreshCookieOptions(req, env, env.auth.refreshTtlSeconds * 1000),
  );
}

export function clearRefreshTokenCookie(req: Request, res: Response, env: AppEnvConfig): void {
  res.clearCookie(REFRESH_COOKIE_NAME, buildRefreshCookieOptions(req, env, 0));
}

export function extractRefreshTokenFromCookie(req: Request): string | null {
  const cookies = (req as Request & { cookies?: Record<string, unknown> }).cookies;
  if (!cookies) return null;
  const val = cookies[REFRESH_COOKIE_NAME];
  return typeof val === 'string' && val.length > 0 ? val : null;
}

/**
 * Enforces CSRF protection on cookie-authenticated POST/PUT/PATCH/DELETE endpoints:
 * - If an Origin header is present, it must match an explicitly allowed origin.
 * - Otherwise, requires a custom anti-CSRF header (`X-Requested-With`) which simple cross-site forms cannot send.
 */
export function verifyCookieMutationCsrf(req: Request, env: AppEnvConfig): boolean {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.length > 0) {
    const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
    return isOriginAllowed(origin, env.corsAllowedOrigins, hostHeader);
  }

  const requestedWith = req.headers['x-requested-with'];
  return requestedWith === 'TradeSmartWeb' || requestedWith === 'XMLHttpRequest';
}
