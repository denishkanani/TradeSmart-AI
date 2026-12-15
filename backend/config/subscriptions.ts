/**
 * @fileoverview Configurable Free vs Paid subscription plans, feature entitlements, and usage limits.
 * Pricing is loaded strictly from environment/configuration (never hardcoded).
 * Essential risk disclosures are ALWAYS accessible on every tier.
 */

import type { AppEnvConfig } from './env';
import type { SubscriptionTier } from '../models/entities';

export type PlatformFeatureKey =
  | 'basicMarketOverview'
  | 'nseBseStockSearch'
  | 'basicStockCharts'
  | 'basicStockAnalysis'
  | 'basicMarketInsights'
  | 'manualPortfolioTracking'
  | 'essentialRiskDisclosures'
  | 'advancedStockCharts'
  | 'advancedTechnicalIndicators'
  | 'detailedStockAnalysis'
  | 'aiMarketIntelligence'
  | 'advancedStockScreener'
  | 'detailedRiskAnalysis'
  | 'advancedPortfolioAnalytics'
  | 'benchmarkComparison'
  | 'premiumStockInsights'
  | 'advancedPriceAlerts'
  | 'dailyMarketReports'
  | 'basicMarketReports'
  | 'inAppNotifications'
  | 'whatsappNotifications'
  | 'premiumDashboardFeatures';

export interface TierUsageLimits {
  maxWatchlists: number;
  maxSymbolsPerWatchlist: number;
  maxAlerts: number;
  maxTrackedPortfolios: number;
  maxHoldingsPerPortfolio: number;
  maxTransactionsPerPortfolio: number;
  maxPortfolioAlerts: number;
  maxIndicatorsPerChart: number;
  maxSavedScreeners: number;
  maxScreenerFilters: number;
  maxComparisonInstruments: number;
  maxDailyAiRequests: number;
  maxAiResearchHistory: number;
  maxRiskHistory: number;
  maxScenarioShocks: number;
  maxRiskLookbackDays: number;
  maxReportHistory: number;
}

export interface SubscriptionPlanDefinition {
  tier: SubscriptionTier;
  code: string;
  displayName: string;
  description: string;
  billing: {
    currency: 'INR';
    monthlyPriceInr: number | null;
    annualPriceInr: number | null;
    pricingConfigured: boolean;
    billingCategory: 'SAAS_INTELLIGENCE_SUBSCRIPTION';
    custodyDisclaimer: string;
  };
  features: Record<PlatformFeatureKey, boolean>;
  limits: TierUsageLimits;
}

const CUSTODY_DISCLAIMER =
  'Subscription payments cover TradeSmart AI software intelligence access only. TradeSmart AI never holds customer investment funds or executes trades.';

