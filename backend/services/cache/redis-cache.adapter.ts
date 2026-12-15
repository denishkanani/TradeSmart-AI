/**
 * @fileoverview Distributed Redis cache and atomic rate-limiting adapter powered by ioredis.
 * Supports TLS (rediss://), connect timeouts, exponential backoff reconnects, non-blocking SCAN
 * prefix invalidation, secret-safe error logging, and injectable clients for unit testing.
 */

import Redis from 'ioredis';
import type {
  CacheBackendAdapter,
  CacheBackendStatus,
  CacheEntryPayload,
  ComponentHealthState,
  RateLimitCounterResult,
} from './cache.interface';

export interface RedisClientLike {
  status?: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX' | 'PX', time: number): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  scan(cursor: string, ...args: Array<string | number>): Promise<[string, string[]]>;
  incr(key: string): Promise<number>;
  pexpire(key: string, ms: number): Promise<number>;
  pttl(key: string): Promise<number>;
  eval(script: string, numberOfKeys: number, ...args: Array<string | number>): Promise<unknown>;
  ping(): Promise<string>;
  quit(): Promise<unknown>;
  disconnect(): void;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface RedisCacheAdapterOptions {
  url: string;
  keyPrefix?: string;
  connectTimeoutMs?: number;
  clientFactory?: (url: string) => RedisClientLike;
}

export function sanitizeRedisMessage(message: string): string {
  return message.replace(/rediss?:\/\/[^@\s]+@/gi, 'redis://***@');
}

export class RedisCacheAdapter implements CacheBackendAdapter {
  readonly backendId = 'redis' as const;
  readonly isDistributed = true;

  private readonly client: RedisClientLike;
  private readonly keyPrefix: string;
  private connected = false;
  private statusState: ComponentHealthState = 'Degraded';
  private lastError: string | null = null;
  private lastCheckedAt: string = new Date().toISOString();
  private closed = false;

  constructor(options: RedisCacheAdapterOptions) {
    this.keyPrefix = options.keyPrefix ?? 'tradesmart:';
    if (options.clientFactory) {
      this.client = options.clientFactory(options.url);
      this.connected = true;
      this.statusState = 'Operational';
    } else {
      const useTls = options.url.trim().toLowerCase().startsWith('rediss://');
      this.client = new Redis(options.url, {
        connectTimeout: options.connectTimeoutMs ?? 2500,
        maxRetriesPerRequest: 1,
        enableReadyCheck: true,
        lazyConnect: false,
        tls: useTls ? {} : undefined,
        retryStrategy: (times: number) => {
          if (this.closed) return null;
          return Math.min(times * 200, 3000);
        },
      }) as unknown as RedisClientLike;
    }

    this.client.on?.('ready', () => {
      this.connected = true;
      this.statusState = 'Operational';
      this.lastError = null;
      this.lastCheckedAt = new Date().toISOString();
    });

    this.client.on?.('error', (err: unknown) => {
      const msg = sanitizeRedisMessage(err instanceof Error ? err.message : String(err));
      this.connected = false;
      this.statusState = 'Degraded';
      this.lastError = msg;
      this.lastCheckedAt = new Date().toISOString();
      console.error('[redis-cache] connection error:', msg);
    });

    this.client.on?.('close', () => {
      if (!this.closed) {
        this.connected = false;
        this.statusState = 'Degraded';
        this.lastCheckedAt = new Date().toISOString();
      }
    });
  }

  private fullKey(key: string): string {
    return key.startsWith(this.keyPrefix) ? key : `${this.keyPrefix}${key}`;
  }

  async get<T>(key: string, nowMs: number = Date.now()): Promise<CacheEntryPayload<T> | null> {
    const raw = await this.client.get(this.fullKey(key));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CacheEntryPayload<T>;
      if (!parsed || typeof parsed.expiresAtMs !== 'number' || nowMs >= parsed.expiresAtMs) {
        await this.client.del(this.fullKey(key)).catch(() => undefined);
        return null;
      }
      this.connected = true;
      this.statusState = 'Operational';
      this.lastError = null;
      return parsed;
    } catch {
      return null;
    }
  }

