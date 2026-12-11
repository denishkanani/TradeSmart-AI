/**
 * @fileoverview Evidence-First 16-Section AI Stock Research Engine (Phase 8).
 * Integrates Phase 5 MarketDataService, Phase 6/7 technicalMetrics, Screener fundamental provider,
 * NewsProvider, server-side subscription quotas, evidence validation, and PostgreSQL history persistence.
 */

import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import type { AiResearchType, SubscriptionTier } from '../../models/entities';
import { HttpApiError } from '../../middleware/errorHandler';
import { normalizeAndValidateNewsArticles } from '../../providers/news/news.provider';
import type { Exchange } from '../../schemas/market.schema';
import type { MarketDataService } from '../market_data/marketData.service';
import type { ScreenerService } from '../screener/screener.service';
import { calculateScreenerTechnicalMetrics } from '../screener/technicalMetrics';
import { EntitlementService } from '../subscription/entitlement.service';
import { buildStockResearchEvidenceBundle } from './ai.context-builder';
import { AiServiceError } from './ai.errors';
import {
  enforceMandatoryDisclaimer,
  sanitizeAndValidateUserFocusPrompt,
} from './ai.guardrails';
import type { AiOrchestrator } from './ai.orchestrator';
import { buildStockResearchPrompt, STOCK_RESEARCH_SCHEMA } from './ai.prompts';
import { buildDeterministicStockRiskContext } from './ai.risk-context.service';
import type {
  NewsProvider,
  StockResearchDepth,
  StockResearchReportV8,
  StockResearchSectionBlock,
} from './ai.types';

function assertNonEmptyString(val: unknown, field: string): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new Error(`Expected non-empty string for "${field}".`);
  }
  return val.trim();
}

function assertStringList(val: unknown, field: string): string[] {
  if (!Array.isArray(val) || !val.every((item) => typeof item === 'string')) {
    throw new Error(`Expected string array for "${field}".`);
  }
  return val.map((item) => item.trim()).filter(Boolean);
}

const SECTION_STATUS_SET = new Set(['AVAILABLE', 'UNAVAILABLE', 'INSUFFICIENT_DATA']);

