/**
 * @fileoverview Registry managing NSE/BSE market data providers with strict mode enforcement,
 * provenance verification, and separation between test fixtures and verified production feeds.
 */

import type { AppEnvConfig, DataFeedMode } from '../../config/env';
import type { ChartInterval, Exchange } from '../../schemas/market.schema';
import { UnconfiguredMarketDataProvider } from './adapters/unconfigured.provider';
import { assertProvenanceIntegrity, MarketProviderError } from './base.provider';
import { MockMarketDataProvider } from './mock.provider';
import { buildConfiguredNseBseAdapters } from './nse_bse.adapter';
import type { FetchLike, ProviderRateLimiter } from './resilience';
import type {
  HistoricalCandleSeries,
  MarketDataProvider,
  NormalizedMarketQuote,
  ProviderCapabilities,
  ProviderHealthStatus,
} from './types';

export interface RegistryDependencies {
  fetchImpl?: FetchLike;
  rateLimiter?: ProviderRateLimiter;
}

export class MarketDataProviderRegistry {
  private readonly providers = new Map<string, MarketDataProvider>();
  private readonly allowedModes: Set<DataFeedMode>;
  private readonly allowMockEndpoints: boolean;
  private readonly marketDataLicenseVerified: boolean;
  private activeProviderId: string;
  private readonly isTestEnvironment: boolean;

  constructor(
    env: AppEnvConfig,
    extraProviders: MarketDataProvider[] = [],
    deps?: RegistryDependencies,
  ) {
    this.allowedModes = new Set(env.marketData.allowedModes);
    this.allowMockEndpoints = env.marketData.allowMockEndpoints;
    this.marketDataLicenseVerified = env.compliance.marketDataLicenseVerified;
    this.activeProviderId = env.marketData.activeProviderId;
    this.isTestEnvironment = env.nodeEnv === 'test';
    this.marketDataLicenseVerified = env.compliance.marketDataLicenseVerified;

    this.register(new UnconfiguredMarketDataProvider());
    this.register(new MockMarketDataProvider());
    for (const adapter of buildConfiguredNseBseAdapters(env, deps)) {
      this.register(adapter);
    }
    for (const custom of extraProviders) {
      this.register(custom);
    }
  }

  register(provider: MarketDataProvider): void {
    const caps = provider.getCapabilities();
    this.providers.set(caps.providerId, provider);
  }

  getActiveProviderId(): string {
    return this.activeProviderId;
  }

  setActiveProviderId(providerId: string): void {
    if (!this.providers.has(providerId)) {
      throw new MarketProviderError('PROVIDER_NOT_CONFIGURED', `Unknown market provider "${providerId}".`);
    }
    this.activeProviderId = providerId;
  }

  getProvider(providerId: string): MarketDataProvider | undefined {
    return this.providers.get(providerId);
  }

  listCapabilities(): ProviderCapabilities[] {
    return Array.from(this.providers.values()).map((p) => p.getCapabilities());
  }

  getAllowedModes(): DataFeedMode[] {
    return Array.from(this.allowedModes);
  }

  isModeAllowed(mode: DataFeedMode): boolean {
    return this.allowedModes.has(mode);
  }

  getActiveProvider(): MarketDataProvider {
    const provider = this.providers.get(this.activeProviderId);
    if (!provider) {
      throw new MarketProviderError(
        'PROVIDER_NOT_CONFIGURED',
        `Active market data provider "${this.activeProviderId}" is not registered.`,
      );
    }
    return provider;
  }

  /**
   * Resolves the provider eligible for serving runtime /api/v1/market/* endpoints.
   * Never silently exposes 'mock-deterministic' test fixtures on live endpoints unless explicitly allowed.
   */
  getVerifiedRuntimeProvider(): MarketDataProvider | null {
    const provider = this.providers.get(this.activeProviderId);
    if (!provider) return null;
    const caps = provider.getCapabilities();
    if (!caps.isConfigured) return null;

if (caps.providerId === UnconfiguredMarketDataProvider.PROVIDER_ID) {
  return null;
}

if (caps.providerId === MockMarketDataProvider.PROVIDER_ID && !this.allowMockEndpoints) {
  return null;
}

// Customer-facing commercial market data requires verified licensing.
if (
  !this.isTestEnvironment &&
  caps.providerId !== MockMarketDataProvider.PROVIDER_ID &&
  (!caps.commercialRedistributionAllowed || !this.marketDataLicenseVerified)
) {
  return null;
}

return provider;
  }

  async getAllHealthStatuses(): Promise<ProviderHealthStatus[]> {
    const checks = Array.from(this.providers.values()).map((p) => p.healthCheck());
    return Promise.all(checks);
  }

  async getQuote(exchange: Exchange, symbol: string, providerId?: string): Promise<NormalizedMarketQuote> {
    const provider = providerId ? this.providers.get(providerId) : this.getActiveProvider();
    if (!provider) {
      throw new MarketProviderError('PROVIDER_NOT_CONFIGURED', `Unknown market provider "${providerId}".`);
    }

    const quote = await provider.getQuote(exchange, symbol);
    assertProvenanceIntegrity(quote.provenance);
    if (!this.allowedModes.has(quote.provenance.feedMode)) {
      throw new MarketProviderError(
        'MODE_NOT_ALLOWED',
        `Feed mode "${quote.provenance.feedMode}" is disabled by MARKET_DATA_ALLOWED_MODES.`,
      );
    }
    return quote;
  }

  async getHistoricalCandles(
    exchange: Exchange,
    symbol: string,
    interval: ChartInterval,
    limit: number,
    providerId?: string,
    options?: { from?: string; to?: string },
  ): Promise<HistoricalCandleSeries> {
    const provider = providerId ? this.providers.get(providerId) : this.getActiveProvider();
    if (!provider) {
      throw new MarketProviderError('PROVIDER_NOT_CONFIGURED', `Unknown market provider "${providerId}".`);
    }

    const series = await provider.getHistoricalCandles(exchange, symbol, interval, limit, options);
    assertProvenanceIntegrity(series.provenance);
    if (!this.allowedModes.has(series.provenance.feedMode)) {
      throw new MarketProviderError(
        'MODE_NOT_ALLOWED',
        `Feed mode "${series.provenance.feedMode}" is disabled by MARKET_DATA_ALLOWED_MODES.`,
      );
    }
    return series;
  }
}
