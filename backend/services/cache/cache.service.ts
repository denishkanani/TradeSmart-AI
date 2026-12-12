/**
 * @fileoverview Unified distributed caching orchestrator for market quotes, indices, historical candles,
 * instruments, subscription plans, and rate-limiting counters.
 * Connects to Redis when configured and transparently falls back to bounded in-memory TTL storage
 * with explicit degraded health reporting if Redis becomes unreachable.
 */

import type { AppEnvConfig } from '../../config/env';
import type {
  CacheBackendStatus,
  CacheEntryPayload,
  CacheNamespace,
  ComponentHealthState,
  DistributedCacheDiagnostics,
  RateLimitCounterResult,
} from './cache.interface';
import { MemoryCacheAdapter } from './memory-cache.adapter';
import {
  RedisCacheAdapter,
  sanitizeRedisMessage,
  type RedisClientLike,
} from './redis-cache.adapter';

export class DistributedCacheService {
  private readonly memoryFallback: MemoryCacheAdapter;
  private readonly redisAdapter: RedisCacheAdapter | null;
  private readonly redisConfigured: boolean;
  private readonly defaultTtlSeconds: number;
  private readonly keyPrefix: string;
  private readonly inFlight = new Map<string, Promise<unknown>>();

  private hits = 0;
  private misses = 0;
  private fallbackCount = 0;
  private invalidations = 0;
  private inFlightCoalesced = 0;
  private lastError: string | null = null;

  constructor(
    env: AppEnvConfig,
    options: {
      redisClientFactory?: (url: string) => RedisClientLike;
      maxMemoryEntries?: number;
    } = {},
  ) {
    this.redisConfigured = env.redis.configured;
    this.defaultTtlSeconds = env.redis.defaultTtlSeconds;
    this.keyPrefix = env.redis.keyPrefix;
    this.memoryFallback = new MemoryCacheAdapter(options.maxMemoryEntries ?? 4000);

    if (env.redis.configured && env.redis.url) {
      this.redisAdapter = new RedisCacheAdapter({
        url: env.redis.url,
        keyPrefix: env.redis.keyPrefix,
        connectTimeoutMs: env.redis.connectTimeoutMs,
        clientFactory: options.redisClientFactory,
      });
    } else {
      this.redisAdapter = null;
    }
  }

  private namespacedKey(namespace: CacheNamespace, key: string): string {
    return `${namespace}:${key}`;
  }

  async get<T>(
    namespace: CacheNamespace,
    key: string,
    nowMs: number = Date.now(),
  ): Promise<CacheEntryPayload<T> | null> {
    const fullKey = this.namespacedKey(namespace, key);

    if (this.redisAdapter) {
      try {
        const hit = await this.redisAdapter.get<T>(fullKey, nowMs);
        if (hit) {
          this.hits += 1;
          return hit;
        }
        this.misses += 1;
        return null;
      } catch (err) {
        this.fallbackCount += 1;
        this.lastError = sanitizeRedisMessage(err instanceof Error ? err.message : String(err));
      }
    }

    const fallbackHit = await this.memoryFallback.get<T>(fullKey, nowMs);
    if (fallbackHit) {
      this.hits += 1;
      return fallbackHit;
    }
    this.misses += 1;
    return null;
  }

  async set<T>(
    namespace: CacheNamespace,
    key: string,
    value: T,
    ttlSeconds?: number,
    nowMs: number = Date.now(),
  ): Promise<CacheEntryPayload<T>> {
    const fullKey = this.namespacedKey(namespace, key);
    const effectiveTtl = ttlSeconds ?? this.defaultTtlSeconds;

    if (this.redisAdapter) {
      try {
        const stored = await this.redisAdapter.set<T>(fullKey, value, effectiveTtl, nowMs);
        // Mirror locally as short fallback buffer only? No, write directly to memory fallback ONLY on Redis error
        return stored;
      } catch (err) {
        this.fallbackCount += 1;
        this.lastError = sanitizeRedisMessage(err instanceof Error ? err.message : String(err));
      }
    }

    return this.memoryFallback.set<T>(fullKey, value, effectiveTtl, nowMs);
  }

  async getOrLoad<T>(
    namespace: CacheNamespace,
    key: string,
    loader: () => Promise<T>,
    options: {
      ttlSeconds?: number;
      bypassCache?: boolean;
      nowMs?: number;
      decorateCached?: (value: T, cachedAt: string) => T;
    } = {},
  ): Promise<{ value: T; isCached: boolean; cachedAt: string | null }> {
    const nowMs = options.nowMs ?? Date.now();
    if (!options.bypassCache) {
      const hit = await this.get<T>(namespace, key, nowMs);
      if (hit) {
        const value = options.decorateCached
          ? options.decorateCached(hit.value, hit.cachedAt)
          : hit.value;
        return { value, isCached: true, cachedAt: hit.cachedAt };
      }
    }

    const coalescingKey = this.namespacedKey(namespace, key);
    const pending = this.inFlight.get(coalescingKey) as Promise<T> | undefined;
    if (pending) {
      this.inFlightCoalesced += 1;
      const value = await pending;
      return { value, isCached: false, cachedAt: null };
    }

    const loadPromise = (async () => {
      const fresh = await loader();
      await this.set(namespace, key, fresh, options.ttlSeconds);
      return fresh;
    })();

    this.inFlight.set(coalescingKey, loadPromise);
    try {
      const value = await loadPromise;
      return { value, isCached: false, cachedAt: null };
    } finally {
      this.inFlight.delete(coalescingKey);
    }
  }

