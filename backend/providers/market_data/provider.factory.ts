/**
 * @fileoverview Market data subsystem factory creating shared rate limiter, distributed/TTL cache,
 * provider registry, and service orchestrator.
 */

import type { AppEnvConfig } from '../../config/env';
import type { DistributedCacheService } from '../../services/cache/cache.service';
import { MarketDataService } from '../../services/market_data/marketData.service';
import { MarketDataCacheService } from './cache.service';
import { MarketDataProviderRegistry, type RegistryDependencies } from './provider.registry';
import { ProviderRateLimiter } from './resilience';
import type { MarketDataProvider } from './types';

export interface MarketDataSubsystem {
  registry: MarketDataProviderRegistry;
  cache: MarketDataCacheService;
  rateLimiter: ProviderRateLimiter;
  service: MarketDataService;
}

export function createMarketDataSubsystem(
  env: AppEnvConfig,
  options: {
    extraProviders?: MarketDataProvider[];
    registryDeps?: RegistryDependencies;
    distributedCache?: DistributedCacheService;
  } = {},
): MarketDataSubsystem {
  const rateLimiter = options.registryDeps?.rateLimiter ?? new ProviderRateLimiter();
  const cache = new MarketDataCacheService({
    ttlSeconds: env.marketData.cacheTtlSeconds,
    redisConfigured: env.redis.configured,
    distributedCache: options.distributedCache,
  });
  const registry = new MarketDataProviderRegistry(env, options.extraProviders ?? [], {
    fetchImpl: options.registryDeps?.fetchImpl,
    rateLimiter,
  });
  const service = new MarketDataService(env, registry, cache);

  return { registry, cache, rateLimiter, service };
}
