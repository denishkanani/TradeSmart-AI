import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { loadEnvConfig } from '../../backend/config/env';
import { buildSubscriptionCatalog } from '../../backend/config/subscriptions';
import {
  EntitlementService,
  SubscriptionGatewayError,
  UnconfiguredPaymentGatewayAdapter,
} from '../../backend/services/subscription/entitlement.service';
import {
  assertSuggestionCompliance,
  STANDARD_SUGGESTION_DISCLAIMER,
  SuggestionComplianceError,
} from '../../backend/services/suggestions/suggestion.policy';
import type { StockSuggestionRecord } from '../../backend/services/suggestions/suggestion.types';
import { calculatePortfolioTrackingSummary } from '../../backend/services/portfolio/portfolio.calculator';
import type { TrackedHoldingEntity } from '../../backend/models/entities';
import { createBackendApp } from '../../backend/app';

test('Subscription catalog keeps Paid pricing unhardcoded by default and reads configurable env values', () => {
  const defaultEnv = loadEnvConfig({ NODE_ENV: 'test', PORT: '3000' });
  const defaultCatalog = buildSubscriptionCatalog(defaultEnv);

  assert.equal(defaultCatalog.FREE.billing.monthlyPriceInr, 0);
  assert.equal(defaultCatalog.PAID.billing.monthlyPriceInr, null);
  assert.equal(defaultCatalog.PAID.billing.annualPriceInr, null);
  assert.equal(defaultCatalog.PAID.billing.pricingConfigured, false);

  const configuredEnv = loadEnvConfig({
    NODE_ENV: 'test',
    PORT: '3000',
    SUBSCRIPTION_PAID_MONTHLY_INR: '999',
    SUBSCRIPTION_PAID_ANNUAL_INR: '9990',
    SUBSCRIPTION_FREE_MAX_WATCHLISTS: '3',
  });
  const configuredCatalog = buildSubscriptionCatalog(configuredEnv);

  assert.equal(configuredCatalog.PAID.billing.monthlyPriceInr, 999);
  assert.equal(configuredCatalog.PAID.billing.annualPriceInr, 9990);
  assert.equal(configuredCatalog.PAID.billing.pricingConfigured, true);
  assert.equal(configuredCatalog.FREE.limits.maxWatchlists, 3);
});

test('EntitlementService separates Free/Paid access, never paywalls disclosures, and guards unconfigured payment gateway', async () => {
  const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '3000' });
  const entitlements = new EntitlementService(env);

  assert.equal(entitlements.hasFeatureAccess('FREE', 'basicMarketOverview'), true);
  assert.equal(entitlements.hasFeatureAccess('FREE', 'manualPortfolioTracking'), true);
  assert.equal(entitlements.hasFeatureAccess('FREE', 'essentialRiskDisclosures'), true);
  assert.equal(entitlements.hasFeatureAccess('FREE', 'aiMarketIntelligence'), false);
  assert.equal(entitlements.hasFeatureAccess('FREE', 'whatsappNotifications'), false);
  assert.equal(entitlements.hasFeatureAccess('PAID', 'aiMarketIntelligence'), true);
  assert.equal(entitlements.hasFeatureAccess('PAID', 'whatsappNotifications'), true);

  const freeWatchlistQuota = entitlements.checkQuota('FREE', 'watchlists', 2);
  assert.equal(freeWatchlistQuota.allowed, false);
  assert.equal(freeWatchlistQuota.remaining, 0);

  const gateway = new UnconfiguredPaymentGatewayAdapter(env);
  assert.equal(gateway.isConfigured, false);
  await assert.rejects(
    () =>
      gateway.createCheckoutSession({
        userId: 'usr_1',
        targetTier: 'PAID',
        billingCycle: 'MONTHLY',
        successRedirectUrl: 'http://localhost:3000/#/plans-pricing',
        cancelRedirectUrl: 'http://localhost:3000/#/plans-pricing',
      }),
    (err: unknown) =>
      err instanceof SubscriptionGatewayError && err.code === 'PAYMENT_GATEWAY_NOT_CONFIGURED',
  );
});