  async set<T>(
    key: string,
    value: T,
    ttlSeconds: number,
    nowMs: number = Date.now(),
  ): Promise<CacheEntryPayload<T>> {
    const safeTtl = Math.max(1, Math.floor(ttlSeconds));
    const payload: CacheEntryPayload<T> = {
      key,
      value,
      cachedAt: new Date(nowMs).toISOString(),
      expiresAtMs: nowMs + safeTtl * 1000,
    };
    await this.client.set(this.fullKey(key), JSON.stringify(payload), 'EX', safeTtl);
    this.connected = true;
    this.statusState = 'Operational';
    this.lastError = null;
    return payload;
  }

  async del(key: string): Promise<boolean> {
    const removed = await this.client.del(this.fullKey(key));
    return removed > 0;
  }

  async delByPrefix(prefix: string): Promise<number> {
    const matchPattern = `${this.fullKey(prefix)}*`;
    let cursor = '0';
    let deleted = 0;
    do {
      const [nextCursor, keys] = await this.client.scan(cursor, 'MATCH', matchPattern, 'COUNT', 100);
      cursor = nextCursor;
      if (keys.length > 0) {
        deleted += await this.client.del(...keys);
      }
    } while (cursor !== '0');
    return deleted;
  }

  async clear(): Promise<void> {
    await this.delByPrefix('');
  }

  async incrWithWindow(
    key: string,
    windowMs: number,
    nowMs: number = Date.now(),
  ): Promise<RateLimitCounterResult> {
    const redisKey = this.fullKey(`rl:${key}`);
    const script = `
      local count = redis.call('INCR', KEYS[1])
      if count == 1 then
        redis.call('PEXPIRE', KEYS[1], ARGV[1])
      end
      local ttl = redis.call('PTTL', KEYS[1])
      if ttl < 0 then
        redis.call('PEXPIRE', KEYS[1], ARGV[1])
        ttl = tonumber(ARGV[1])
      end
      return { count, ttl }
    `;

    const result = await this.client.eval(script, 1, redisKey, windowMs);

    if (!Array.isArray(result) || result.length !== 2) {
      throw new Error('Redis rate-limit script returned an invalid result.');
    }

    const count = Number(result[0]);
    const ttlMs = Number(result[1]);

    if (
      !Number.isSafeInteger(count) ||
      count < 1 ||
      !Number.isFinite(ttlMs) ||
      ttlMs < 0
    ) {
      throw new Error('Redis rate-limit script returned invalid counter values.');
    }

    return {
      count,
      resetAtMs: nowMs + ttlMs,
      distributed: true,
    };
  }

  async ping(): Promise<{ ok: boolean; latencyMs: number | null; message: string }> {
    const started = Date.now();
    try {
      const pong = await this.client.ping();
      const latencyMs = Date.now() - started;
      const ok = pong.toUpperCase() === 'PONG';
      this.connected = ok;
      this.statusState = ok ? 'Operational' : 'Degraded';
      this.lastError = ok ? null : `Unexpected Redis PING response: ${pong}`;
      this.lastCheckedAt = new Date().toISOString();
      return {
        ok,
        latencyMs,
        message: ok ? `Redis PONG in ${latencyMs}ms.` : `Unexpected PING response: ${pong}`,
      };
    } catch (err) {
      const msg = sanitizeRedisMessage(err instanceof Error ? err.message : String(err));
      this.connected = false;
      this.statusState = 'Unavailable';
      this.lastError = msg;
      this.lastCheckedAt = new Date().toISOString();
      return {
        ok: false,
        latencyMs: null,
        message: `Redis unreachable: ${msg}`,
      };
    }
  }

  getStatus(): CacheBackendStatus {
    return {
      backend: 'redis',
      status: this.statusState,
      connected: this.connected,
      lastError: this.lastError,
      lastCheckedAt: this.lastCheckedAt,
    };
  }

  async shutdown(): Promise<void> {
    this.closed = true;
    this.connected = false;
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
