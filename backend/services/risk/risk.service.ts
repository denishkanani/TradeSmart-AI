/**
 * @fileoverview Unified Phase 9 Risk Analysis & Investment Intelligence Service.
 * Orchestrates deterministic stock risk, portfolio exposure & historical risk, correlation matrix,
 * hypothetical scenario stress testing, optional Phase 8 evidence-grounded AI explanation,
 * server-side Free/Paid entitlement checks, bounded caching, and persisted report history.
 */

import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type { RiskReportHistoryEntity, SubscriptionTier } from '../../models/entities';
import type {
  FeedFreshness,
  InstrumentDirectoryRecord,
  NormalizedMarketQuote,
  NormalizedOhlcvBar,
} from '../../providers/market_data/types';
import type { Exchange } from '../../schemas/market.schema';
import type { AiIntelligenceService } from '../ai/ai.service';
import type { EvidenceReferenceItem } from '../ai/ai.types';
import type { MarketDataService } from '../market_data/marketData.service';
import { EntitlementService } from '../subscription/entitlement.service';
import { buildPortfolioExposureAnalysis } from './risk.exposure-analysis';
import { resolveLookbackDays } from './risk.normalization';
import {
  buildCorrelationMatrixFromCandles,
  buildPortfolioHistoricalRisk,
} from './risk.portfolio-analysis';
import { runHypotheticalScenarioStress } from './risk.scenario-engine';
import { buildStockRiskAnalysis } from './risk.stock-analysis';
import {
  MANDATORY_RISK_DISCLAIMER,
  type PortfolioRiskAnalysisReport,
  type RiskAnalysisDepth,
  type RiskEngineStatusResponse,
  type RiskLookbackPeriod,
  type ScenarioStressRequestInput,
  type ScenarioStressReport,
  type StandaloneCorrelationReport,
  type StockRiskAnalysisReport,
  type VolatilityThresholdConfig,
} from './risk.types';
import { validateScenarioShocksDomain } from './risk.validation';

interface RiskCacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

function collectFiniteNumbersFromObject(input: unknown, out: Set<number>): void {
  if (typeof input === 'number' && Number.isFinite(input)) {
    out.add(Number(input.toFixed(4)));
    out.add(Number(input.toFixed(2)));
    out.add(Number(input.toFixed(1)));
    out.add(Math.round(input));
    return;
  }
  if (Array.isArray(input)) {
    for (const item of input) collectFiniteNumbersFromObject(item, out);
    return;
  }
  if (input && typeof input === 'object') {
    for (const val of Object.values(input as Record<string, unknown>)) {
      collectFiniteNumbersFromObject(val, out);
    }
  }
}