test('Stock suggestion compliance policy accepts complete disclosures and rejects return guarantees', () => {
  const now = new Date().toISOString();
  const validSuggestion: StockSuggestionRecord = {
    id: 'sug_tcs_1',
    symbol: 'TCS',
    exchange: 'NSE',
    stance: 'HOLD_CANDIDATE',
    signalBias: 'NEUTRAL',
    analysisTimestamp: now,
    dataSource: {
      sourceId: 'mock-deterministic',
      sourceName: 'Deterministic Test Feed',
      feedMode: 'MOCK',
      isLive: false,
      isDelayed: false,
      delayMinutes: null,
      marketTimestamp: now,
      fetchedAt: now,
      disclaimer: 'Simulated market feed for educational verification only.',
    },
    reasoning: 'Consolidating near 50-DMA with balanced sector breadth and moderate valuation support.',
    supportingIndicators: [
      { name: 'RSI (14)', reading: '54.2', interpretation: 'NEUTRAL' },
      { name: 'EMA (50)', reading: 'Above support zone', interpretation: 'BULLISH' },
    ],
    technicalAnalysis: 'Range-bound structure with volume stabilization near key demand.',
    fundamentalAnalysis: 'Consistent operating margins offset by cautious near-term global tech spend.',
    marketTrendAnalysis: 'Broad NIFTY IT trend remains sideways with selective accumulation.',
    riskAssessment: 'Moderate beta; currency and global enterprise budget risks apply.',
    volatilityAnalysis: '20-day annualized volatility remains within historical median range.',
    supportLevelsInr: [3820, 3740],
    resistanceLevelsInr: [4010, 4125],
    scenarios: {
      upsideScenario: 'Sustained close above resistance could test upper channel bounds.',
      downsideScenario: 'Break below 50-DMA support exposes deeper retracement zones.',
    },
    riskLevel: 'MODERATE',
    signalStrength: 'MODERATE',
    signalScorePercent: 62,
    importantLimitations: [
      'Quarterly earnings surprises may invalidate support levels overnight.',
      'Uses deterministic non-live fixture metadata.',
    ],
    disclaimer: STANDARD_SUGGESTION_DISCLAIMER,
    requiredTier: 'FREE',
  };

  assert.doesNotThrow(() => assertSuggestionCompliance(validSuggestion));

  assert.throws(
    () =>
      assertSuggestionCompliance({
        ...validSuggestion,
        reasoning: 'Guaranteed return of 25% over the next quarter on NSE.',
      }),
    SuggestionComplianceError,
  );

  assert.throws(
    () =>
      assertSuggestionCompliance({
        ...validSuggestion,
        importantLimitations: [],
      }),
    SuggestionComplianceError,
  );
});

test('Manual portfolio calculator computes invested cost basis, P&L when priced, and null market values when unpriced', () => {
  const holdings: TrackedHoldingEntity[] = [
    {
      id: 'h1',
      portfolioId: 'pf_1',
      exchange: 'NSE',
      symbol: 'TCS',
      quantity: 10,
      averagePurchasePriceInr: '3500.00',
      purchaseDate: '2025-06-15',
      sector: 'IT Services',
      notes: 'Long-term core holding',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'h2',
      portfolioId: 'pf_1',
      exchange: 'BSE',
      symbol: 'HDFCBANK',
      quantity: 10,
      averagePurchasePriceInr: '1500.00',
      purchaseDate: '2025-08-10',
      sector: 'Banking',
      notes: 'Accumulator tranche',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const pricedSummary = calculatePortfolioTrackingSummary('pf_1', holdings, {
    'NSE:TCS': 3800,
    'BSE:HDFCBANK': 1600,
  });

  assert.equal(pricedSummary.totalInvestedAmountInr, 50000);
  assert.equal(pricedSummary.totalCurrentEstimatedValueInr, 54000);
  assert.equal(pricedSummary.totalUnrealizedPnlInr, 4000);
  assert.equal(pricedSummary.totalUnrealizedPnlPct, 8);
  assert.equal(pricedSummary.valuationComplete, true);
  assert.equal(pricedSummary.stockBreakdown[0].allocationByCostPct, 70);
  assert.equal(pricedSummary.stockBreakdown[1].allocationByCostPct, 30);

  const unpricedSummary = calculatePortfolioTrackingSummary('pf_1', holdings, {
    'NSE:TCS': 3800,
  });

  assert.equal(unpricedSummary.totalInvestedAmountInr, 50000);
  assert.equal(unpricedSummary.valuationComplete, false);
  assert.equal(unpricedSummary.totalCurrentEstimatedValueInr, null);
  assert.equal(unpricedSummary.totalUnrealizedPnlInr, null);
});

test('GET /api/v1/subscription/plans exposes Free/Paid catalog with non-custodial custodyPolicy', async () => {
  const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '3000' });
  const { app } = createBackendApp(env);
  const server = app.listen(0);

  try {
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/subscription/plans`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      success: boolean;
      data: {
        currency: string;
        paymentGatewayConfigured: boolean;
        custodyPolicy: string;
        plans: Array<{ tier: string; billing: { monthlyPriceInr: number | null } }>;
      };
    };

    assert.equal(body.success, true);
    assert.equal(body.data.currency, 'INR');
    assert.equal(body.data.paymentGatewayConfigured, false);
    assert.match(body.data.custodyPolicy, /never accepts investment deposits/i);
    assert.equal(body.data.plans.length, 2);
    assert.equal(body.data.plans[0].tier, 'FREE');
    assert.equal(body.data.plans[1].tier, 'PAID');
    assert.equal(body.data.plans[1].billing.monthlyPriceInr, null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
