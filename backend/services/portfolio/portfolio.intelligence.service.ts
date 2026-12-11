/**
 * @fileoverview Unified Phase 10 Portfolio Intelligence Service.
 * Orchestrates verified Phase 5 market quotes & historical candles, Phase 9 exposure analysis,
 * Phase 10 transaction ledger accounting, deterministic performance metrics (TWR, XIRR),
 * benchmark comparisons (NIFTY 50, SENSEX, BANK NIFTY), informational alert evaluation,
 * performance snapshot persistence, and evidence-grounded AI portfolio explanations.
 */

import type { PersistenceRepository } from '../../db/repository.types';
import type {
  PortfolioTrackerEntity,
  SubscriptionTier,
  TrackedHoldingEntity,
} from '../../models/entities';
import type {
  InstrumentDirectoryRecord,
  MarketDataProvenance,
  NormalizedMarketQuote,
  NormalizedOhlcvBar,
} from '../../providers/market_data/types';
import type { AiIntelligenceService } from '../ai/ai.service';
import type { EvidenceReferenceItem } from '../ai/ai.types';
import type { MarketDataService } from '../market_data/marketData.service';
import { toIstDateString } from '../risk/risk.normalization';
import { evaluatePortfolioAlertRules } from './portfolio.alerts';
import {
  buildPortfolioBenchmarkComparison,
  resolveBenchmarkDefinition,
} from './portfolio.benchmark';
import {
  MANDATORY_PORTFOLIO_DISCLAIMER,
  type PortfolioAiExplanationResult,
  type PortfolioAlertEvaluationSummary,
  type PortfolioAnalyticsPeriod,
  type PortfolioBenchmarkCode,
  type PortfolioBenchmarkComparison,
  type PortfolioPerformanceReport,
} from './portfolio.intelligence.types';
import {
  buildPortfolioPerformanceReport,
  resolvePortfolioPeriodDays,
} from './portfolio.performance';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class PortfolioIntelligenceService {
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries = 200;

  constructor(
    private readonly repository: PersistenceRepository,
    private readonly marketData: MarketDataService,
    private readonly aiService?: AiIntelligenceService,
    cacheTtlSeconds = 60,
  ) {
    this.cacheTtlMs = Math.max(5, cacheTtlSeconds) * 1000;
  }

  invalidatePortfolioCache(portfolioId: string): void {
    const prefix = `${portfolioId}:`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  private getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private setCached<T>(key: string, value: T): void {
    if (this.cache.size >= this.maxCacheEntries) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(key, { value, expiresAt: Date.now() + this.cacheTtlMs });
  }

  private async loadQuotesAndInstruments(holdings: TrackedHoldingEntity[]): Promise<{
    quotesByKey: Record<string, NormalizedMarketQuote | null>;
    instrumentsByKey: Record<string, InstrumentDirectoryRecord | null>;
  }> {
    const uniqueInstruments = new Map<string, { exchange: 'NSE' | 'BSE'; symbol: string }>();
    for (const h of holdings) {
      const key = `${h.exchange}:${h.symbol.toUpperCase()}`;
      if (!uniqueInstruments.has(key)) {
        uniqueInstruments.set(key, { exchange: h.exchange, symbol: h.symbol.toUpperCase() });
      }
    }

    const quotesByKey: Record<string, NormalizedMarketQuote | null> = {};
    const instrumentsByKey: Record<string, InstrumentDirectoryRecord | null> = {};

    const list = [...uniqueInstruments.values()];
    if (list.length === 0) {
      return { quotesByKey, instrumentsByKey };
    }

    try {
      const feed = await this.marketData.getVerifiedQuotesMap(list);
      for (const [key, q] of Object.entries(feed.quotesByKey)) {
        quotesByKey[key] = q;
      }
    } catch {
      // Unconfigured or temporarily unavailable market data provider -> honest null quotes
    }

    await Promise.all(
      list.map(async (item) => {
        const key = `${item.exchange}:${item.symbol}`;
        try {
          const detail = await this.marketData.getInstrument(item.exchange, item.symbol);
          instrumentsByKey[key] = detail;
        } catch {
          instrumentsByKey[key] = null;
        }
      }),
    );

    return { quotesByKey, instrumentsByKey };
  }

  private async loadHistoricalBars(
    holdings: TrackedHoldingEntity[],
    period: PortfolioAnalyticsPeriod,
  ): Promise<Record<string, NormalizedOhlcvBar[] | undefined>> {
    const unique = new Map<string, { exchange: 'NSE' | 'BSE'; symbol: string }>();
    for (const h of holdings) {
      const key = `${h.exchange}:${h.symbol.toUpperCase()}`;
      if (!unique.has(key)) {
        unique.set(key, { exchange: h.exchange, symbol: h.symbol.toUpperCase() });
      }
    }

    const days = resolvePortfolioPeriodDays(period);
    const limit = days !== null ? Math.min(400, Math.max(45, days + 20)) : 400;

    const barsByKey: Record<string, NormalizedOhlcvBar[] | undefined> = {};
    await Promise.all(
      [...unique.entries()].map(async ([key, inst]) => {
        try {
          const res = await this.marketData.getHistoricalCandles(
            inst.exchange,
            inst.symbol,
            '1D',
            limit,
          );
          if (res.candles && res.candles.length > 0) {
            barsByKey[key] = res.candles;
          }
        } catch {
          // Honest unavailable historical candles -> remain undefined
        }
      }),
    );
    return barsByKey;
  }

  async getPortfolioPerformance(input: {
    portfolio: PortfolioTrackerEntity;
    period: PortfolioAnalyticsPeriod;
    persistSnapshot?: boolean;
    bypassCache?: boolean;
  }): Promise<PortfolioPerformanceReport> {
    const cacheKey = `${input.portfolio.id}:perf:${input.period}`;
    if (!input.bypassCache) {
      const cached = this.getCached<PortfolioPerformanceReport>(cacheKey);
      if (cached) return cached;
    }

    const [holdings, transactions, snapshots] = await Promise.all([
      this.repository.listPortfolioHoldings(input.portfolio.id),
      this.repository.listPortfolioTransactions(input.portfolio.id, { limit: 500 }),
      this.repository.listPortfolioPerformanceSnapshots(input.portfolio.id, 90),
    ]);

    const [{ quotesByKey, instrumentsByKey }, historicalBarsByKey] = await Promise.all([
      this.loadQuotesAndInstruments(holdings),
      this.loadHistoricalBars(holdings, input.period),
    ]);

    const report = buildPortfolioPerformanceReport({
      portfolio: input.portfolio,
      holdings,
      transactions,
      quotesByKey,
      instrumentsByKey,
      historicalBarsByKey,
      snapshots,
      period: input.period,
    });

    // Optionally persist a daily snapshot for historical snapshot tracking
    if (input.persistSnapshot !== false && holdings.length > 0 && this.repository.isConfigured) {
      const snapshotDate = toIstDateString(report.valuedAt) ?? report.valuedAt.slice(0, 10);
      try {
        await this.repository.upsertPortfolioPerformanceSnapshot({
          portfolioId: input.portfolio.id,
          userId: input.portfolio.userId,
          snapshotDate,
          investedCapitalInr: report.summary.investedCapitalInr.toFixed(2),
          estimatedMarketValueInr:
            report.summary.estimatedMarketValueInr !== null
              ? report.summary.estimatedMarketValueInr.toFixed(2)
              : null,
          unrealizedPnlInr:
            report.summary.unrealizedPnlInr !== null
              ? report.summary.unrealizedPnlInr.toFixed(2)
              : null,
          realizedPnlInr: report.summary.realizedPnlInr.toFixed(2),
          dividendIncomeInr: report.summary.dividendIncomeInr.toFixed(2),
          valuationComplete: report.summary.valuationComplete,
          dataFreshness: report.freshness.overallStatus,
          metadata: {
            holdingCount: report.summary.holdingCount,
            pricedHoldingCount: report.summary.pricedHoldingCount,
            simpleReturnPct: report.summary.simpleReturnPct,
          },
        });
      } catch {
        // Never break read analytics if snapshot persistence fails
      }
    }

    this.setCached(cacheKey, report);
    return report;
  }

  async getPortfolioBenchmarkComparison(input: {
    portfolio: PortfolioTrackerEntity;
    benchmarkCode: PortfolioBenchmarkCode;
    period: PortfolioAnalyticsPeriod;
  }): Promise<PortfolioBenchmarkComparison> {
    const cacheKey = `${input.portfolio.id}:bench:${input.benchmarkCode}:${input.period}`;
    const cached = this.getCached<PortfolioBenchmarkComparison>(cacheKey);
    if (cached) return cached;

    const perf = await this.getPortfolioPerformance({
      portfolio: input.portfolio,
      period: input.period,
      persistSnapshot: false,
    });

    const def = resolveBenchmarkDefinition(input.benchmarkCode);
    const days = resolvePortfolioPeriodDays(input.period);
    const limit = days !== null ? Math.min(400, Math.max(45, days + 20)) : 400;

    let benchmarkBars: NormalizedOhlcvBar[] | null = null;
    let benchmarkProvenance: MarketDataProvenance | null = null;
    let resolvedSymbol = def.primarySymbol;
    let unavailableReason: string | null = null;

    for (const candidate of def.candidateSymbols) {
      try {
        const res = await this.marketData.getHistoricalCandles(
          def.exchange,
          candidate,
          '1D',
          limit,
        );
        if (res.candles && res.candles.length >= 2) {
          benchmarkBars = res.candles;
          benchmarkProvenance = res.provenance;
          resolvedSymbol = candidate;
          break;
        }
      } catch (err) {
        unavailableReason =
          err instanceof Error
            ? err.message
            : `Historical candles unavailable for ${def.label}.`;
      }
    }

    const comparison = buildPortfolioBenchmarkComparison({
      portfolioId: input.portfolio.id,
      portfolioName: input.portfolio.name,
      period: input.period,
      benchmarkCode: input.benchmarkCode,
      portfolioDailySeries: perf.dailySeries,
      benchmarkBars,
      benchmarkProvenance,
      resolvedBenchmarkSymbol: resolvedSymbol,
      unavailableReason,
    });

    this.setCached(cacheKey, comparison);
    return comparison;
  }

  async evaluateAlerts(input: {
    portfolio: PortfolioTrackerEntity;
    userId: string;
  }): Promise<PortfolioAlertEvaluationSummary> {
    const report = await this.getPortfolioPerformance({
      portfolio: input.portfolio,
      period: '1M',
      persistSnapshot: false,
      bypassCache: true,
    });

    return evaluatePortfolioAlertRules({
      repository: this.repository,
      userId: input.userId,
      report,
    });
  }

  async generateAiPortfolioExplanation(input: {
    portfolio: PortfolioTrackerEntity;
    userId: string;
    tier: SubscriptionTier;
    period: PortfolioAnalyticsPeriod;
    benchmarkCode?: PortfolioBenchmarkCode;
    focusPrompt?: string;
  }): Promise<PortfolioAiExplanationResult> {
    const report = await this.getPortfolioPerformance({
      portfolio: input.portfolio,
      period: input.period,
      persistSnapshot: false,
    });

    const evidenceSummary = {
      holdingCount: report.summary.holdingCount,
      pricedHoldingCount: report.summary.pricedHoldingCount,
      valuationComplete: report.summary.valuationComplete,
      dataCoveragePct: report.summary.dataCoveragePct,
      hasTransactions: report.summary.transactionCount > 0,
    };

    if (report.summary.holdingCount === 0) {
      return {
        status: 'INSUFFICIENT_DATA',
        providerId: 'none',
        modelId: 'none',
        portfolioId: input.portfolio.id,
        generatedAt: new Date().toISOString(),
        disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
        summary: null,
        performanceDrivers: [],
        concentrationAndExposureNotes: [],
        dataLimitationsAndCaveats: ['No manually tracked holdings are recorded in this portfolio.'],
        educationalTakeaways: [],
        citedMetrics: [],
        reason: 'Add at least one tracked holding before requesting an AI portfolio explanation.',
        evidenceSummary,
      };
    }

    if (!this.aiService) {
      return {
        status: 'UNCONFIGURED',
        providerId: 'unconfigured',
        modelId: 'unconfigured',
        portfolioId: input.portfolio.id,
        generatedAt: new Date().toISOString(),
        disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
        summary: null,
        performanceDrivers: [],
        concentrationAndExposureNotes: [],
        dataLimitationsAndCaveats: report.assumptionsAndLimitations,
        educationalTakeaways: [],
        citedMetrics: [],
        reason:
          'AI explanation service is not configured on this server. Deterministic portfolio metrics remain fully available.',
        evidenceSummary,
      };
    }

    let benchmarkSummary: Record<string, unknown> | null = null;
    if (input.benchmarkCode) {
      const bench = await this.getPortfolioBenchmarkComparison({
        portfolio: input.portfolio,
        benchmarkCode: input.benchmarkCode,
        period: input.period,
      });
      benchmarkSummary = {
        benchmarkLabel: bench.benchmarkLabel,
        status: bench.status,
        portfolioReturnPct: bench.portfolioReturnPct,
        benchmarkReturnPct: bench.benchmarkReturnPct,
        relativeDifferencePctPoints: bench.relativeDifferencePctPoints,
        alignedTradingDays: bench.alignedTradingDays,
      };
    }

    const validatedMetrics: Record<string, unknown> = {
      portfolioName: report.portfolio.name,
      period: report.period,
      holdingCount: report.summary.holdingCount,
      pricedHoldingCount: report.summary.pricedHoldingCount,
      unpricedHoldingCount: report.summary.unpricedHoldingCount,
      investedCapitalInr: report.summary.investedCapitalInr,
      estimatedMarketValueInr: report.summary.estimatedMarketValueInr,
      unrealizedPnlInr: report.summary.unrealizedPnlInr,
      unrealizedPnlPct: report.summary.unrealizedPnlPct,
      realizedPnlInr: report.summary.realizedPnlInr,
      dividendIncomeInr: report.summary.dividendIncomeInr,
      totalChargesInr: report.summary.totalChargesInr,
      totalGainLossInr: report.summary.totalGainLossInr,
      simpleReturnPct: report.summary.simpleReturnPct,
      twrPct: report.returnMetrics.timeWeightedReturn.valuePct,
      xirrPct: report.returnMetrics.moneyWeightedReturnXirr.valuePct,
      dataCoveragePct: report.summary.dataCoveragePct,
      concentration: {
        largestHoldingSymbol: report.allocation.concentration.largestHoldingSymbol,
        largestHoldingPct: report.allocation.concentration.largestHoldingPct,
        top5HoldingsPct: report.allocation.concentration.top5HoldingsPct,
        hhiScore: report.allocation.concentration.hhiScore,
        concentrationTier: report.allocation.concentration.concentrationTier,
      },
      topPerformers: report.topPerformers.map((h) => ({
        symbol: h.symbol,
        unrealizedPnlPct: h.unrealizedPnlPct,
        allocationPct: h.allocationPct,
      })),
      worstPerformers: report.worstPerformers.map((h) => ({
        symbol: h.symbol,
        unrealizedPnlPct: h.unrealizedPnlPct,
        allocationPct: h.allocationPct,
      })),
      sectorAllocations: report.allocation.sectorAllocations.slice(0, 6).map((s) => ({
        sector: s.label,
        allocationPct: s.allocationPct,
      })),
      ...(benchmarkSummary ? { benchmarkComparison: benchmarkSummary } : {}),
      dataLimitations: report.assumptionsAndLimitations,
    };

    // Collect every deterministic number into verifiedNumberPool so the AI validator allows citing them accurately
    const verifiedNumberPool: number[] = [];
    const collectNumbers = (obj: unknown): void => {
      if (typeof obj === 'number' && Number.isFinite(obj)) {
        verifiedNumberPool.push(obj);
      } else if (Array.isArray(obj)) {
        for (const item of obj) collectNumbers(item);
      } else if (obj && typeof obj === 'object') {
        for (const val of Object.values(obj as Record<string, unknown>)) {
          collectNumbers(val);
        }
      }
    };
    collectNumbers(validatedMetrics);

    const evidenceItems: EvidenceReferenceItem[] = [
      {
        evidenceId: `EV-PORT-${input.portfolio.id.slice(0, 8)}`,
        sourceProvider: 'TradeSmart AI Deterministic Portfolio Engine',
        instrumentId: `PORTFOLIO:${input.portfolio.id}`,
        exchange: 'ALL',
        dataType: 'DETERMINISTIC_PORTFOLIO_METRICS',
        observationTimestamp: report.valuedAt,
        feedMode: 'CALCULATED',
        isLive: false,
        isDelayed:
          report.freshness.overallStatus === 'DELAYED' || report.freshness.staleSymbols.length > 0,
        candleDateRange:
          report.dailySeries.length > 0
            ? {
                from: report.dailySeries[0].date,
                to: report.dailySeries[report.dailySeries.length - 1].date,
                count: report.dailySeries.length,
              }
            : null,
        freshness: 'CALCULATED',
        summary: `Deterministic portfolio valuation for ${report.portfolio.name}: ${report.summary.holdingCount} holdings, invested ₹${report.summary.investedCapitalInr}, coverage ${report.summary.dataCoveragePct}%.`,
        verifiedNumbers: verifiedNumberPool.slice(0, 40),
      },
    ];

    const allowedInstrumentIds = report.holdings.map((h) => h.instrumentId);

    const aiRes = await this.aiService.explainValidatedPortfolioIntelligence({
      userId: input.userId,
      tier: input.tier,
      portfolioId: input.portfolio.id,
      portfolioName: input.portfolio.name,
      validatedMetrics,
      evidenceReferences: evidenceItems,
      allowedInstrumentIds,
      verifiedNumberPool,
      focusPrompt: input.focusPrompt,
    });

    const citedMetrics: Array<{ label: string; value: string }> = [
      { label: 'Invested Capital', value: `₹${report.summary.investedCapitalInr.toLocaleString('en-IN')}` },
      {
        label: 'Estimated Market Value',
        value:
          report.summary.estimatedMarketValueInr !== null
            ? `₹${report.summary.estimatedMarketValueInr.toLocaleString('en-IN')}`
            : 'Unavailable (partial quotes)',
      },
      {
        label: 'Unrealized P&L',
        value:
          report.summary.unrealizedPnlInr !== null
            ? `₹${report.summary.unrealizedPnlInr.toLocaleString('en-IN')} (${report.summary.unrealizedPnlPct ?? 0}%)`
            : 'Unavailable',
      },
      {
        label: 'Realized P&L',
        value: `₹${report.summary.realizedPnlInr.toLocaleString('en-IN')}`,
      },
      {
        label: 'Dividend Income',
        value: `₹${report.summary.dividendIncomeInr.toLocaleString('en-IN')}`,
      },
      {
        label: 'HHI Concentration',
        value:
          report.allocation.concentration.hhiScore !== null
            ? `${report.allocation.concentration.hhiScore} (${report.allocation.concentration.concentrationLabel})`
            : 'Unavailable',
      },
    ];

    if (aiRes.status === 'GENERATED') {
      return {
        status: 'AVAILABLE',
        providerId: aiRes.providerId,
        modelId: aiRes.modelId,
        portfolioId: input.portfolio.id,
        generatedAt: aiRes.generatedAt ?? new Date().toISOString(),
        disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
        summary: aiRes.summary,
        performanceDrivers: aiRes.performanceDrivers,
        concentrationAndExposureNotes: aiRes.concentrationAndExposureNotes,
        dataLimitationsAndCaveats: aiRes.dataLimitationsAndCaveats,
        educationalTakeaways: aiRes.educationalTakeaways,
        citedMetrics,
        reason: null,
        evidenceSummary,
      };
    }

    return {
      status: aiRes.status === 'UNCONFIGURED' ? 'UNCONFIGURED' : 'PROVIDER_UNAVAILABLE',
      providerId: aiRes.providerId,
      modelId: aiRes.modelId,
      portfolioId: input.portfolio.id,
      generatedAt: new Date().toISOString(),
      disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
      summary: null,
      performanceDrivers: [],
      concentrationAndExposureNotes: [],
      dataLimitationsAndCaveats: report.assumptionsAndLimitations,
      educationalTakeaways: [],
      citedMetrics,
      reason: aiRes.message,
      evidenceSummary,
    };
  }
}