export class RiskAnalysisService {
  private readonly entitlements: EntitlementService;
  private readonly cache = new Map<string, RiskCacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly maxCacheEntries = 150;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly marketService: MarketDataService,
    private readonly repository: PersistenceRepository,
    private readonly aiService: AiIntelligenceService,
  ) {
    this.entitlements = new EntitlementService(env);
  }

  private get thresholds(): VolatilityThresholdConfig {
    return {
      lowMaxPct: this.env.risk.volLowMaxPct,
      moderateMaxPct: this.env.risk.volModerateMaxPct,
      highMaxPct: this.env.risk.volHighMaxPct,
    };
  }

  private get cacheTtlMs(): number {
    return this.env.risk.cacheTtlSeconds * 1000;
  }

  clearCaches(): void {
    this.cache.clear();
  }

  private getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs <= Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return structuredClone(entry.value) as T;
  }

  private setCached<T>(key: string, value: T): void {
    if (this.cache.size >= this.maxCacheEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, {
      value: structuredClone(value),
      expiresAtMs: Date.now() + this.cacheTtlMs,
    });
  }

  private async runDeduplicated<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) {
      return structuredClone(await existing) as T;
    }
    const promise = fn();
    this.inFlight.set(key, promise);
    try {
      const result = await promise;
      return result;
    } finally {
      this.inFlight.delete(key);
    }
  }

  private enforceDepthEntitlement(tier: SubscriptionTier, requestedDepth?: RiskAnalysisDepth): RiskAnalysisDepth {
    const hasDetailed = this.entitlements.hasFeatureAccess(tier, 'detailedRiskAnalysis');
    if (requestedDepth === 'DETAILED' && !hasDetailed) {
      throw new HttpApiError(
        403,
        'RISK_TIER_REQUIRED',
        'Detailed risk analytics (downside volatility, rolling volatility curves, return distribution, and overnight gaps) require a Paid subscription.',
        { requiredTier: 'PAID', currentTier: tier, feature: 'detailedRiskAnalysis' },
      );
    }
    return requestedDepth ?? (hasDetailed ? 'DETAILED' : 'BASIC');
  }

  private enforceLookbackEntitlement(tier: SubscriptionTier, period: RiskLookbackPeriod): number {
    const requestedDays = resolveLookbackDays(period);
    const plan = this.entitlements.getPlan(tier);
    const maxDays = plan.limits.maxRiskLookbackDays;
    if (requestedDays > maxDays + 10) {
      throw new HttpApiError(
        403,
        'RISK_LOOKBACK_TIER_REQUIRED',
        `Lookback period "${period}" exceeds your ${tier} tier maximum of ${maxDays} days. Upgrade to Paid for up to 1Y historical risk windows.`,
        { requiredTier: 'PAID', currentTier: tier, maxDays },
      );
    }
    return requestedDays;
  }

  async getStatus(tier: SubscriptionTier): Promise<RiskEngineStatusResponse> {
    const plan = this.entitlements.getPlan(tier);
    const aiStatus = await this.aiService.getStatus(tier);
    const overview = await this.marketService.getMarketOverview().catch(() => null);

    return {
      operational: true,
      deterministicCalculationsReady: true,
      marketDataProvider: {
        providerId: overview?.feed.providerId ?? this.env.marketData.activeProviderId,
        feedMode:
          overview?.feed.feedMode && overview.feed.feedMode !== 'UNCONFIGURED'
            ? overview.feed.feedMode
            : 'HISTORICAL',
        freshness: overview?.feed.freshness ?? 'UNAVAILABLE',
      },
      aiExplainer: {
        configured: aiStatus.aiProvider.configured,
        providerId: aiStatus.aiProvider.providerId,
        modelId: aiStatus.aiProvider.modelId,
        message: aiStatus.aiProvider.message,
      },
      thresholds: this.thresholds,
      bounds: {
        correlationMinSamples: this.env.risk.correlationMinSamples,
        scenarioMinPct: this.env.risk.scenarioMinPct,
        scenarioMaxPct: this.env.risk.scenarioMaxPct,
      },
      tier,
      entitlements: {
        detailedRiskAnalysis: this.entitlements.hasFeatureAccess(tier, 'detailedRiskAnalysis'),
        correlationMatrixAccess: this.entitlements.hasFeatureAccess(tier, 'detailedRiskAnalysis'),
        maxComparisonInstruments: plan.limits.maxComparisonInstruments,
        maxScenarioShocks: plan.limits.maxScenarioShocks,
        maxRiskLookbackDays: plan.limits.maxRiskLookbackDays,
        maxRiskHistory: plan.limits.maxRiskHistory,
      },
      disclaimer: MANDATORY_RISK_DISCLAIMER,
    };
  }

  async analyzeStockRisk(input: {
    userId: string | null;
    tier: SubscriptionTier;
    exchange: Exchange;
    symbol: string;
    lookbackPeriod: RiskLookbackPeriod;
    depth?: RiskAnalysisDepth;
    includeAiExplanation?: boolean;
    focusPrompt?: string;
    saveToHistory?: boolean;
    bypassCache?: boolean;
  }): Promise<StockRiskAnalysisReport> {
    const cleanSymbol = input.symbol.trim().toUpperCase();
    const depth = this.enforceDepthEntitlement(input.tier, input.depth);
    const effectiveLookbackDays = this.enforceLookbackEntitlement(input.tier, input.lookbackPeriod);

    const cacheKey = `stock-risk:${input.exchange}:${cleanSymbol}:${input.lookbackPeriod}:${depth}`;
    let report: StockRiskAnalysisReport | null = !input.bypassCache
      ? this.getCached<StockRiskAnalysisReport>(cacheKey)
      : null;

    if (report) {
      report.calculationMetadata.cached = true;
      report.calculationMetadata.tier = input.tier;
    } else {
      report = await this.runDeduplicated(cacheKey, async () => {
        const candleLimit = Math.min(365, Math.max(40, effectiveLookbackDays));
        const [quoteRes, instrumentRes, historyRes] = await Promise.all([
          this.marketService.getQuote(input.exchange, cleanSymbol).catch(() => null),
          this.marketService.getInstrument(input.exchange, cleanSymbol).catch(() => null),
          this.marketService.getHistoricalCandles(input.exchange, cleanSymbol, '1D', candleLimit).catch(() => null),
        ]);

        if (!quoteRes && !historyRes) {
          throw new HttpApiError(
            404,
            'RISK_INSTRUMENT_DATA_UNAVAILABLE',
            `No verified market quote or historical OHLCV data is available for ${input.exchange}:${cleanSymbol}.`,
          );
        }

        const built = buildStockRiskAnalysis({
          exchange: input.exchange,
          symbol: cleanSymbol,
          instrument: instrumentRes,
          quote: quoteRes,
          candles: historyRes?.candles ?? [],
          provenance: historyRes?.provenance ?? quoteRes?.provenance ?? null,
          freshness: quoteRes?.freshness ?? historyRes?.freshness ?? 'UNAVAILABLE',
          lookbackPeriod: input.lookbackPeriod,
          effectiveLookbackDays,
          depth,
          tier: input.tier,
          thresholds: this.thresholds,
        });

        this.setCached(cacheKey, built);
        return built;
      });
    }

    if (input.includeAiExplanation) {
      const validatedMetrics = {
        instrumentId: report.instrument.instrumentId,
        lastPrice: report.instrument.lastPrice,
        classification: report.classification.label,
        annualizedVolatilityPct: report.priceRisk.annualizedVolatilityPct,
        downsideVolatilityAnnualizedPct: report.priceRisk.downsideVolatilityAnnualizedPct,
        maxDrawdownPct: report.priceRisk.maxDrawdownPct,
        currentDrawdownFromPeakPct: report.priceRisk.currentDrawdownFromPeakPct,
        rsi14: report.momentumTrendRisk.rsi14,
        volumeCoveragePct: report.liquidityVolumeRisk.volumeCoveragePct,
        candleCount: report.dataCoverage.candleCount,
      };
      const numberPool = new Set<number>();
      collectFiniteNumbersFromObject(validatedMetrics, numberPool);
      collectFiniteNumbersFromObject(report.classification.thresholds, numberPool);

      const explanation = await this.aiService.explainValidatedRiskMetrics({
        userId: input.userId,
        tier: input.tier,
        reportType: 'STOCK_RISK',
        subjectLabel: `${report.instrument.instrumentId} (${report.instrument.companyName})`,
        validatedMetrics,
        evidenceReferences: report.evidenceReferences,
        allowedInstrumentIds: [report.instrument.instrumentId],
        verifiedNumberPool: Array.from(numberPool),
        focusPrompt: input.focusPrompt,
      });

      report = {
        ...report,
        aiExplanation: {
          ...explanation,
          disclaimer: MANDATORY_RISK_DISCLAIMER,
        },
      };
    }

    if (input.saveToHistory && input.userId && this.repository.isConfigured) {
      const saved = await this.repository.createRiskReportHistory({
        userId: input.userId,
        reportType: 'STOCK_RISK',
        title: `${report.instrument.instrumentId} Risk Profile (${input.lookbackPeriod})`,
        subjectKey: report.instrument.instrumentId,
        portfolioId: null,
        summaryMetrics: {
          classification: report.classification.label,
          annualizedVolatilityPct: report.priceRisk.annualizedVolatilityPct,
          maxDrawdownPct: report.priceRisk.maxDrawdownPct,
          candleCount: report.dataCoverage.candleCount,
        },
        fullReport: report as unknown as Record<string, unknown>,
        calculationMetadata: report.calculationMetadata as unknown as Record<string, unknown>,
      });
      report = { ...report, historyId: saved.id };
    }

    return report;
  }

  private async loadOwnedPortfolioWithMarketData(input: {
    userId: string;
    portfolioId: string;
    candleLimit: number;
    loadCandles: boolean;
  }) {
    const portfolio = await this.repository.getPortfolioById(input.portfolioId);
    if (!portfolio) {
      throw new HttpApiError(404, 'PORTFOLIO_NOT_FOUND', 'Tracked portfolio not found.');
    }
    if (portfolio.userId !== input.userId) {
      throw new HttpApiError(
        403,
        'FORBIDDEN_RESOURCE_OWNERSHIP',
        'You do not have permission to access this portfolio.',
      );
    }

    const holdings = await this.repository.listPortfolioHoldings(portfolio.id);

    const uniqueKeys = new Map<string, { exchange: Exchange; symbol: string }>();
    for (const h of holdings) {
      const sym = h.symbol.toUpperCase();
      uniqueKeys.set(`${h.exchange}:${sym}`, { exchange: h.exchange, symbol: sym });
    }
    const uniqueInstruments = [...uniqueKeys.values()];

    const quotesByKey: Record<string, NormalizedMarketQuote | null> = {};
    const instrumentsByKey: Record<string, InstrumentDirectoryRecord | null> = {};
    const candlesByInstrument: Record<string, NormalizedOhlcvBar[]> = {};

    let providerId = this.env.marketData.activeProviderId;
    let feedMode: 'LIVE' | 'DELAYED' | 'HISTORICAL' | 'MOCK' = 'HISTORICAL';
    let worstFreshness: FeedFreshness = 'FRESH';

    if (uniqueInstruments.length > 0) {
      const batch = await this.marketService
        .getBatchQuotes(uniqueInstruments)
        .catch(() => null);
      if (batch) {
        for (const q of batch.items) {
          const key = `${q.exchange}:${q.symbol.toUpperCase()}`;
          quotesByKey[key] = q;
          providerId = q.provenance.sourceId;
          feedMode = q.provenance.feedMode;
          if (q.freshness === 'STALE') worstFreshness = 'STALE';
          else if (q.freshness === 'DELAYED' && worstFreshness === 'FRESH') {
            worstFreshness = 'DELAYED';
          }
        }
      }

      await Promise.all(
        uniqueInstruments.map(async (inst) => {
          const key = `${inst.exchange}:${inst.symbol}`;
          const [dir, hist] = await Promise.all([
            this.marketService.getInstrument(inst.exchange, inst.symbol).catch(() => null),
            input.loadCandles
              ? this.marketService
                  .getHistoricalCandles(inst.exchange, inst.symbol, '1D', input.candleLimit)
                  .catch(() => null)
              : Promise.resolve(null),
          ]);
          instrumentsByKey[key] = dir;
          if (hist) {
            candlesByInstrument[key] = hist.candles;
            providerId = hist.provenance.sourceId;
            feedMode = hist.provenance.feedMode;
          } else {
            candlesByInstrument[key] = [];
          }
        }),
      );
    } else {
      worstFreshness = 'UNAVAILABLE';
    }

    const exposure = buildPortfolioExposureAnalysis({
      portfolioId: portfolio.id,
      portfolioName: portfolio.name,
      holdings,
      quotesByKey,
      instrumentsByKey,
    });

    if (exposure.unpricedHoldingCount === exposure.holdingCount && exposure.holdingCount > 0) {
      worstFreshness = 'UNAVAILABLE';
    } else if (exposure.staleHoldingCount > 0) {
      worstFreshness = 'STALE';
    }

    return {
      portfolio,
      holdings,
      uniqueInstruments,
      exposure,
      candlesByInstrument,
      providerId,
      feedMode,
      freshness: worstFreshness,
    };
  }

  async analyzePortfolioRisk(input: {
    userId: string;
    tier: SubscriptionTier;
    portfolioId: string;
    lookbackPeriod: RiskLookbackPeriod;
    depth?: RiskAnalysisDepth;
    includeAiExplanation?: boolean;
    focusPrompt?: string;
    saveToHistory?: boolean;
  }): Promise<PortfolioRiskAnalysisReport> {
    const depth = this.enforceDepthEntitlement(input.tier, input.depth);
    const effectiveLookbackDays = this.enforceLookbackEntitlement(input.tier, input.lookbackPeriod);
    const candleLimit = Math.min(365, Math.max(40, effectiveLookbackDays));

    const loaded = await this.loadOwnedPortfolioWithMarketData({
      userId: input.userId,
      portfolioId: input.portfolioId,
      candleLimit,
      loadCandles: true,
    });

    const detailed = depth === 'DETAILED';
    const historicalRisk = buildPortfolioHistoricalRisk({
      holdings: loaded.holdings,
      exposure: loaded.exposure,
      candlesByInstrument: loaded.candlesByInstrument,
      thresholds: this.thresholds,
      detailed,
    });

    const canAccessCorrelation = this.entitlements.hasFeatureAccess(
      input.tier,
      'detailedRiskAnalysis',
    );
    const correlation = canAccessCorrelation
      ? buildCorrelationMatrixFromCandles({
          instruments: loaded.uniqueInstruments,
          candlesByInstrument: loaded.candlesByInstrument,
          minRequiredSamples: this.env.risk.correlationMinSamples,
        })
      : {
          status: 'TIER_RESTRICTED' as const,
          minRequiredSamples: this.env.risk.correlationMinSamples,
          alignedTradingDays: 0,
          startDate: null,
          endDate: null,
          instruments: loaded.uniqueInstruments.map((i) => ({
            instrumentId: `${i.exchange}:${i.symbol}`,
            exchange: i.exchange,
            symbol: i.symbol,
            sampleCount: (loaded.candlesByInstrument[`${i.exchange}:${i.symbol}`] ?? []).length,
          })),
          matrix: [],
          highCorrelationPairs: [],
          negativeCorrelationPairs: [],
          correlatedClusters: [],
          averagePairwiseCorrelation: null,
          limitations: [
            'Full portfolio correlation matrix and correlated-group detection require a Paid subscription.',
          ],
        };

    const nowIso = new Date().toISOString();
    const evidenceReferences: EvidenceReferenceItem[] = [
      {
        evidenceId: `EV-PORTFOLIO-EXP-${loaded.portfolio.id.slice(0, 8)}`,
        sourceProvider: 'tradesmart-deterministic-risk-engine',
        instrumentId: `PORTFOLIO:${loaded.portfolio.id}`,
        exchange: 'ALL',
        dataType: 'DETERMINISTIC_RISK_METRICS',
        observationTimestamp: nowIso,
        feedMode: loaded.feedMode,
        isLive: loaded.feedMode === 'LIVE',
        isDelayed: loaded.feedMode === 'DELAYED',
        candleDateRange: null,
        freshness: loaded.freshness,
        summary: `Holdings: ${loaded.exposure.holdingCount} (${loaded.exposure.pricedHoldingCount} priced); Invested INR ${loaded.exposure.totalInvestedAmountInr.toFixed(2)}; HHI ${loaded.exposure.concentration.hhiScore ?? 'N/A'}; Largest holding ${loaded.exposure.concentration.largestHoldingSymbol ?? 'N/A'} (${loaded.exposure.concentration.largestHoldingPct ?? 'N/A'}%).`,
        verifiedNumbers: [
          loaded.exposure.holdingCount,
          loaded.exposure.pricedHoldingCount,
          loaded.exposure.totalInvestedAmountInr,
          ...(loaded.exposure.concentration.hhiScore !== null
            ? [loaded.exposure.concentration.hhiScore]
            : []),
        ],
      },
      {
        evidenceId: `EV-PORTFOLIO-HIST-${loaded.portfolio.id.slice(0, 8)}`,
        sourceProvider: 'tradesmart-deterministic-risk-engine',
        instrumentId: `PORTFOLIO:${loaded.portfolio.id}`,
        exchange: 'ALL',
        dataType: 'DETERMINISTIC_RISK_METRICS',
        observationTimestamp: nowIso,
        feedMode: loaded.feedMode,
        isLive: loaded.feedMode === 'LIVE',
        isDelayed: loaded.feedMode === 'DELAYED',
        candleDateRange:
          historicalRisk.startDate && historicalRisk.endDate
            ? {
                from: historicalRisk.startDate,
                to: historicalRisk.endDate,
                count: historicalRisk.alignedTradingDays,
              }
            : null,
        freshness: loaded.freshness,
        summary: `Historical Risk (${historicalRisk.alignedTradingDays} aligned days): Annualized Vol ${historicalRisk.annualizedVolatilityPct !== null ? `${historicalRisk.annualizedVolatilityPct.toFixed(2)}%` : 'Insufficient Data'}; Max Drawdown ${historicalRisk.maxDrawdownPct !== null ? `${historicalRisk.maxDrawdownPct.toFixed(2)}%` : 'Insufficient Data'}.`,
        verifiedNumbers: [
          historicalRisk.alignedTradingDays,
          ...(historicalRisk.annualizedVolatilityPct !== null
            ? [historicalRisk.annualizedVolatilityPct]
            : []),
          ...(historicalRisk.maxDrawdownPct !== null ? [historicalRisk.maxDrawdownPct] : []),
        ],
      },
    ];

    let report: PortfolioRiskAnalysisReport = {
      reportType: 'PORTFOLIO_RISK',
      portfolioId: loaded.portfolio.id,
      portfolioName: loaded.portfolio.name,
      exposure: loaded.exposure,
      historicalRisk,
      correlation,
      evidenceReferences,
      calculationMetadata: {
        calculatedAt: nowIso,
        lookbackPeriod: input.lookbackPeriod,
        effectiveLookbackDays,
        annualizationFactor: 252,
        dataFeedMode: loaded.feedMode,
        providerId: loaded.providerId,
        freshness: loaded.freshness,
        staleDataWarning: loaded.exposure.staleHoldingCount > 0,
        stalenessDetails:
          loaded.exposure.staleHoldingCount > 0
            ? `${loaded.exposure.staleHoldingCount} holding(s) have stale quotes.`
            : null,
        depth,
        tier: input.tier,
        cached: false,
      },
      aiExplanation: {
        status: 'NOT_REQUESTED',
        summary: null,
        keyRiskDrivers: [],
        educationalContext: [],
        limitations: [],
        evidenceIdsUsed: [],
        providerId: 'none',
        modelId: 'none',
        generatedAt: null,
        disclaimer: MANDATORY_RISK_DISCLAIMER,
        message: null,
      },
      disclaimer: MANDATORY_RISK_DISCLAIMER,
    };

    if (input.includeAiExplanation) {
      const validatedMetrics = {
        portfolioName: loaded.portfolio.name,
        holdingCount: loaded.exposure.holdingCount,
        totalInvestedAmountInr: loaded.exposure.totalInvestedAmountInr,
        totalCurrentEstimatedValueInr: loaded.exposure.totalCurrentEstimatedValueInr,
        dataCoveragePct: loaded.exposure.dataCoveragePct,
        largestHoldingSymbol: loaded.exposure.concentration.largestHoldingSymbol,
        largestHoldingPct: loaded.exposure.concentration.largestHoldingPct,
        top5HoldingsPct: loaded.exposure.concentration.top5HoldingsPct,
        hhiScore: loaded.exposure.concentration.hhiScore,
        annualizedVolatilityPct: historicalRisk.annualizedVolatilityPct,
        maxDrawdownPct: historicalRisk.maxDrawdownPct,
        averagePairwiseCorrelation: correlation.averagePairwiseCorrelation,
      };
      const numberPool = new Set<number>();
      collectFiniteNumbersFromObject(validatedMetrics, numberPool);
      collectFiniteNumbersFromObject(loaded.exposure.sectorAllocations, numberPool);

      const explanation = await this.aiService.explainValidatedRiskMetrics({
        userId: input.userId,
        tier: input.tier,
        reportType: 'PORTFOLIO_RISK',
        subjectLabel: `Manual Portfolio "${loaded.portfolio.name}"`,
        validatedMetrics,
        evidenceReferences,
        allowedInstrumentIds: loaded.uniqueInstruments.map((i) => `${i.exchange}:${i.symbol}`),
        verifiedNumberPool: Array.from(numberPool),
        focusPrompt: input.focusPrompt,
      });

      report = {
        ...report,
        aiExplanation: {
          ...explanation,
          disclaimer: MANDATORY_RISK_DISCLAIMER,
        },
      };
    }

    if (input.saveToHistory && this.repository.isConfigured) {
      const saved = await this.repository.createRiskReportHistory({
        userId: input.userId,
        reportType: 'PORTFOLIO_RISK',
        title: `${loaded.portfolio.name} Risk Analysis (${input.lookbackPeriod})`,
        subjectKey: `PORTFOLIO:${loaded.portfolio.id}`,
        portfolioId: loaded.portfolio.id,
        summaryMetrics: {
          holdingCount: loaded.exposure.holdingCount,
          hhiScore: loaded.exposure.concentration.hhiScore,
          annualizedVolatilityPct: historicalRisk.annualizedVolatilityPct,
          maxDrawdownPct: historicalRisk.maxDrawdownPct,
          dataCoveragePct: loaded.exposure.dataCoveragePct,
        },
        fullReport: report as unknown as Record<string, unknown>,
        calculationMetadata: report.calculationMetadata as unknown as Record<string, unknown>,
      });
      report = { ...report, historyId: saved.id };
    }

    return report;
  }

  async analyzeCorrelation(input: {
    userId: string | null;
    tier: SubscriptionTier;
    instruments: Array<{ exchange: Exchange; symbol: string }>;
    lookbackPeriod: RiskLookbackPeriod;
    includeAiExplanation?: boolean;
    focusPrompt?: string;
    saveToHistory?: boolean;
  }): Promise<StandaloneCorrelationReport> {
    if (!this.entitlements.hasFeatureAccess(input.tier, 'detailedRiskAnalysis')) {
      throw new HttpApiError(
        403,
        'RISK_CORRELATION_TIER_REQUIRED',
        'Multi-stock correlation matrix analysis requires a Paid subscription.',
        { requiredTier: 'PAID', currentTier: input.tier, feature: 'detailedRiskAnalysis' },
      );
    }

    const plan = this.entitlements.getPlan(input.tier);
    const maxInstruments = Math.max(plan.limits.maxComparisonInstruments, 10);
    if (input.instruments.length > maxInstruments) {
      throw new HttpApiError(
        400,
        'RISK_CORRELATION_LIMIT_EXCEEDED',
        `Correlation analysis supports up to ${maxInstruments} instruments per request.`,
      );
    }

    const effectiveLookbackDays = this.enforceLookbackEntitlement(input.tier, input.lookbackPeriod);
    const candleLimit = Math.min(365, Math.max(40, effectiveLookbackDays));

    const candlesByInstrument: Record<string, NormalizedOhlcvBar[]> = {};
    const feedMeta: {
      providerId: string;
      feedMode: 'LIVE' | 'DELAYED' | 'HISTORICAL' | 'MOCK';
      freshness: FeedFreshness;
    } = {
      providerId: this.env.marketData.activeProviderId,
      feedMode: 'HISTORICAL',
      freshness: 'FRESH',
    };

    await Promise.all(
      input.instruments.map(async (inst) => {
        const sym = inst.symbol.toUpperCase();
        const key = `${inst.exchange}:${sym}`;
        const hist = await this.marketService
          .getHistoricalCandles(inst.exchange, sym, '1D', candleLimit)
          .catch(() => null);
        if (hist) {
          candlesByInstrument[key] = hist.candles;
          feedMeta.providerId = hist.provenance.sourceId;
          feedMeta.feedMode = hist.provenance.feedMode;
          if (hist.freshness === 'STALE') feedMeta.freshness = 'STALE';
          else if (hist.freshness === 'DELAYED' && feedMeta.freshness === 'FRESH') {
            feedMeta.freshness = 'DELAYED';
          }
        } else {
          candlesByInstrument[key] = [];
        }
      }),
    );

    const correlation = buildCorrelationMatrixFromCandles({
      instruments: input.instruments,
      candlesByInstrument,
      minRequiredSamples: this.env.risk.correlationMinSamples,
    });

    const nowIso = new Date().toISOString();
    const subjectList = correlation.instruments.map((i) => i.instrumentId);
    const evidenceReferences: EvidenceReferenceItem[] = [
      {
        evidenceId: `EV-CORR-${subjectList.length}INST`,
        sourceProvider: 'tradesmart-deterministic-risk-engine',
        instrumentId: subjectList.join(','),
        exchange: 'ALL',
        dataType: 'DETERMINISTIC_RISK_METRICS',
        observationTimestamp: nowIso,
        feedMode: feedMeta.feedMode,
        isLive: feedMeta.feedMode === 'LIVE',
        isDelayed: feedMeta.feedMode === 'DELAYED',
        candleDateRange:
          correlation.startDate && correlation.endDate
            ? {
                from: correlation.startDate,
                to: correlation.endDate,
                count: correlation.alignedTradingDays,
              }
            : null,
        freshness: feedMeta.freshness,
        summary: `Correlation status: ${correlation.status}; Aligned trading days: ${correlation.alignedTradingDays}; Average pairwise r: ${correlation.averagePairwiseCorrelation ?? 'N/A'}; High-correlation pairs: ${correlation.highCorrelationPairs.length}.`,
        verifiedNumbers: [
          correlation.alignedTradingDays,
          correlation.highCorrelationPairs.length,
          ...(correlation.averagePairwiseCorrelation !== null
            ? [correlation.averagePairwiseCorrelation]
            : []),
        ],
      },
    ];

    let report: StandaloneCorrelationReport = {
      reportType: 'CORRELATION_ANALYSIS',
      correlation,
      evidenceReferences,
      calculationMetadata: {
        calculatedAt: nowIso,
        lookbackPeriod: input.lookbackPeriod,
        effectiveLookbackDays,
        annualizationFactor: 252,
        dataFeedMode: feedMeta.feedMode,
        providerId: feedMeta.providerId,
        freshness: feedMeta.freshness,
        staleDataWarning: feedMeta.freshness === 'STALE',
        stalenessDetails:
          feedMeta.freshness === 'STALE'
            ? 'One or more historical series reported stale freshness.'
            : null,
        depth: 'DETAILED',
        tier: input.tier,
        cached: false,
      },
      aiExplanation: {
        status: 'NOT_REQUESTED',
        summary: null,
        keyRiskDrivers: [],
        educationalContext: [],
        limitations: [],
        evidenceIdsUsed: [],
        providerId: 'none',
        modelId: 'none',
        generatedAt: null,
        disclaimer: MANDATORY_RISK_DISCLAIMER,
        message: null,
      },
      disclaimer: MANDATORY_RISK_DISCLAIMER,
    };

    if (input.includeAiExplanation) {
      const validatedMetrics = {
        status: correlation.status,
        alignedTradingDays: correlation.alignedTradingDays,
        averagePairwiseCorrelation: correlation.averagePairwiseCorrelation,
        highCorrelationPairs: correlation.highCorrelationPairs.slice(0, 5),
        negativeCorrelationPairs: correlation.negativeCorrelationPairs.slice(0, 5),
      };
      const numberPool = new Set<number>();
      collectFiniteNumbersFromObject(validatedMetrics, numberPool);

      const explanation = await this.aiService.explainValidatedRiskMetrics({
        userId: input.userId,
        tier: input.tier,
        reportType: 'CORRELATION_ANALYSIS',
        subjectLabel: `Correlation Matrix (${subjectList.join(', ')})`,
        validatedMetrics,
        evidenceReferences,
        allowedInstrumentIds: subjectList,
        verifiedNumberPool: Array.from(numberPool),
        focusPrompt: input.focusPrompt,
      });

      report = {
        ...report,
        aiExplanation: {
          ...explanation,
          disclaimer: MANDATORY_RISK_DISCLAIMER,
        },
      };
    }

    if (input.saveToHistory && input.userId && this.repository.isConfigured) {
      const saved = await this.repository.createRiskReportHistory({
        userId: input.userId,
        reportType: 'CORRELATION_ANALYSIS',
        title: `Correlation Matrix (${subjectList.slice(0, 3).join(', ')}${subjectList.length > 3 ? ` +${subjectList.length - 3}` : ''})`,
        subjectKey: subjectList.join(',').slice(0, 150),
        portfolioId: null,
        summaryMetrics: {
          instrumentCount: subjectList.length,
          alignedTradingDays: correlation.alignedTradingDays,
          averagePairwiseCorrelation: correlation.averagePairwiseCorrelation,
          highCorrelationPairCount: correlation.highCorrelationPairs.length,
        },
        fullReport: report as unknown as Record<string, unknown>,
        calculationMetadata: report.calculationMetadata as unknown as Record<string, unknown>,
      });
      report = { ...report, historyId: saved.id };
    }

    return report;
  }

  async runScenarioStressTest(
    userId: string,
    tier: SubscriptionTier,
    input: ScenarioStressRequestInput,
  ): Promise<ScenarioStressReport> {
    const plan = this.entitlements.getPlan(tier);
    const domainCheck = validateScenarioShocksDomain(input.shocks, {
      minPct: this.env.risk.scenarioMinPct,
      maxPct: this.env.risk.scenarioMaxPct,
      maxShocks: plan.limits.maxScenarioShocks,
    });
    if (domainCheck.ok === false) {
      const status = domainCheck.code === 'RISK_SCENARIO_QUOTA_EXCEEDED' ? 403 : 400;
      throw new HttpApiError(status, domainCheck.code, domainCheck.message);
    }

    const needCandles = input.scenarioType === 'VOLATILITY_EXPANSION';
    const loaded = await this.loadOwnedPortfolioWithMarketData({
      userId,
      portfolioId: input.portfolioId,
      candleLimit: 95,
      loadCandles: needCandles,
    });

    let baseAnnualizedVol: number | null = null;
    if (needCandles) {
      const hist = buildPortfolioHistoricalRisk({
        holdings: loaded.holdings,
        exposure: loaded.exposure,
        candlesByInstrument: loaded.candlesByInstrument,
        thresholds: this.thresholds,
        detailed: true,
      });
      baseAnnualizedVol = hist.annualizedVolatilityPct;
    }

    let report = runHypotheticalScenarioStress({
      exposure: loaded.exposure,
      scenarioType: input.scenarioType,
      scenarioName: input.scenarioName,
      shocks: input.shocks,
      volatilityMultiplier: input.volatilityMultiplier,
      baseAnnualizedVolatilityPct: baseAnnualizedVol,
      lookbackPeriod: '3M',
      effectiveLookbackDays: 95,
      dataFeedMode: loaded.feedMode,
      providerId: loaded.providerId,
      freshness: loaded.freshness,
      depth: this.entitlements.hasFeatureAccess(tier, 'detailedRiskAnalysis') ? 'DETAILED' : 'BASIC',
      tier,
    });

    if (input.includeAiExplanation) {
      const validatedMetrics = {
        hypotheticalBanner: report.hypotheticalBanner,
        scenarioName: report.scenarioName,
        baseValuedPortfolioInr: report.summary.baseValuedPortfolioInr,
        stressedValuedPortfolioInr: report.summary.stressedValuedPortfolioInr,
        totalImpactInr: report.summary.totalImpactInr,
        totalImpactPct: report.summary.totalImpactPct,
        valuedHoldingCount: report.summary.valuedHoldingCount,
        unpricedExcludedCount: report.summary.unpricedExcludedCount,
      };
      const numberPool = new Set<number>();
      collectFiniteNumbersFromObject(validatedMetrics, numberPool);
      collectFiniteNumbersFromObject(report.appliedShocks, numberPool);
      if (report.volatilityExpansionPreview) {
        collectFiniteNumbersFromObject(report.volatilityExpansionPreview, numberPool);
      }

      const explanation = await this.aiService.explainValidatedRiskMetrics({
        userId,
        tier,
        reportType: 'SCENARIO_STRESS',
        subjectLabel: `Hypothetical Scenario "${report.scenarioName}" on "${loaded.portfolio.name}"`,
        validatedMetrics,
        evidenceReferences: report.evidenceReferences,
        allowedInstrumentIds: loaded.uniqueInstruments.map((i) => `${i.exchange}:${i.symbol}`),
        verifiedNumberPool: Array.from(numberPool),
        focusPrompt: input.focusPrompt,
      });

      report = {
        ...report,
        aiExplanation: {
          ...explanation,
          disclaimer: MANDATORY_RISK_DISCLAIMER,
        },
      };
    }

    if (input.saveToHistory && this.repository.isConfigured) {
      const saved = await this.repository.createRiskReportHistory({
        userId,
        reportType: 'SCENARIO_STRESS',
        title: `${report.scenarioName} — ${loaded.portfolio.name}`.slice(0, 160),
        subjectKey: `PORTFOLIO:${loaded.portfolio.id}`,
        portfolioId: loaded.portfolio.id,
        summaryMetrics: {
          scenarioType: report.scenarioType,
          totalImpactInr: report.summary.totalImpactInr,
          totalImpactPct: report.summary.totalImpactPct,
          valuedHoldingCount: report.summary.valuedHoldingCount,
        },
        fullReport: report as unknown as Record<string, unknown>,
        calculationMetadata: report.calculationMetadata as unknown as Record<string, unknown>,
      });
      report = { ...report, historyId: saved.id };
    }

    return report;
  }

  async listHistory(userId: string, tier: SubscriptionTier, requestedLimit?: number): Promise<RiskReportHistoryEntity[]> {
    const plan = this.entitlements.getPlan(tier);
    const limit = Math.min(plan.limits.maxRiskHistory, Math.max(1, requestedLimit ?? 25));
    return this.repository.listUserRiskReportHistory(userId, limit);
  }

  async getHistoryItemOwned(userId: string, historyId: string): Promise<RiskReportHistoryEntity> {
    const record = await this.repository.getRiskReportHistoryById(historyId);
    if (!record) {
      throw new HttpApiError(404, 'RISK_HISTORY_NOT_FOUND', 'Risk report history item not found.');
    }
    if (record.userId !== userId) {
      throw new HttpApiError(
        403,
        'FORBIDDEN_RESOURCE_OWNERSHIP',
        'You do not have permission to view this risk report.',
      );
    }
    return record;
  }

  async deleteHistoryItemOwned(userId: string, historyId: string): Promise<void> {
    const record = await this.repository.getRiskReportHistoryById(historyId);
    if (!record) {
      throw new HttpApiError(404, 'RISK_HISTORY_NOT_FOUND', 'Risk report history item not found.');
    }
    if (record.userId !== userId) {
      throw new HttpApiError(
        403,
        'FORBIDDEN_RESOURCE_OWNERSHIP',
        'You do not have permission to delete this risk report.',
      );
    }
    await this.repository.deleteRiskReportHistory(historyId, userId);
  }
}
