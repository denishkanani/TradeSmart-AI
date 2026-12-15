/**
 * @fileoverview Bounded single-instance in-memory TTL cache and rate-counter adapter.
 * Used only when REDIS_URL is unconfigured or as a graceful fallback during transient Redis outages.
 */

import type {
  CacheBackendAdapter,
  CacheBackendStatus,
  CacheEntryPayload,
  RateLimitCounterResult,
} from './cache.interface';

interface RateBucket {
  count: number;
  resetAtMs: number;
}

export class MemoryCacheAdapter implements CacheBackendAdapter {
  readonly backendId = 'in-memory-ttl' as const;
  readonly isDistributed = false;

  private readonly store = new Map<string, CacheEntryPayload<unknown>>();
  private readonly rateBuckets = new Map<string, RateBucket>();

  constructor(private readonly maxEntries: number = 4000) {}

  get size(): number {
    return this.store.size;
  }

  getSync<T>(key: string, nowMs: number = Date.now()): CacheEntryPayload<T> | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (nowMs >= entry.expiresAtMs) {
      this.store.delete(key);
      return null;
    }
    return entry as CacheEntryPayload<T>;
  }

  setSync<T>(
    key: string,
    value: T,
    ttlSeconds: number,
    nowMs: number = Date.now(),
  ): CacheEntryPayload<T> {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    const safeTtl = Math.max(1, ttlSeconds);
    const entry: CacheEntryPayload<T> = {
      key,
      value,
      cachedAt: new Date(nowMs).toISOString(),
      expiresAtMs: nowMs + safeTtl * 1000,
    };
    this.store.set(key, entry);
    return entry;
  }

  async get<T>(key: string, nowMs: number = Date.now()): Promise<CacheEntryPayload<T> | null> {
    return this.getSync<T>(key, nowMs);
  }

  async set<T>(
    key: string,
    value: T,
    ttlSeconds: number,
    nowMs: number = Date.now(),
  ): Promise<CacheEntryPayload<T>> {
    return this.setSync<T>(key, value, ttlSeconds, nowMs);
  }

  async del(key: string): Promise<boolean> {
    return this.store.delete(key);
  }

  async delByPrefix(prefix: string): Promise<number> {
    let deleted = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        deleted += 1;
      }
    }
    return deleted;
  }

  clearSync(): void {
    this.store.clear();
    this.rateBuckets.clear();
  }

  async clear(): Promise<void> {
    this.clearSync();
  }

  incrWithWindowSync(
    key: string,
    windowMs: number,
    nowMs: number = Date.now(),
  ): RateLimitCounterResult {
    const existing = this.rateBuckets.get(key);
    if (!existing || nowMs >= existing.resetAtMs) {
      if (this.rateBuckets.size >= 15_000 && !this.rateBuckets.has(key)) {
        const oldestKey = this.rateBuckets.keys().next().value;
        if (oldestKey !== undefined) this.rateBuckets.delete(oldestKey);
      }
      const fresh: RateBucket = { count: 1, resetAtMs: nowMs + windowMs };
      this.rateBuckets.set(key, fresh);
      return { count: 1, resetAtMs: fresh.resetAtMs, distributed: false };
    }
    existing.count += 1;
    return { count: existing.count, resetAtMs: existing.resetAtMs, distributed: false };
  }

  async incrWithWindow(
    key: string,
    windowMs: number,
    nowMs: number = Date.now(),
  ): Promise<RateLimitCounterResult> {
    return this.incrWithWindowSync(key, windowMs, nowMs);
  }

  async ping(): Promise<{ ok: boolean; latencyMs: number | null; message: string }> {
    return {
      ok: true,
      latencyMs: 0,
      message: 'In-memory TTL fallback store ready (single-instance only).',
    };
  }

  getStatus(): CacheBackendStatus {
    return {
      backend: 'in-memory-ttl',
      status: 'Operational',
      connected: true,
      lastError: null,
      lastCheckedAt: new Date().toISOString(),
    };
  }

  async shutdown(): Promise<void> {
    this.store.clear();
    this.rateBuckets.clear();
  }
}
