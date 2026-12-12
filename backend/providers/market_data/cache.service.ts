/**
 * @fileoverview Provider-independent market data caching and in-flight request coalescing layer.
 * Keys incorporate providerId, exchange, symbol, and dataType. Preserves original provenance timestamps,
 * marks cached items explicitly, and never serves expired cache entries.
 * Delegates to DistributedCacheService (Redis + memory fallback) when wired in Phase 12.
 */

import type { DistributedCacheService } from '../../services/cache/cache.service';
import type { CacheNamespace } from '../../services/cache/cache.interface';

export interface MarketCacheEntry<T> {
  key: string;
  value: T;
  cachedAt: string;
  expiresAtMs: number;
}

export interface CacheDiagnostics {
  backend: 'in-memory-ttl' | 'redis';
  distributed: boolean;
  redisConfigured: boolean;
  redisConnected?: boolean;
  ttlSeconds: number;
  entriesCount: number;
  hits: number;
  misses: number;
  fallbackCount?: number;
  invalidations: number;
  inFlightCoalesced: number;
  limitationNote: string;
}

export function buildMarketCacheKey(params: {
  providerId: string;
  dataType: 'quote' | 'indices' | 'instrument' | 'search' | 'history';
  exchange?: string;
  symbol?: string;
  extra?: string;
}): string {
  const parts = [
    params.providerId.trim().toLowerCase(),
    params.dataType,
    (params.exchange ?? 'ALL').trim().toUpperCase(),
    (params.symbol ?? 'NONE').trim().toUpperCase(),
  ];
  if (params.extra) {
    parts.push(params.extra.trim());
  }
  return parts.join(':');
}

function inferNamespace(key: string): CacheNamespace {
  if (key.includes(':indices:')) return 'indices';
  if (key.includes(':history:')) return 'history';
  if (key.includes(':instrument:') || key.includes(':search:')) return 'instruments';
  return 'quotes';
}

export class MarketDataCacheService {
  private readonly store = new Map<string, MarketCacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private hits = 0;
  private misses = 0;
  private invalidations = 0;
  private inFlightCoalesced = 0;

  constructor(
    private readonly options: {
      ttlSeconds: number;
      maxEntries?: number;
      redisConfigured?: boolean;
      distributedCache?: DistributedCacheService;
    },
  ) {}

  get<T>(key: string, nowMs: number = Date.now()): MarketCacheEntry<T> | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (nowMs >= entry.expiresAtMs) {
      this.store.delete(key);
      this.misses++;
      return null;
    }
    this.hits++;
    return entry as MarketCacheEntry<T>;
  }

  async getAsync<T>(key: string, nowMs: number = Date.now()): Promise<MarketCacheEntry<T> | null> {
    if (this.options.distributedCache) {
      return this.options.distributedCache.get<T>(inferNamespace(key), key, nowMs);
    }
    return this.get<T>(key, nowMs);
  }

  set<T>(key: string, value: T, ttlSecondsOverride?: number, nowMs: number = Date.now()): MarketCacheEntry<T> {
    const maxEntries = this.options.maxEntries ?? 2000;
    if (this.store.size >= maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    const ttlMs = (ttlSecondsOverride ?? this.options.ttlSeconds) * 1000;
    const entry: MarketCacheEntry<T> = {
      key,
      value,
      cachedAt: new Date(nowMs).toISOString(),
      expiresAtMs: nowMs + ttlMs,
    };
    this.store.set(key, entry);
    return entry;
  }

  async setAsync<T>(
    key: string,
    value: T,
    ttlSecondsOverride?: number,
    nowMs: number = Date.now(),
  ): Promise<MarketCacheEntry<T>> {
    if (this.options.distributedCache) {
      return this.options.distributedCache.set<T>(
        inferNamespace(key),
        key,
        value,
        ttlSecondsOverride ?? this.options.ttlSeconds,
        nowMs,
      );
    }
    return this.set<T>(key, value, ttlSecondsOverride, nowMs);
  }

  /**
   * Deduplicates concurrent identical upstream provider requests while caching settled results.
   */
  async getOrLoad<T>(
    key: string,
    loader: () => Promise<T>,
    options: {
      ttlSeconds?: number;
      bypassCache?: boolean;
      nowMs?: number;
      decorateCached?: (value: T, cachedAt: string) => T;
    } = {},
  ): Promise<{ value: T; isCached: boolean; cachedAt: string | null }> {
    if (this.options.distributedCache) {
      return this.options.distributedCache.getOrLoad<T>(inferNamespace(key), key, loader, {
        ttlSeconds: options.ttlSeconds ?? this.options.ttlSeconds,
        bypassCache: options.bypassCache,
        nowMs: options.nowMs,
        decorateCached: options.decorateCached,
      });
    }

    const nowMs = options.nowMs ?? Date.now();
    if (!options.bypassCache) {
      const hit = this.get<T>(key, nowMs);
      if (hit) {
        const decorated = options.decorateCached
          ? options.decorateCached(hit.value, hit.cachedAt)
          : hit.value;
        return { value: decorated, isCached: true, cachedAt: hit.cachedAt };
      }
    }

    const pending = this.inFlight.get(key) as Promise<T> | undefined;
    if (pending) {
      this.inFlightCoalesced++;
      const value = await pending;
      return { value, isCached: false, cachedAt: null };
    }

    const promise = (async () => {
      const fresh = await loader();
      this.set(key, fresh, options.ttlSeconds);
      return fresh;
    })();

    this.inFlight.set(key, promise);
    try {
      const value = await promise;
      return { value, isCached: false, cachedAt: null };
    } finally {
      this.inFlight.delete(key);
    }
  }

  invalidate(key: string): boolean {
    if (this.options.distributedCache) {
      void this.options.distributedCache.invalidate(inferNamespace(key), key);
    }
    const deleted = this.store.delete(key);
    if (deleted) this.invalidations++;
    return deleted;
  }

  invalidateByPrefix(prefix: string): number {
    if (this.options.distributedCache) {
      void this.options.distributedCache.invalidatePrefix(inferNamespace(prefix), prefix);
    }
    let removed = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed++;
      }
    }
    this.invalidations += removed;
    return removed;
  }

  clear(): void {
    this.invalidations += this.store.size;
    this.store.clear();
    this.options.distributedCache?.clearLocalFallback();
  }

  getDiagnostics(): CacheDiagnostics {
    if (this.options.distributedCache) {
      const dist = this.options.distributedCache.getDiagnostics();
      return {
        backend: dist.backend,
        distributed: dist.distributed,
        redisConfigured: dist.redisConfigured,
        redisConnected: dist.redisConnected,
        ttlSeconds: this.options.ttlSeconds,
        entriesCount: dist.entriesCount,
        hits: dist.hits,
        misses: dist.misses,
        fallbackCount: dist.fallbackCount,
        invalidations: dist.invalidations,
        inFlightCoalesced: dist.inFlightCoalesced,
        limitationNote: dist.limitationNote,
      };
    }

    const redisConfigured = Boolean(this.options.redisConfigured);
    return {
      backend: 'in-memory-ttl',
      distributed: false,
      redisConfigured,
      redisConnected: false,
      ttlSeconds: this.options.ttlSeconds,
      entriesCount: this.store.size,
      hits: this.hits,
      misses: this.misses,
      invalidations: this.invalidations,
      inFlightCoalesced: this.inFlightCoalesced,
      limitationNote: redisConfigured
        ? 'REDIS_URL detected; single-process in-memory TTL cache remains active until Redis adapter is enabled.'
        : 'Using bounded single-instance in-memory TTL cache fallback (not shared across multiple server replicas).',
    };
  }
}
