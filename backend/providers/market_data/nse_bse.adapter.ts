/**
 * @fileoverview Factory wiring real vendor REST adapters for NSE & BSE feeds.
 * Each adapter enforces strict credential verification and honest provenance metadata.
 */

import type { AppEnvConfig } from '../../config/env';
import { KiteConnectMarketDataProvider } from './adapters/kite.adapter';
import { TwelveDataMarketDataProvider } from './adapters/twelvedata.adapter';
import { UpstoxV2MarketDataProvider } from './adapters/upstox.adapter';
import type { FetchLike, ProviderRateLimiter } from './resilience';
import type { MarketDataProvider } from './types';

export function buildConfiguredNseBseAdapters(
  env: AppEnvConfig,
  deps?: { fetchImpl?: FetchLike; rateLimiter?: ProviderRateLimiter },
): MarketDataProvider[] {
  return [
    KiteConnectMarketDataProvider.fromEnv(env, deps),
    UpstoxV2MarketDataProvider.fromEnv(env, deps),
    TwelveDataMarketDataProvider.fromEnv(env, deps),
  ];
}