export function buildSubscriptionCatalog(env: AppEnvConfig): Record<SubscriptionTier, SubscriptionPlanDefinition> {
  return {
    FREE: {
      tier: 'FREE',
      code: 'tradesmart-free',
      displayName: 'Free Intelligence Tier',
      description: 'Core NSE/BSE market overview, stock search, basic charts, manual portfolio tracking, and essential disclosures.',
      billing: {
        currency: 'INR',
        monthlyPriceInr: 0,
        annualPriceInr: 0,
        pricingConfigured: true,
        billingCategory: 'SAAS_INTELLIGENCE_SUBSCRIPTION',
        custodyDisclaimer: CUSTODY_DISCLAIMER,
      },
      features: {
        basicMarketOverview: true,
        nseBseStockSearch: true,
        basicStockCharts: true,
        basicStockAnalysis: true,
        basicMarketInsights: true,
        manualPortfolioTracking: true,
        essentialRiskDisclosures: true,
        advancedStockCharts: false,
        advancedTechnicalIndicators: false,
        detailedStockAnalysis: false,
        aiMarketIntelligence: false,
        advancedStockScreener: false,
        detailedRiskAnalysis: false,
        advancedPortfolioAnalytics: false,
        benchmarkComparison: false,
        premiumStockInsights: false,
        advancedPriceAlerts: false,
        dailyMarketReports: false,
        basicMarketReports: true,
        inAppNotifications: true,
        whatsappNotifications: false,
        premiumDashboardFeatures: false,
      },
      limits: {
        maxWatchlists: env.subscription.limits.freeMaxWatchlists,
        maxSymbolsPerWatchlist: env.subscription.limits.freeMaxSymbolsPerWatchlist,
        maxAlerts: env.subscription.limits.freeMaxAlerts,
        maxTrackedPortfolios: env.portfolio.freeMaxPortfolios,
        maxHoldingsPerPortfolio: 20,
        maxTransactionsPerPortfolio: env.portfolio.freeMaxTransactions,
        maxPortfolioAlerts: env.portfolio.freeMaxAlerts,
        maxIndicatorsPerChart: 2,
        maxSavedScreeners: 2,
        maxScreenerFilters: 2,
        maxComparisonInstruments: 2,
        maxDailyAiRequests: env.ai.freeDailyRequests,
        maxAiResearchHistory: env.ai.freeHistoryLimit,
        maxRiskHistory: env.risk.freeHistoryLimit,
        maxScenarioShocks: 3,
        maxRiskLookbackDays: 90,
        maxReportHistory: env.reports.freeHistoryLimit,
      },
    },
    PAID: {
      tier: 'PAID',
      code: 'tradesmart-pro',
      displayName: 'Paid Intelligence Tier',
      description: 'Advanced technical charting, AI market intelligence, deep stock screening, risk analytics, daily reports, and multi-channel alerts.',
      billing: {
        currency: 'INR',
        monthlyPriceInr: env.subscription.paidMonthlyPriceInr,
        annualPriceInr: env.subscription.paidAnnualPriceInr,
        pricingConfigured:
          env.subscription.paidMonthlyPriceInr !== null || env.subscription.paidAnnualPriceInr !== null,
        billingCategory: 'SAAS_INTELLIGENCE_SUBSCRIPTION',
        custodyDisclaimer: CUSTODY_DISCLAIMER,
      },
      features: {
        basicMarketOverview: true,
        nseBseStockSearch: true,
        basicStockCharts: true,
        basicStockAnalysis: true,
        basicMarketInsights: true,
        manualPortfolioTracking: true,
        essentialRiskDisclosures: true,
        advancedStockCharts: true,
        advancedTechnicalIndicators: true,
        detailedStockAnalysis: true,
        aiMarketIntelligence: true,
        advancedStockScreener: true,
        detailedRiskAnalysis: true,
        advancedPortfolioAnalytics: true,
        benchmarkComparison: true,
        premiumStockInsights: true,
        advancedPriceAlerts: true,
        dailyMarketReports: true,
        basicMarketReports: true,
        inAppNotifications: true,
        whatsappNotifications: true,
        premiumDashboardFeatures: true,
      },
      limits: {
        maxWatchlists: env.subscription.limits.paidMaxWatchlists,
        maxSymbolsPerWatchlist: env.subscription.limits.paidMaxSymbolsPerWatchlist,
        maxAlerts: env.subscription.limits.paidMaxAlerts,
        maxTrackedPortfolios: env.portfolio.paidMaxPortfolios,
        maxHoldingsPerPortfolio: 500,
        maxTransactionsPerPortfolio: env.portfolio.paidMaxTransactions,
        maxPortfolioAlerts: env.portfolio.paidMaxAlerts,
        maxIndicatorsPerChart: 12,
        maxSavedScreeners: 25,
        maxScreenerFilters: 12,
        maxComparisonInstruments: 5,
        maxDailyAiRequests: env.ai.paidDailyRequests,
        maxAiResearchHistory: env.ai.paidHistoryLimit,
        maxRiskHistory: env.risk.paidHistoryLimit,
        maxScenarioShocks: 25,
        maxRiskLookbackDays: 365,
        maxReportHistory: env.reports.paidHistoryLimit,
      },
    },
  };
}
