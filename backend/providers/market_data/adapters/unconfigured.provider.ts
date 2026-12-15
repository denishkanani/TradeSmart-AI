/**
 * @fileoverview Honest unconfigured market data provider fallback.
 * Always reports configured=false and throws PROVIDER_NOT_CONFIGURED instead of fabricating quotes.
 */

import type { ChartInterval, Exchange } from '../../../schemas/market.schema';
import { MarketProviderError } from '../base.provider';
import type {
  HistoricalCandleSeries,
  MarketDataProvider,
  NormalizedMarketQuote,
  ProviderCapabilities,
  ProviderHealthStatus,
} from '../types';

export class UnconfiguredMarketDataProvider implements MarketDataProvider {
  static readonly PROVIDER_ID = 'unconfigured';

  getCapabilities(): ProviderCapabilities {
    return {
      providerId: UnconfiguredMarketDataProvider.PROVIDER_ID,
      displayName: 'Unconfigured (Awaiting Licensed Market Data Provider)',
      supportedExchanges: ['NSE', 'BSE'],
      supportedModes: [],
      supportedIntervals: [],
      requiresPaidLicenseForLive: true,
      commercialRedistributionAllowed: false,
      isConfigured: false,
      supportsQuotes: false,
      supportsHistorical: false,
      supportsIndices: false,
      supportsInstruments: false,
      supportsNews: false,
      rateLimitPerMinute: 0,
      notes: 'No NSE/BSE market data provider credentials are configured. Set MARKET_DATA_PROVIDER and vendor credentials in .env.',
    };
  }

  async getQuote(_exchange: Exchange, _symbol: string): Promise<NormalizedMarketQuote> {
    throw new MarketProviderError(
      'PROVIDER_NOT_CONFIGURED',
      'Market data provider is not configured.',
    );
  }

  async getHistoricalCandles(
    _exchange: Exchange,
    _symbol: string,
    _interval: ChartInterval,
    _limit: number,
  ): Promise<HistoricalCandleSeries> {
    throw new MarketProviderError(
      'PROVIDER_NOT_CONFIGURED',
      'Market data provider is not configured.',
    );
  }

  async healthCheck(): Promise<ProviderHealthStatus> {
    return {
      providerId: UnconfiguredMarketDataProvider.PROVIDER_ID,
      displayName: 'Unconfigured Market Data Provider',
      configured: false,
      operational: false,
      feedMode: 'UNCONFIGURED',
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      lastSuccessAt: null,
      lastErrorCode: 'PROVIDER_NOT_CONFIGURED',
      message: 'Market data provider is not configured.',
    };
  }
}
