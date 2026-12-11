/**
 * @fileoverview Market data subsystem factory creating shared rate limiter, TTL cache,
 * provider registry, and service orchestrator.
 */

import type { AppEnvConfig } from '../../config/env';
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
  } = {},
): MarketDataSubsystem {
  const rateLimiter = options.registryDeps?.rateLimiter ?? new ProviderRateLimiter();
  const cache = new MarketDataCacheService({
    ttlSeconds: env.marketData.cacheTtlSeconds,
    redisConfigured: env.redis.configured,
  });
  const registry = new MarketDataProviderRegistry(env, options.extraProviders ?? [], {
    fetchImpl: options.registryDeps?.fetchImpl,
    rateLimiter,
  });
  const service = new MarketDataService(env, registry, cache);

  return { registry, cache, rateLimiter, service };
}
