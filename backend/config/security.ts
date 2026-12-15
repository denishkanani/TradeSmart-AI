import { isIP } from 'node:net';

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

/**
 * Checks the actual TCP peer address for IPv4/IPv6 loopback.
 * Forwarded headers must never be used as a substitute for this check.
 */
export function isLoopbackAddress(rawAddress: string | undefined): boolean {
  if (!rawAddress || rawAddress.includes('%')) return false;

  const address = rawAddress.trim().toLowerCase();

  if (isIP(address) === 4) {
    return address.split('.')[0] === '127';
  }

  if (isIP(address) !== 6) return false;

  let normalized = address;

  try {
    normalized = new URL(`http://[${address}]/`).hostname
      .replace(/^\[|\]$/g, '')
      .toLowerCase();
  } catch {
    return false;
  }

  if (normalized === '::1') return true;

  if (!normalized.startsWith('::ffff:')) return false;

  const mapped = normalized.slice('::ffff:'.length);

  if (isIP(mapped) === 4) {
    return mapped.split('.')[0] === '127';
  }

  const hexPair = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
  if (!hexPair) return false;

  const high = Number.parseInt(hexPair[1], 16);
  const low = Number.parseInt(hexPair[2], 16);
  const firstOctet = (high >> 8) & 0xff;

  return firstOctet === 127;
}
/**
 * Accepts only explicit loopback hostnames.
 * Does not trust X-Forwarded-Host.
 */
export function isLoopbackHost(rawHost: string | undefined): boolean {
  if (!rawHost || rawHost.includes(',') || /[\s/@\\]/.test(rawHost)) {
    return false;
  }

  try {
    const parsed = new URL(`http://${rawHost}`);
    if (parsed.username || parsed.password) return false;
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) return false;

    const hostname = parsed.hostname
      .replace(/^\[|\]$/g, '')
      .toLowerCase();

    return hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1';
  } catch {
    return false;
  }
}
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

/**
 * Strict Origin validation for sensitive browser mutations.
 * Missing Origin is permitted for authenticated non-browser clients;
 * Personal Local Mode must independently enforce loopback access.
 */
export function isStrictSameOriginMutation(
  origin: string | undefined,
  hostHeader: string | string[] | undefined,
  fetchSite: string | undefined,
  requestProtocol: string | undefined,
): boolean {
  if (!origin) {
    if (!fetchSite) return true;

    return fetchSite.toLowerCase() === 'same-origin';
  }

  if (origin === 'null' || !requestProtocol) return false;

  const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;

  if (!rawHost || rawHost.includes(',')) return false;

  try {
    const parsed = new URL(origin);

    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.protocol === `${requestProtocol.replace(/:$/, '')}:` &&
      parsed.host === rawHost.trim() &&
      parsed.origin === origin
    );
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

function isPrivateOrMetadataHost(hostnameRaw: string): boolean {
  const host = hostnameRaw.replace(/^\[|\]$/g, '').trim().toLowerCase();
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  // IPv6 link-local (fe80::/10) or unique-local (fc00::/7)
  if (host.includes(':')) {
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd') || host === '::1') {
      return true;
    }
    if (host.startsWith('::ffff:')) {
      const mapped = host.slice('::ffff:'.length);
      if (mapped.includes('.')) {
        return isPrivateOrMetadataHost(mapped);
      }
      const hexPair = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
      if (hexPair) {
        const hi = Number.parseInt(hexPair[1], 16);
        const lo = Number.parseInt(hexPair[2], 16);
        const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrMetadataHost(dotted);
      }
      return true;
    }
    return false;
  }

  // IPv4 dotted quad checks
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  }

  return false;
}

export function validateExternalHttpUrl(
  rawUrl: string,
  options: { allowLocalhost?: boolean; requireHttps?: boolean } = {},
): { valid: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'URL must be well-formed.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only http:// and https:// URLs are permitted.' };
  }
  if (options.requireHttps && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Production external URLs must use https://.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Embedded credentials in URLs are not permitted.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (isPrivateOrMetadataHost(host)) {
    if (options.allowLocalhost && isLoopback) {
      return { valid: true };
    }
    return {
      valid: false,
      reason: 'Private network, loopback, and cloud metadata IP addresses are blocked.',
    };
  }
  return { valid: true };
}

export function assertSafeExternalUrl(
  rawUrl: string,
  label: string,
  options: { allowLocalhost?: boolean; requireHttps?: boolean } = {},
): string {
  const result = validateExternalHttpUrl(rawUrl, options);
  if (!result.valid) {
    throw new Error(`${label} rejected (${result.reason})`);
  }
  return rawUrl.trim();
}

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'apikey',
  'api_key',
  'key',
  'secret',
  'password',
  'authorization',
  'signature',
  'hub.verify_token',

  // Angel One / broker credentials
  'clientcode',
  'client_code',
  'client-code',
  'pin',
  'totp',
  'feedtoken',
  'feed_token',
  'feed-token',
  'jwt',
  'jwt_token',
  'session_token',
  'auth_token',
]);

export function sanitizeUrlPathForLogs(rawUrl: string): string {
  if (!rawUrl) return '/';
  const qIdx = rawUrl.indexOf('?');
  if (qIdx === -1) return rawUrl;
  const pathname = rawUrl.slice(0, qIdx);
  const queryRaw = rawUrl.slice(qIdx + 1);
  try {
    const params = new URLSearchParams(queryRaw);
    const redacted = new URLSearchParams();
    for (const [k, v] of params.entries()) {
      redacted.set(k, SENSITIVE_QUERY_KEYS.has(k.toLowerCase()) ? '[REDACTED]' : v);
    }
    const serialized = redacted.toString();
    return serialized ? `${pathname}?${serialized}` : pathname;
  } catch {
    return pathname;
  }
}

export function sanitizeLogMessage(raw: string): string {
  return raw
    // PostgreSQL / Redis connection passwords
    .replace(
      /((?:postgres(?:ql)?|rediss?):\/\/[^:\s]+:)[^@\s]+@/gi,
      '$1[REDACTED]@',
    )

    // Bearer tokens
    .replace(
      /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi,
      '$1[REDACTED]',
    )

    // Sensitive key=value or key: value patterns
    .replace(
      /((?:"|')?(?:api[_-]?key|client[_-]?code|secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|session[_-]?token|feed[_-]?token|jwt(?:[_-]?token)?|password|passwd|pin|totp|authorization|signature)(?:"|')?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&}]+)/gi,
      '$1[REDACTED]',
    );
}




