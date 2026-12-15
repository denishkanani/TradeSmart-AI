/**
 * @fileoverview Provenance integrity guards, freshness evaluator, and base provider error types.
 * Enforces that MOCK, DELAYED, and HISTORICAL data can never be represented as LIVE.
 */

import type { DataFeedMode } from '../../config/env';
import type { FeedFreshness, MarketDataProvenance } from './types';

export type MarketProviderErrorCode =
  | 'PROVIDER_NOT_CONFIGURED'
  | 'MODE_NOT_ALLOWED'
  | 'PROVENANCE_VIOLATION'
  | 'SYMBOL_NOT_FOUND'
  | 'UPSTREAM_UNAVAILABLE'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'INVALID_RESPONSE'
  | 'CAPABILITY_NOT_SUPPORTED';

export class MarketProviderError extends Error {
  constructor(
    public readonly code: MarketProviderErrorCode,
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'MarketProviderError';
  }
}

export function buildProvenance(input: {
  sourceId: string;
  sourceName: string;
  feedMode: DataFeedMode;
  isLive: boolean;
  isDelayed: boolean;
  delayMinutes: number | null;
  exchangeTimestamp: string;
  sourceTimestamp?: string;
  receivedAt?: string;
  timezone?: string;
  disclaimer: string;
}): MarketDataProvenance {
  const receivedAt = input.receivedAt ?? new Date().toISOString();
  const sourceTimestamp = input.sourceTimestamp ?? input.exchangeTimestamp;
  const provenance: MarketDataProvenance = {
    sourceId: input.sourceId,
    sourceName: input.sourceName,
    feedMode: input.feedMode,
    isLive: input.isLive,
    isDelayed: input.isDelayed,
    delayMinutes: input.delayMinutes,
    marketTimestamp: input.exchangeTimestamp,
    exchangeTimestamp: input.exchangeTimestamp,
    sourceTimestamp,
    fetchedAt: receivedAt,
    receivedAt,
    timezone: input.timezone ?? 'Asia/Kolkata',
    disclaimer: input.disclaimer,
  };
  assertProvenanceIntegrity(provenance);
  return provenance;
}

export function assertProvenanceIntegrity(provenance: MarketDataProvenance): void {
  if (!provenance.sourceId || !provenance.sourceName) {
    throw new MarketProviderError(
      'PROVENANCE_VIOLATION',
      'Market data provenance must include sourceId and sourceName.',
    );
  }

  const exchangeTs = provenance.exchangeTimestamp ?? provenance.marketTimestamp;
  if (!exchangeTs || Number.isNaN(Date.parse(exchangeTs))) {
    throw new MarketProviderError(
      'PROVENANCE_VIOLATION',
      'Market data provenance requires a valid ISO exchangeTimestamp/marketTimestamp.',
    );
  }

  const receivedTs = provenance.receivedAt ?? provenance.fetchedAt;
  if (!receivedTs || Number.isNaN(Date.parse(receivedTs))) {
    throw new MarketProviderError(
      'PROVENANCE_VIOLATION',
      'Market data provenance requires a valid ISO receivedAt/fetchedAt.',
    );
  }

  if (provenance.sourceTimestamp && Number.isNaN(Date.parse(provenance.sourceTimestamp))) {
    throw new MarketProviderError(
      'PROVENANCE_VIOLATION',
      'Market data provenance sourceTimestamp must be a valid ISO timestamp when provided.',
    );
  }

  if (!provenance.disclaimer || provenance.disclaimer.trim().length < 10) {
    throw new MarketProviderError(
      'PROVENANCE_VIOLATION',
      'Market data provenance requires an explicit accuracy disclaimer.',
    );
  }

  // Strict guard: only feedMode === 'LIVE' may set isLive = true
  if (provenance.feedMode !== 'LIVE' && provenance.isLive) {
    throw new MarketProviderError(
      'PROVENANCE_VIOLATION',
      `Forbidden provenance state: feedMode "${provenance.feedMode}" cannot claim isLive=true.`,
    );
  }

  if (provenance.feedMode === 'LIVE' && provenance.isDelayed) {
    throw new MarketProviderError(
      'PROVENANCE_VIOLATION',
      'Forbidden provenance state: LIVE feedMode cannot be marked isDelayed=true.',
    );
  }

  if (provenance.feedMode === 'DELAYED') {
    if (!provenance.isDelayed || provenance.delayMinutes === null || provenance.delayMinutes <= 0) {
      throw new MarketProviderError(
        'PROVENANCE_VIOLATION',
        'DELAYED feedMode must declare isDelayed=true and delayMinutes > 0.',
      );
    }
  }
}

export interface FreshnessThresholds {
  freshThresholdSeconds: number;
  staleThresholdSeconds: number;
}

/**
 * Classifies data freshness strictly using provider timestamps and declared feedMode.
 * A DELAYED feed never becomes 'FRESH' (live-equivalent) even if the upstream HTTP call just returned;
 * it returns 'DELAYED' within the stale window or 'STALE' beyond staleThresholdSeconds.
 */
export function evaluateDataFreshness(
  provenance: MarketDataProvenance,
  thresholds: FreshnessThresholds = { freshThresholdSeconds: 60, staleThresholdSeconds: 1800 },
  now: Date = new Date(),
): FeedFreshness {
  const refIso = provenance.exchangeTimestamp ?? provenance.marketTimestamp;
  const parsedMs = Date.parse(refIso);
  if (Number.isNaN(parsedMs)) {
    return 'UNAVAILABLE';
  }

  const ageSeconds = Math.max(0, (now.getTime() - parsedMs) / 1000);

  if (provenance.feedMode === 'MOCK') {
    return ageSeconds > thresholds.staleThresholdSeconds ? 'STALE' : 'DELAYED';
  }

  if (provenance.feedMode === 'HISTORICAL') {
    return ageSeconds > thresholds.staleThresholdSeconds ? 'STALE' : 'DELAYED';
  }

  if (provenance.feedMode === 'DELAYED' || provenance.isDelayed) {
    return ageSeconds > thresholds.staleThresholdSeconds ? 'STALE' : 'DELAYED';
  }

  // Only verified LIVE feeds may report FRESH
  if (provenance.feedMode === 'LIVE' && provenance.isLive) {
    if (ageSeconds <= thresholds.freshThresholdSeconds) {
      return 'FRESH';
    }
    if (ageSeconds <= thresholds.staleThresholdSeconds) {
      return 'DELAYED';
    }
    return 'STALE';
  }

  return 'UNAVAILABLE';
}
