/**
 * @fileoverview Shared distributed cache contracts and health taxonomy for Phase 12.
 * Supports Redis primary storage with honest bounded in-memory TTL fallback.
 */

export type ComponentHealthState = 'Operational' | 'Degraded' | 'Unconfigured' | 'Unavailable';

export type CacheNamespace =
  | 'quotes'
  | 'indices'
  | 'history'
  | 'instruments'
  | 'plans'
  | 'public'
  | 'ratelimit';

export interface CacheEntryPayload<T> {
  key: string;
  value: T;
  cachedAt: string;
  expiresAtMs: number;
}

export interface RateLimitCounterResult {
  count: number;
  resetAtMs: number;
  distributed: boolean;
}

export interface CacheBackendStatus {
  backend: 'redis' | 'in-memory-ttl';
  status: ComponentHealthState;
  connected: boolean;
  lastError: string | null;
  lastCheckedAt: string;
}

export interface CacheBackendAdapter {
  readonly backendId: 'redis' | 'in-memory-ttl';
  readonly isDistributed: boolean;
  get<T>(key: string, nowMs?: number): Promise<CacheEntryPayload<T> | null>;
  set<T>(
    key: string,
    value: T,
    ttlSeconds: number,
    nowMs?: number,
  ): Promise<CacheEntryPayload<T>>;
  del(key: string): Promise<boolean>;
  delByPrefix(prefix: string): Promise<number>;
  clear(): Promise<void>;
  incrWithWindow(key: string, windowMs: number, nowMs?: number): Promise<RateLimitCounterResult>;
  ping(): Promise<{ ok: boolean; latencyMs: number | null; message: string }>;
  getStatus(): CacheBackendStatus;
  shutdown(): Promise<void>;
}

export interface DistributedCacheDiagnostics {
  backend: 'redis' | 'in-memory-ttl';
  status: ComponentHealthState;
  distributed: boolean;
  redisConfigured: boolean;
  redisConnected: boolean;
  keyPrefix: string;
  defaultTtlSeconds: number;
  entriesCount: number;
  hits: number;
  misses: number;
  fallbackCount: number;
  invalidations: number;
  inFlightCoalesced: number;
  lastError: string | null;
  limitationNote: string;
}
