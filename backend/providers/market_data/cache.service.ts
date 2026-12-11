/**
 * @fileoverview Provider-independent market data caching and in-flight request coalescing layer.
 * Keys incorporate providerId, exchange, symbol, and dataType. Preserves original provenance timestamps,
 * marks cached items explicitly, and never serves expired cache entries.
 * Note: Uses a bounded in-memory TTL store when REDIS_URL is unconfigured (non-distributed).
 */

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
  ttlSeconds: number;
  entriesCount: number;
  hits: number;
  misses: number;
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
    const deleted = this.store.delete(key);
    if (deleted) this.invalidations++;
    return deleted;
  }

  invalidateByPrefix(prefix: string): number {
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
  }

  getDiagnostics(): CacheDiagnostics {
    const redisConfigured = Boolean(this.options.redisConfigured);
    return {
      backend: 'in-memory-ttl',
      distributed: false,
      redisConfigured,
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
