/**
 * @fileoverview Centralized HTTP security & CORS policy definitions.
 */

export const SECURITY_CONSTANTS = {
  JSON_BODY_LIMIT: '100kb',
  API_PREFIX: '/api/v1',
  FRAME_OPTIONS: 'SAMEORIGIN',
  REFERRER_POLICY: 'strict-origin-when-cross-origin',
  CONTENT_TYPE_OPTIONS: 'nosniff',
  PERMISSIONS_POLICY: 'camera=(), microphone=(), geolocation=()',
} as const;

export function isSameOriginHost(origin: string, hostHeader: string | string[] | undefined): boolean {
  const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  const host = rawHost?.split(',')[0]?.trim();
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.host === host;
  } catch {
    return false;
  }
}

export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: string[],
  hostHeader?: string | string[],
): boolean {
  if (!origin) return true; // Same-origin or non-browser client
  if (allowedOrigins.includes(origin)) return true;
  return isSameOriginHost(origin, hostHeader);
}
