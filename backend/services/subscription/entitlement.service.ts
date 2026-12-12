/**
 * @fileoverview Configurable feature entitlement resolver and unconfigured payment gateway guard.
 */

import type { AppEnvConfig } from '../../config/env';
import {
  buildSubscriptionCatalog,
  type PlatformFeatureKey,
  type SubscriptionPlanDefinition,
} from '../../config/subscriptions';
import type { SubscriptionTier } from '../../models/entities';
import type {
  CheckoutSessionResult,
  CreateSubscriptionCheckoutRequest,
  SubscriptionGatewayAdapter,
} from './subscription.types';

export class SubscriptionGatewayError extends Error {
  constructor(
    public readonly code: 'PAYMENT_GATEWAY_NOT_CONFIGURED' | 'PRICING_NOT_CONFIGURED' | 'INVALID_PLAN_TRANSITION',
    message: string,
  ) {
    super(message);
    this.name = 'SubscriptionGatewayError';
  }
}

export class EntitlementService {
  private readonly catalog: Record<SubscriptionTier, SubscriptionPlanDefinition>;

  constructor(env: AppEnvConfig) {
    this.catalog = buildSubscriptionCatalog(env);
  }

  getPlan(tier: SubscriptionTier): SubscriptionPlanDefinition {
    return this.catalog[tier];
  }

  getAllPlans(): SubscriptionPlanDefinition[] {
    return [this.catalog.FREE, this.catalog.PAID];
  }

  hasFeatureAccess(tier: SubscriptionTier, feature: PlatformFeatureKey): boolean {
    // Compliance invariant: essential risk disclosures are NEVER blocked behind a paywall
    if (feature === 'essentialRiskDisclosures') {
      return true;
    }
    return this.catalog[tier].features[feature];
  }

  checkQuota(
    tier: SubscriptionTier,
    resource:
      | 'watchlists'
      | 'symbolsPerWatchlist'
      | 'alerts'
      | 'trackedPortfolios'
      | 'holdingsPerPortfolio'
      | 'portfolioTransactions'
      | 'portfolioAlerts'
      | 'indicatorsPerChart'
      | 'savedScreeners'
      | 'screenerFilters'
      | 'comparisonInstruments'
      | 'dailyAiRequests'
      | 'aiResearchHistory'
      | 'riskHistory'
      | 'scenarioShocks'
      | 'reportHistory',
    currentUsage: number,
  ): { allowed: boolean; limit: number; remaining: number } {
    const limits = this.catalog[tier].limits;
    const limitMap: Record<typeof resource, number> = {
      watchlists: limits.maxWatchlists,
      symbolsPerWatchlist: limits.maxSymbolsPerWatchlist,
      alerts: limits.maxAlerts,
      trackedPortfolios: limits.maxTrackedPortfolios,
      holdingsPerPortfolio: limits.maxHoldingsPerPortfolio,
      portfolioTransactions: limits.maxTransactionsPerPortfolio,
      portfolioAlerts: limits.maxPortfolioAlerts,
      indicatorsPerChart: limits.maxIndicatorsPerChart,
      savedScreeners: limits.maxSavedScreeners,
      screenerFilters: limits.maxScreenerFilters,
      comparisonInstruments: limits.maxComparisonInstruments,
      dailyAiRequests: limits.maxDailyAiRequests,
      aiResearchHistory: limits.maxAiResearchHistory,
      riskHistory: limits.maxRiskHistory,
      scenarioShocks: limits.maxScenarioShocks,
      reportHistory: limits.maxReportHistory,
    };
    const limit = limitMap[resource];
    const allowed = currentUsage < limit;
    return {
      allowed,
      limit,
      remaining: Math.max(0, limit - currentUsage),
    };
  }
}

export class UnconfiguredPaymentGatewayAdapter implements SubscriptionGatewayAdapter {
  readonly providerId: string;
  readonly isConfigured: boolean;

  constructor(env: AppEnvConfig) {
    this.providerId = env.subscription.paymentGatewayProvider;
    this.isConfigured = env.subscription.paymentGatewayConfigured;
  }

  async createCheckoutSession(_request: CreateSubscriptionCheckoutRequest): Promise<CheckoutSessionResult> {
    throw new SubscriptionGatewayError(
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Subscription payment gateway is not configured. Configure approved gateway credentials before enabling checkout.',
    );
  }

  async cancelSubscription(_gatewaySubscriptionRef: string): Promise<{ cancelled: boolean; effectiveAt: string }> {
    throw new SubscriptionGatewayError(
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Subscription payment gateway is not configured.',
    );
  }

  async issueRefund(_gatewayPaymentId: string, _amountInr: string, _reason: string): Promise<{ refundId: string; status: string }> {
    throw new SubscriptionGatewayError(
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Subscription payment gateway is not configured.',
    );
  }
}