function parseSectionBlock(raw: unknown, field: string): StockResearchSectionBlock {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Expected object for section "${field}".`);
  }
  const obj = raw as Record<string, unknown>;
  const status = String(obj.status ?? '').toUpperCase();
  if (!SECTION_STATUS_SET.has(status)) {
    throw new Error(`Invalid status "${status}" for section "${field}".`);
  }
  return {
    status: status as StockResearchSectionBlock['status'],
    summary: assertNonEmptyString(obj.summary, `${field}.summary`),
    keyPoints: assertStringList(obj.keyPoints ?? [], `${field}.keyPoints`),
    evidenceIds: assertStringList(obj.evidenceIds ?? [], `${field}.evidenceIds`),
  };
}

interface ParsedStockResearchAi {
  overviewText: string;
  overviewEvidenceIds: string[];
  priceAndTrendAnalysis: StockResearchSectionBlock;
  technicalIndicatorSummary: StockResearchSectionBlock;
  momentumAnalysis: StockResearchSectionBlock;
  volumeAnalysis: StockResearchSectionBlock;
  volatilityContext: StockResearchSectionBlock;
  supportAndResistanceSummary: string;
  supportAndResistanceEvidenceIds: string[];
  fundamentalOverview: StockResearchSectionBlock;
  strengths: string[];
  weaknesses: string[];
  strengthsWeaknessesEvidenceIds: string[];
  keyRisks: string[];
  keyRisksEvidenceIds: string[];
  researchSummaryText: string;
  researchSummaryEvidenceIds: string[];
}

function parseStockResearchAiOutput(raw: unknown): ParsedStockResearchAi {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Stock research AI output must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  return {
    overviewText: assertNonEmptyString(obj.overviewText, 'overviewText'),
    overviewEvidenceIds: assertStringList(obj.overviewEvidenceIds ?? [], 'overviewEvidenceIds'),
    priceAndTrendAnalysis: parseSectionBlock(obj.priceAndTrendAnalysis, 'priceAndTrendAnalysis'),
    technicalIndicatorSummary: parseSectionBlock(
      obj.technicalIndicatorSummary,
      'technicalIndicatorSummary',
    ),
    momentumAnalysis: parseSectionBlock(obj.momentumAnalysis, 'momentumAnalysis'),
    volumeAnalysis: parseSectionBlock(obj.volumeAnalysis, 'volumeAnalysis'),
    volatilityContext: parseSectionBlock(obj.volatilityContext, 'volatilityContext'),
    supportAndResistanceSummary: assertNonEmptyString(
      obj.supportAndResistanceSummary,
      'supportAndResistanceSummary',
    ),
    supportAndResistanceEvidenceIds: assertStringList(
      obj.supportAndResistanceEvidenceIds ?? [],
      'supportAndResistanceEvidenceIds',
    ),
    fundamentalOverview: parseSectionBlock(obj.fundamentalOverview, 'fundamentalOverview'),
    strengths: assertStringList(obj.strengths ?? [], 'strengths'),
    weaknesses: assertStringList(obj.weaknesses ?? [], 'weaknesses'),
    strengthsWeaknessesEvidenceIds: assertStringList(
      obj.strengthsWeaknessesEvidenceIds ?? [],
      'strengthsWeaknessesEvidenceIds',
    ),
    keyRisks: assertStringList(obj.keyRisks ?? [], 'keyRisks'),
    keyRisksEvidenceIds: assertStringList(obj.keyRisksEvidenceIds ?? [], 'keyRisksEvidenceIds'),
    researchSummaryText: assertNonEmptyString(obj.researchSummaryText, 'researchSummaryText'),
    researchSummaryEvidenceIds: assertStringList(
      obj.researchSummaryEvidenceIds ?? [],
      'researchSummaryEvidenceIds',
    ),
  };
}

export function getStartOfUtcDayIso(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)).toISOString();
}

export class AiStockResearchService {
  private readonly entitlements: EntitlementService;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly marketService: MarketDataService,
    private readonly screenerService: ScreenerService,
    private readonly orchestrator: AiOrchestrator,
    private readonly newsProvider: NewsProvider,
    private readonly repository: PersistenceRepository,
  ) {
    this.entitlements = new EntitlementService(env);
  }

  async generateStockResearch(input: {
    userId: string;
    tier: SubscriptionTier;
    exchange: Exchange;
    symbol: string;
    depth: StockResearchDepth;
    focusPrompt?: string;
    bypassCache?: boolean;
  }): Promise<StockResearchReportV8> {
    const cleanSymbol = input.symbol.trim().toUpperCase();
    const safeFocusPrompt = sanitizeAndValidateUserFocusPrompt(input.focusPrompt);

    // 1. Server-side tier enforcement for DETAILED research depth
    if (input.depth === 'DETAILED' && !this.entitlements.hasFeatureAccess(input.tier, 'detailedStockAnalysis')) {
      throw new AiServiceError(
        'AI_TIER_REQUIRED',
        'Detailed AI stock research reports require the Paid Intelligence tier. Basic stock research is available on the Free tier.',
        { requiredFeature: 'detailedStockAnalysis', currentTier: input.tier },
      );
    }

    // 2. Server-side daily AI request quota enforcement
    if (this.repository.isConfigured) {
      const usedToday = await this.repository.countUserDailyAiRequests(
        input.userId,
        getStartOfUtcDayIso(),
      );
      const quota = this.entitlements.checkQuota(input.tier, 'dailyAiRequests', usedToday);
      if (!quota.allowed) {
        throw new AiServiceError(
          'AI_DAILY_QUOTA_EXCEEDED',
          `Daily AI research quota reached (${usedToday}/${quota.limit} requests on ${input.tier} tier).`,
          { usedToday, limit: quota.limit, remaining: 0, tier: input.tier },
        );
      }
    }

    // 3. Verify AI provider is configured before doing expensive provider fan-out
    if (!this.orchestrator.getProvider().isConfigured) {
      throw new AiServiceError(
        'AI_NOT_CONFIGURED',
        'AI stock research provider is not configured on the server. Deterministic quotes, charts, and technical indicators remain available.',
      );
    }

    // 4. Gather verified Phase 5–7 market data, technicals, fundamentals, indices, and news
    const [quoteRes, historyRes, instrumentRes, indicesRes, newsRes] = await Promise.allSettled([
      this.marketService.getQuote(input.exchange, cleanSymbol),
      this.marketService.getHistoricalCandles(input.exchange, cleanSymbol, '1D', 252),
      this.marketService.getInstrument(input.exchange, cleanSymbol),
      this.marketService.getIndices(),
      this.newsProvider.isConfigured
        ? this.newsProvider.fetchArticles({ exchange: input.exchange, symbol: cleanSymbol, limit: 5 })
        : Promise.resolve([]),
    ]);

    // Propagate explicit 404 SYMBOL_NOT_FOUND cleanly
    if (
      quoteRes.status === 'rejected' &&
      quoteRes.reason instanceof HttpApiError &&
      quoteRes.reason.code === 'SYMBOL_NOT_FOUND'
    ) {
      throw quoteRes.reason;
    }

    const quote = quoteRes.status === 'fulfilled' ? quoteRes.value : null;
    const history = historyRes.status === 'fulfilled' ? historyRes.value : null;
    const instrument = instrumentRes.status === 'fulfilled' ? instrumentRes.value : null;
    const indices = indicesRes.status === 'fulfilled' ? indicesRes.value : [];
    const newsArticles =
      newsRes.status === 'fulfilled' ? normalizeAndValidateNewsArticles(newsRes.value) : [];

    if (!quote && (!history || history.candles.length === 0)) {
      throw new AiServiceError(
        'INSUFFICIENT_MARKET_DATA',
        `No verified quote or historical candle data is available for ${input.exchange}:${cleanSymbol}. Configure a verified market data provider or verify the symbol.`,
        { exchange: input.exchange, symbol: cleanSymbol },
      );
    }

    const technical =
      history && history.candles.length > 0
        ? calculateScreenerTechnicalMetrics(
            history.candles,
            quote?.lastPrice ?? null,
            quote?.volume ?? null,
          )
        : null;

    const fundamentalStatus = this.screenerService.getFundamentalProviderStatus();
    const fundamental = fundamentalStatus.configured
      ? await this.screenerService.getVerifiedFundamentalsForInstrument(input.exchange, cleanSymbol)
      : null;

    const companyName = instrument?.companyName ?? quote?.companyName ?? cleanSymbol;
    const sector = instrument?.sector ?? null;

    const { bundle, maxDrawdownPct, supportLevels, resistanceLevels } =
      buildStockResearchEvidenceBundle({
        exchange: input.exchange,
        symbol: cleanSymbol,
        companyName,
        sector,
        quote,
        history,
        technical,
        fundamental,
        fundamentalProviderConnected: fundamentalStatus.configured,
        marketIndices: indices,
        newsArticles,
        newsProviderConnected: this.newsProvider.isConfigured,
      });

    const deterministicRisk = buildDeterministicStockRiskContext({
      hasQuote: Boolean(quote),
      quoteFreshness: quote?.freshness ?? history?.freshness ?? 'UNAVAILABLE',
      feedMode: quote?.provenance.feedMode ?? history?.provenance.feedMode ?? 'UNCONFIGURED',
      candleCount: history?.candles.length ?? 0,
      technical,
      maxDrawdownPct,
      fundamentalProviderConnected: fundamentalStatus.configured,
      newsProviderConnected: this.newsProvider.isConfigured,
    });

    const researchType: AiResearchType =
      input.depth === 'DETAILED' ? 'STOCK_RESEARCH_DETAILED' : 'STOCK_RESEARCH_BASIC';

    const prompt = buildStockResearchPrompt({
      exchange: input.exchange,
      symbol: cleanSymbol,
      companyName,
      depth: input.depth,
      bundle,
      focusPrompt: safeFocusPrompt,
    });

    const cacheKey = safeFocusPrompt
      ? undefined
      : `stock-research:${input.exchange}:${cleanSymbol}:${input.depth}`;

    const aiResult = await this.orchestrator.executeStructured({
      cacheKey,
      bypassCache: input.bypassCache,
      request: {
        task: researchType,
        systemInstruction: prompt.systemInstruction,
        userPrompt: prompt.userPrompt,
        responseSchema: STOCK_RESEARCH_SCHEMA,
      },
      bundle,
      schemaValidator: parseStockResearchAiOutput,
      userId: input.userId,
      subscriptionTier: input.tier,
      researchType,
      requireAtLeastOneEvidenceId: true,
    });

    const parsed = aiResult.data;
    const instrumentId = `${input.exchange}:${cleanSymbol}`;
    const generatedAt = new Date().toISOString();

    const fundamentalSection: StockResearchReportV8['fundamentalOverview'] =
      fundamentalStatus.configured && fundamental
        ? {
            ...parsed.fundamentalOverview,
            providerConnected: true,
            metrics: {
              marketCapInr: fundamental.marketCapInr,
              peRatio: fundamental.peRatio,
              pbRatio: fundamental.pbRatio,
              epsInr: fundamental.epsInr,
              roePct: fundamental.roePct,
              debtToEquity: fundamental.debtToEquity,
              dividendYieldPct: fundamental.dividendYieldPct,
              revenueGrowthPct: fundamental.revenueGrowthPct,
              profitGrowthPct: fundamental.profitGrowthPct,
            },
          }
        : {
            status: 'UNAVAILABLE',
            summary: 'Fundamental data unavailable — no verified fundamental data provider is connected.',
            keyPoints: [
              'P/E, P/B, EPS, ROE, debt-to-equity, dividend yield, revenue growth, and profit growth are omitted rather than estimated.',
            ],
            evidenceIds: [],
            providerConnected: false,
            metrics: {
              marketCapInr: null,
              peRatio: null,
              pbRatio: null,
              epsInr: null,
              roePct: null,
              debtToEquity: null,
              dividendYieldPct: null,
              revenueGrowthPct: null,
              profitGrowthPct: null,
            },
          };

    const combinedLevels = [
      ...supportLevels.map((s) => ({
        type: 'SUPPORT' as const,
        levelInr: s.levelInr,
        basis: s.basis,
        evidenceIds: [s.evidenceId],
      })),
      ...resistanceLevels.map((r) => ({
        type: 'RESISTANCE' as const,
        levelInr: r.levelInr,
        basis: r.basis,
        evidenceIds: [r.evidenceId],
      })),
    ];

    const report: StockResearchReportV8 = {
      historyId: null,
      researchType,
      depth: input.depth,
      companyOverview: {
        instrumentId,
        exchange: input.exchange,
        symbol: cleanSymbol,
        companyName,
        sector,
        overviewText: parsed.overviewText,
        evidenceIds: parsed.overviewEvidenceIds,
      },
      currentDataSnapshot: {
        lastPriceInr: quote?.lastPrice ?? history?.candles.at(-1)?.close ?? null,
        previousCloseInr: quote?.previousClose ?? null,
        changeInr: quote?.change ?? null,
        changePercent: quote?.changePercent ?? null,
        openInr: quote?.open ?? history?.candles.at(-1)?.open ?? null,
        highInr: quote?.high ?? history?.candles.at(-1)?.high ?? null,
        lowInr: quote?.low ?? history?.candles.at(-1)?.low ?? null,
        volume: quote?.volume ?? history?.candles.at(-1)?.volume ?? null,
        high52WeekInr: technical?.high52Week ?? null,
        low52WeekInr: technical?.low52Week ?? null,
        feedMode: quote?.provenance.feedMode ?? history?.provenance.feedMode ?? 'UNCONFIGURED',
        freshness: quote?.freshness ?? history?.freshness ?? 'UNAVAILABLE',
        sourceName: quote?.provenance.sourceName ?? history?.provenance.sourceName ?? null,
        observationTimestamp:
          quote?.provenance.exchangeTimestamp ??
          quote?.provenance.marketTimestamp ??
          history?.provenance.exchangeTimestamp ??
          history?.provenance.marketTimestamp ??
          null,
        evidenceIds: bundle.items
          .filter((i) => i.dataType === 'EQUITY_QUOTE' || i.dataType === 'HISTORICAL_OHLCV')
          .map((i) => i.evidenceId),
      },
      priceAndTrendAnalysis: parsed.priceAndTrendAnalysis,
      technicalIndicatorSummary: {
        ...parsed.technicalIndicatorSummary,
        metrics: {
          rsi14: technical?.rsi14 ?? null,
          sma20: technical?.sma20 ?? null,
          sma50: technical?.sma50 ?? null,
          sma200: technical?.sma200 ?? null,
          ema20: technical?.ema20 ?? null,
          ema50: technical?.ema50 ?? null,
          macdStatus: technical?.macdStatus ?? 'UNAVAILABLE',
          smaCrossover: technical?.smaCrossover ?? 'UNAVAILABLE',
          emaCrossover: technical?.emaCrossover ?? 'UNAVAILABLE',
          bollingerPosition: technical?.bollingerPosition ?? 'UNAVAILABLE',
          candleCount: technical?.candleCount ?? 0,
        },
      },
      momentumAnalysis: parsed.momentumAnalysis,
      volumeAnalysis: parsed.volumeAnalysis,
      volatilityContext: {
        ...parsed.volatilityContext,
        annualizedVolatilityPct: technical?.annualizedVolatilityPct ?? null,
        maxDrawdownPct,
      },
      supportAndResistance: {
        status: combinedLevels.length > 0 ? 'AVAILABLE' : 'INSUFFICIENT_DATA',
        summary: parsed.supportAndResistanceSummary,
        levels: combinedLevels,
        evidenceIds: parsed.supportAndResistanceEvidenceIds,
      },
      fundamentalOverview: fundamentalSection,
      strengthsAndWeaknesses: {
        status:
          parsed.strengths.length > 0 || parsed.weaknesses.length > 0
            ? 'AVAILABLE'
            : 'INSUFFICIENT_DATA',
        strengths: parsed.strengths,
        weaknesses: parsed.weaknesses,
        evidenceIds: parsed.strengthsWeaknessesEvidenceIds,
      },
      keyRisks: {
        items: Array.from(new Set([...parsed.keyRisks, ...deterministicRisk.deterministicRisks])),
        evidenceIds: parsed.keyRisksEvidenceIds,
      },
      missingOrUnavailableInformation: Array.from(
        new Set([...bundle.unavailableSections, ...deterministicRisk.missingOrUnavailable]),
      ),
      researchSummary: {
        summaryText: parsed.researchSummaryText,
        evidenceIds: parsed.researchSummaryEvidenceIds,
      },
      evidenceSources: bundle.items,
      generatedAt,
      providerMeta: {
        providerId: aiResult.providerId,
        modelId: aiResult.modelId,
        latencyMs: aiResult.latencyMs,
        tokenUsage: aiResult.usage,
        tier: input.tier,
        cached: aiResult.cached,
      },
      disclaimer: enforceMandatoryDisclaimer(),
    };

    // 5. Persist report to user's research history when DB repository is configured
    if (this.repository.isConfigured) {
      try {
        const saved = await this.repository.createAiResearchHistory({
          userId: input.userId,
          instrumentId,
          exchange: input.exchange,
          symbol: cleanSymbol,
          researchType,
          structuredResult: report as unknown as Record<string, unknown>,
          providerId: aiResult.providerId,
          modelId: aiResult.modelId,
          evidenceMetadata: {
            bundleId: bundle.bundleId,
            dataFingerprint: bundle.dataFingerprint,
            evidenceCount: bundle.items.length,
          },
        });
        report.historyId = saved.id;
      } catch {
        // Never fail report delivery on non-critical history persistence issues
      }
    }

    return report;
  }
}