  async invalidate(namespace: CacheNamespace, key: string): Promise<boolean> {
    const fullKey = this.namespacedKey(namespace, key);
    let removed = await this.memoryFallback.del(fullKey);
    if (this.redisAdapter) {
      try {
        const redisRemoved = await this.redisAdapter.del(fullKey);
        removed = removed || redisRemoved;
      } catch (err) {
        this.fallbackCount += 1;
        this.lastError = sanitizeRedisMessage(err instanceof Error ? err.message : String(err));
      }
    }
    if (removed) this.invalidations += 1;
    return removed;
  }

  async invalidatePrefix(namespace: CacheNamespace, prefix: string = ''): Promise<number> {
    const fullPrefix = this.namespacedKey(namespace, prefix);
    let total = await this.memoryFallback.delByPrefix(fullPrefix);
    if (this.redisAdapter) {
      try {
        total += await this.redisAdapter.delByPrefix(fullPrefix);
      } catch (err) {
        this.fallbackCount += 1;
        this.lastError = sanitizeRedisMessage(err instanceof Error ? err.message : String(err));
      }
    }
    this.invalidations += total;
    return total;
  }

  async incrRateLimit(
    key: string,
    windowMs: number,
    nowMs: number = Date.now(),
  ): Promise<RateLimitCounterResult> {
    if (this.redisAdapter) {
      try {
        return await this.redisAdapter.incrWithWindow(key, windowMs, nowMs);
      } catch (err) {
        this.fallbackCount += 1;
        this.lastError = sanitizeRedisMessage(err instanceof Error ? err.message : String(err));
      }
    }
    return this.memoryFallback.incrWithWindowSync(key, windowMs, nowMs);
  }

  async checkHealth(): Promise<{
    status: ComponentHealthState;
    backend: 'redis' | 'in-memory-ttl';
    configured: boolean;
    connected: boolean;
    latencyMs: number | null;
    message: string;
  }> {
    if (!this.redisConfigured || !this.redisAdapter) {
      return {
        status: 'Unconfigured',
        backend: 'in-memory-ttl',
        configured: false,
        connected: false,
        latencyMs: null,
        message: 'REDIS_URL is not configured; using bounded single-instance in-memory TTL fallback.',
      };
    }

    const ping = await this.redisAdapter.ping();
    return {
      status: ping.ok ? 'Operational' : 'Degraded',
      backend: ping.ok ? 'redis' : 'in-memory-ttl',
      configured: true,
      connected: ping.ok,
      latencyMs: ping.latencyMs,
      message: ping.ok
        ? ping.message
        : `${ping.message} Serving bounded in-memory TTL fallback.`,
    };
  }

  getBackendStatus(): CacheBackendStatus {
    if (this.redisAdapter) {
      return this.redisAdapter.getStatus();
    }
    return {
      backend: 'in-memory-ttl',
      status: 'Unconfigured',
      connected: false,
      lastError: null,
      lastCheckedAt: new Date().toISOString(),
    };
  }

  getDiagnostics(): DistributedCacheDiagnostics {
    const backendStatus = this.getBackendStatus();
    const redisConnected = Boolean(this.redisAdapter && backendStatus.connected);
    let status: ComponentHealthState = 'Unconfigured';
    if (this.redisConfigured) {
      status = redisConnected ? 'Operational' : 'Degraded';
    }

    return {
      backend: redisConnected ? 'redis' : 'in-memory-ttl',
      status,
      distributed: redisConnected,
      redisConfigured: this.redisConfigured,
      redisConnected,
      keyPrefix: this.keyPrefix,
      defaultTtlSeconds: this.defaultTtlSeconds,
      entriesCount: this.memoryFallback.size,
      hits: this.hits,
      misses: this.misses,
      fallbackCount: this.fallbackCount,
      invalidations: this.invalidations,
      inFlightCoalesced: this.inFlightCoalesced,
      lastError: this.lastError ?? backendStatus.lastError,
      limitationNote: redisConnected
        ? 'Distributed Redis cache operational across horizontally scaled API nodes.'
        : this.redisConfigured
          ? 'Redis configured but currently unreachable; temporarily serving bounded single-instance in-memory TTL fallback.'
          : 'REDIS_URL not configured; using bounded single-instance in-memory TTL fallback (not shared across replicas).',
    };
  }

  /**
   * Synchronous fallback helpers exposed so existing Phase 5 sync callers stay deterministic
   * when backed by memory fallback, while async paths use Redis automatically.
   */
  getMemoryFallbackAdapter(): MemoryCacheAdapter {
    return this.memoryFallback;
  }

  clearLocalFallback(): void {
    this.invalidations += this.memoryFallback.size;
    this.memoryFallback.clearSync();
  }

  async shutdown(): Promise<void> {
    if (this.redisAdapter) {
      await this.redisAdapter.shutdown();
    }
    await this.memoryFallback.shutdown();
  }
}
