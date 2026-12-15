/**
 * @fileoverview Outbound provider HTTP resilience utilities: timeouts, controlled retries with
 * exponential backoff, per-provider sliding-window rate limiting, and safe error classification.
 */

import { MarketProviderError } from './base.provider';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class ProviderRateLimiter {
  private readonly timestamps = new Map<string, number[]>();

  consume(providerId: string, maxPerMinute: number, nowMs: number = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  } {
    const windowMs = 60_000;
    const cutoff = nowMs - windowMs;
    const history = (this.timestamps.get(providerId) ?? []).filter((ts) => ts > cutoff);

    if (history.length >= maxPerMinute) {
      const oldest = history[0] ?? nowMs;
      const retryAfterMs = Math.max(1000, oldest + windowMs - nowMs);
      this.timestamps.set(providerId, history);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    history.push(nowMs);
    this.timestamps.set(providerId, history);
    return {
      allowed: true,
      remaining: Math.max(0, maxPerMinute - history.length),
      retryAfterSeconds: 0,
    };
  }

  reset(providerId?: string): void {
    if (providerId) {
      this.timestamps.delete(providerId);
    } else {
      this.timestamps.clear();
    }
  }
}

export interface ResilientRequestOptions {
  providerId: string;
  url: string;
  headers?: Record<string, string>;
  timeoutMs: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  rateLimitPerMinute?: number;
  rateLimiter?: ProviderRateLimiter;
  fetchImpl?: FetchLike;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchProviderJsonWithResilience<T = unknown>(
  options: ResilientRequestOptions,
): Promise<T> {
  const fetchFn: FetchLike = options.fetchImpl ?? fetch;
  const maxRetries = options.maxRetries ?? 2;
  const baseBackoffMs = options.baseBackoffMs ?? 150;

  if (options.rateLimiter && options.rateLimitPerMinute) {
    const check = options.rateLimiter.consume(options.providerId, options.rateLimitPerMinute);
    if (!check.allowed) {
      throw new MarketProviderError(
        'RATE_LIMITED',
        `Provider "${options.providerId}" outbound rate limit reached. Retry after ${check.retryAfterSeconds}s.`,
        check.retryAfterSeconds,
      );
    }
  }

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), options.timeoutMs);

    try {
      const response = await fetchFn(options.url, {
        method: 'GET',
        headers: options.headers,
        signal: controller.signal,
      });

      clearTimeout(timeoutHandle);

      if (response.status === 429) {
        const retryHeader = response.headers.get('retry-after');
        const retrySeconds = retryHeader ? Number.parseInt(retryHeader, 10) || 60 : 60;
        throw new MarketProviderError(
          'RATE_LIMITED',
          `Upstream provider "${options.providerId}" throttled request (HTTP 429).`,
          retrySeconds,
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new MarketProviderError(
          'PROVIDER_NOT_CONFIGURED',
          `Upstream provider "${options.providerId}" rejected credentials (HTTP ${response.status}).`,
        );
      }

      if (response.status === 404) {
        throw new MarketProviderError(
          'SYMBOL_NOT_FOUND',
          `Instrument not found at upstream provider "${options.providerId}".`,
        );
      }

      if (response.status === 400) {
        throw new MarketProviderError(
          'INVALID_RESPONSE',
          `Upstream provider "${options.providerId}" rejected query parameters (HTTP 400).`,
        );
      }

      if (response.status >= 500) {
        throw new MarketProviderError(
          'UPSTREAM_UNAVAILABLE',
          `Upstream provider "${options.providerId}" failed with HTTP ${response.status}.`,
        );
      }

      if (!response.ok) {
        throw new MarketProviderError(
          'UPSTREAM_UNAVAILABLE',
          `Upstream provider "${options.providerId}" returned unexpected status HTTP ${response.status}.`,
        );
      }

      try {
        return (await response.json()) as T;
      } catch {
        throw new MarketProviderError(
          'INVALID_RESPONSE',
          `Upstream provider "${options.providerId}" returned non-JSON payload.`,
        );
      }
    } catch (err) {
      clearTimeout(timeoutHandle);

      if (err instanceof Error && err.name === 'AbortError') {
        lastError = new MarketProviderError(
          'TIMEOUT',
          `Upstream provider "${options.providerId}" timed out after ${options.timeoutMs}ms.`,
        );
      } else if (err instanceof MarketProviderError) {
        lastError = err;
        // Never retry permanent auth, validation, rate-limit, or missing-symbol errors
        if (
          err.code === 'PROVIDER_NOT_CONFIGURED' ||
          err.code === 'SYMBOL_NOT_FOUND' ||
          err.code === 'INVALID_RESPONSE' ||
          err.code === 'RATE_LIMITED'
        ) {
          throw err;
        }
      } else {
        lastError = new MarketProviderError(
          'UPSTREAM_UNAVAILABLE',
          `Network error communicating with provider "${options.providerId}".`,
        );
      }

      if (attempt < maxRetries) {
        const delayMs = baseBackoffMs * Math.pow(2, attempt);
        await sleep(delayMs);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new MarketProviderError('UPSTREAM_UNAVAILABLE', 'Market data provider request failed.');
}

export async function fetchProviderTextWithResilience(
  options: ResilientRequestOptions,
): Promise<string> {
  const fetchFn: FetchLike = options.fetchImpl ?? fetch;
  if (options.rateLimiter && options.rateLimitPerMinute) {
    const check = options.rateLimiter.consume(options.providerId, options.rateLimitPerMinute);
    if (!check.allowed) {
      throw new MarketProviderError(
        'RATE_LIMITED',
        `Provider "${options.providerId}" outbound rate limit reached.`,
        check.retryAfterSeconds,
      );
    }
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const response = await fetchFn(options.url, {
      method: 'GET',
      headers: options.headers,
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      throw new MarketProviderError(
        'PROVIDER_NOT_CONFIGURED',
        `Upstream provider "${options.providerId}" rejected credentials (HTTP ${response.status}).`,
      );
    }
    if (response.status === 429) {
      throw new MarketProviderError(
        'RATE_LIMITED',
        `Upstream provider "${options.providerId}" rate limited request (HTTP 429).`,
      );
    }
    if (!response.ok) {
      throw new MarketProviderError(
        'UPSTREAM_UNAVAILABLE',
        `Upstream provider "${options.providerId}" failed with HTTP ${response.status}.`,
      );
    }
    return await response.text();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new MarketProviderError(
        'TIMEOUT',
        `Upstream provider "${options.providerId}" timed out after ${options.timeoutMs}ms.`,
      );
    }
    if (err instanceof MarketProviderError) throw err;
    throw new MarketProviderError(
      'UPSTREAM_UNAVAILABLE',
      `Network error fetching directory from "${options.providerId}".`,
    );
  } finally {
    clearTimeout(timeoutHandle);
  }
}
