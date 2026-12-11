/**
 * @fileoverview AI Market Summary, Market Trend Analysis, Market Intelligence Feed,
 * and News Intelligence orchestration service.
 */

import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import type { ScreenerExchangeScope, SubscriptionTier } from '../../models/entities';
import { normalizeAndValidateNewsArticles } from '../../providers/news/news.provider';
import type { Exchange } from '../../schemas/market.schema';
import type { MarketDataService } from '../market_data/marketData.service';
import type { ScreenerService } from '../screener/screener.service';
import type { ScreenerStockResult } from '../screener/screener.types';
import {
  buildMarketEvidenceBundle,
  formatIstTimestamp,
  mapSessionStateToPhase,
} from './ai.context-builder';
import { AiServiceError } from './ai.errors';
import { buildDeterministicMarketFeed } from './ai.explanation.service';
import { enforceMandatoryDisclaimer, sanitizeUntrustedExternalText } from './ai.guardrails';
import type { AiOrchestrator } from './ai.orchestrator';
import {
  buildDailyMarketSummaryPrompt,
  buildMarketTrendPrompt,
  buildNewsDigestPrompt,
  DAILY_MARKET_SUMMARY_SCHEMA,
  MARKET_TREND_ANALYSIS_SCHEMA,
  NEWS_DIGEST_SCHEMA,
} from './ai.prompts';
import type {
  DailyMarketSummaryReport,
  EvidenceBundle,
  EvidenceReferenceItem,
  IndexSummaryEntry,
  MarketIntelligenceFeedResponse,
  MarketTrendAnalysisReport,
  MarketTrendHorizonBlock,
  NewsIntelligenceResponse,
  NewsProvider,
} from './ai.types';

function assertString(val: unknown, field: string): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new Error(`Expected non-empty string for "${field}".`);
  }
  return val.trim();
}

function assertStringArray(val: unknown, field: string): string[] {
  if (!Array.isArray(val) || !val.every((v) => typeof v === 'string')) {
    throw new Error(`Expected string array for "${field}".`);
  }
  return val.map((s) => s.trim()).filter(Boolean);
}

interface ParsedMarketSummaryAi {
  headline: string;
  executiveOverview: string;
  marketBreadthContext: string;
  sectorPerformanceContext: string;
  volumeContext: string;
  volatilityContext: string;
  keyTechnicalMovements: Array<{ title: string; detail: string; evidenceIds: string[] }>;
  dataLimitations: string[];
}

function parseMarketSummaryAiOutput(raw: unknown): ParsedMarketSummaryAi {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Daily market summary AI response must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  const movementsRaw = Array.isArray(obj.keyTechnicalMovements) ? obj.keyTechnicalMovements : [];
  const keyTechnicalMovements = movementsRaw.map((m, idx) => {
    if (!m || typeof m !== 'object') {
      throw new Error(`keyTechnicalMovements[${idx}] must be an object.`);
    }
    const item = m as Record<string, unknown>;
    return {
      title: assertString(item.title, `keyTechnicalMovements[${idx}].title`),
      detail: assertString(item.detail, `keyTechnicalMovements[${idx}].detail`),
      evidenceIds: assertStringArray(item.evidenceIds, `keyTechnicalMovements[${idx}].evidenceIds`),
    };
  });

  return {
    headline: assertString(obj.headline, 'headline'),
    executiveOverview: assertString(obj.executiveOverview, 'executiveOverview'),
    marketBreadthContext: assertString(obj.marketBreadthContext, 'marketBreadthContext'),
    sectorPerformanceContext: assertString(obj.sectorPerformanceContext, 'sectorPerformanceContext'),
    volumeContext: assertString(obj.volumeContext, 'volumeContext'),
    volatilityContext: assertString(obj.volatilityContext, 'volatilityContext'),
    keyTechnicalMovements,
    dataLimitations: assertStringArray(obj.dataLimitations ?? [], 'dataLimitations'),
  };
}

interface ParsedTrendBlockAi {
  direction: MarketTrendHorizonBlock['direction'];
  strength: MarketTrendHorizonBlock['strength'];
  explanation: string;
  evidenceIds: string[];
}

interface ParsedMarketTrendsAi {
  shortTerm: ParsedTrendBlockAi;
  mediumTerm: ParsedTrendBlockAi;
  longTerm: ParsedTrendBlockAi;
  momentumContext: string;
  volatilityContext: string;
  volumeBehavior: string;
  dataLimitations: string[];
}

const VALID_DIRECTIONS = new Set([
  'UPTREND_BIAS',
  'DOWNTREND_BIAS',
  'SIDEWAYS_CONSOLIDATION',
  'INSUFFICIENT_DATA',
]);
const VALID_STRENGTHS = new Set(['STRONG', 'MODERATE', 'WEAK', 'INSUFFICIENT_DATA']);

function parseTrendBlock(raw: unknown, field: string): ParsedTrendBlockAi {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Expected object for "${field}".`);
  }
  const obj = raw as Record<string, unknown>;
  const direction = String(obj.direction ?? '').toUpperCase();
  const strength = String(obj.strength ?? '').toUpperCase();
  if (!VALID_DIRECTIONS.has(direction)) {
    throw new Error(`Invalid trend direction "${direction}" at "${field}".`);
  }
  if (!VALID_STRENGTHS.has(strength)) {
    throw new Error(`Invalid trend strength "${strength}" at "${field}".`);
  }
  return {
    direction: direction as MarketTrendHorizonBlock['direction'],
    strength: strength as MarketTrendHorizonBlock['strength'],
    explanation: assertString(obj.explanation, `${field}.explanation`),
    evidenceIds: assertStringArray(obj.evidenceIds, `${field}.evidenceIds`),
  };
}

function parseMarketTrendsAiOutput(raw: unknown): ParsedMarketTrendsAi {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Market trends AI response must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  return {
    shortTerm: parseTrendBlock(obj.shortTerm, 'shortTerm'),
    mediumTerm: parseTrendBlock(obj.mediumTerm, 'mediumTerm'),
    longTerm: parseTrendBlock(obj.longTerm, 'longTerm'),
    momentumContext: assertString(obj.momentumContext, 'momentumContext'),
    volatilityContext: assertString(obj.volatilityContext, 'volatilityContext'),
    volumeBehavior: assertString(obj.volumeBehavior, 'volumeBehavior'),
    dataLimitations: assertStringArray(obj.dataLimitations ?? [], 'dataLimitations'),
  };
}

export class AiMarketIntelligenceService {
  constructor(
    private readonly env: AppEnvConfig,
    private readonly marketService: MarketDataService,
    private readonly screenerService: ScreenerService,
    private readonly orchestrator: AiOrchestrator,
    private readonly newsProvider: NewsProvider,
    private readonly repository: PersistenceRepository,
  ) {}

  private async gatherMarketUniverse(
    exchangeScope: ScreenerExchangeScope,
    tier: SubscriptionTier,
  ): Promise<{
    overview: Awaited<ReturnType<MarketDataService['getMarketOverview']>>;
    rows: ScreenerStockResult[];
    observations: MarketIntelligenceFeedResponse['items'];
    fundamentalConnected: boolean;
  }> {
    const overview = await this.marketService.getMarketOverview();
    const fundamentalStatus = this.screenerService.getFundamentalProviderStatus();

    let rows: ScreenerStockResult[] = [];
    if (overview.feed.configured) {
      try {
        const scan = await this.screenerService.runScreener(
          {
            exchangeScope,
            logic: 'AND',
            filters: [],
            templateId: null,
            searchQuery: '',
            symbols: null,
            sortBy: 'changePercent',
            sortDir: 'desc',
            page: 1,
            limit: 20,
          },
          tier,
        );
        rows = scan.items;
      } catch {
        rows = [];
      }
    }

    const observations = buildDeterministicMarketFeed(rows, 20);
    return {
      overview,
      rows,
      observations,
      fundamentalConnected: fundamentalStatus.configured,
    };
  }

  private mapIndexEntry(
    indices: Awaited<ReturnType<MarketDataService['getMarketOverview']>>['indices'],
    target: 'NIFTY' | 'SENSEX' | 'BANKNIFTY',
  ): IndexSummaryEntry | null {
    const found = indices.find((idx) => {
      const code = idx.indexId.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const name = idx.name.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (target === 'BANKNIFTY') return code.includes('BANK') || name.includes('BANKNIFTY');
      if (target === 'SENSEX') return code.includes('SENSEX') || name.includes('SENSEX');
      return (code.includes('NIFTY') && !code.includes('BANK')) || name === 'NIFTY50';
    });
    if (!found) return null;
    const evId = `EV-IDX-${found.indexId.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
    return {
      indexCode: found.indexId,
      exchange: found.exchange,
      lastPrice: found.lastPrice,
      change: found.change,
      changePercent: found.changePercent,
      observation:
        found.lastPrice !== null
          ? `${found.name} last recorded at ${found.lastPrice.toLocaleString('en-IN')} (${found.changePercent !== null ? `${found.changePercent >= 0 ? '+' : ''}${found.changePercent.toFixed(2)}%` : 'change unavailable'}).`
          : `${found.name} snapshot unavailable.`,
      evidenceIds: [evId],
    };
  }

  async getDailyMarketSummary(options: {
    tier: SubscriptionTier;
    userId: string | null;
    bypassCache?: boolean;
  }): Promise<DailyMarketSummaryReport> {
    const { overview, rows, observations, fundamentalConnected } = await this.gatherMarketUniverse(
      'ALL',
      options.tier,
    );
    const sessionPhase = mapSessionStateToPhase(overview.session.nse.sessionStatus);
    const istTimestamp = formatIstTimestamp();
    const bundle = buildMarketEvidenceBundle({
      overview,
      observations,
      screenerRows: rows,
      fundamentalProviderConnected: fundamentalConnected,
      newsProviderConnected: this.newsProvider.isConfigured,
    });

    const indicesOverview = {
      nifty50: this.mapIndexEntry(overview.indices, 'NIFTY'),
      sensex: this.mapIndexEntry(overview.indices, 'SENSEX'),
      bankNifty: this.mapIndexEntry(overview.indices, 'BANKNIFTY'),
    };

    const hasVerifiedMarketData = overview.indices.length > 0 || rows.length > 0;
    const provider = this.orchestrator.getProvider();

    if (!provider.isConfigured) {
      return {
        status: 'AI_NOT_CONFIGURED',
        sessionPhase,
        sessionLabel: overview.session.nse.sessionLabel,
        istTimestamp,
        headline: 'AI market synthesis unavailable — AI provider is not configured.',
        executiveOverview:
          'No server-side AI provider is configured. Deterministic NSE/BSE market calendar and any connected verified market snapshots are displayed without fabricated AI commentary.',
        indicesOverview,
        marketBreadthContext: 'Unavailable — AI synthesis not configured.',
        sectorPerformanceContext: 'Unavailable — AI synthesis not configured.',
        volumeContext: 'Unavailable — AI synthesis not configured.',
        volatilityContext: 'Unavailable — AI synthesis not configured.',
        keyTechnicalMovements: observations.slice(0, 5).map((o) => ({
          title: o.headline,
          detail: o.deterministicFact,
          evidenceIds: o.evidenceIds,
        })),
        dataLimitations: [
          'AI provider is not configured on the server (AI_NOT_CONFIGURED).',
          ...bundle.unavailableSections,
        ],
        evidenceSources: bundle.items,
        providerMeta: {
          aiConfigured: false,
          providerId: provider.providerId,
          modelId: provider.modelId,
          cached: false,
          cacheExpiresAt: null,
          generatedAt: new Date().toISOString(),
        },
        disclaimer: enforceMandatoryDisclaimer(),
      };
    }

    if (!hasVerifiedMarketData) {
      return {
        status: 'INSUFFICIENT_DATA',
        sessionPhase,
        sessionLabel: overview.session.nse.sessionLabel,
        istTimestamp,
        headline: 'Insufficient verified NSE/BSE market data for AI summary.',
        executiveOverview:
          'Verified market index and equity feeds are currently unavailable or unconfigured. TradeSmart AI does not fabricate index levels or market commentary.',
        indicesOverview,
        marketBreadthContext: 'Insufficient verified market data.',
        sectorPerformanceContext: 'Insufficient verified market data.',
        volumeContext: 'Insufficient verified market data.',
        volatilityContext: 'Insufficient verified market data.',
        keyTechnicalMovements: [],
        dataLimitations: bundle.unavailableSections,
        evidenceSources: bundle.items,
        providerMeta: {
          aiConfigured: true,
          providerId: provider.providerId,
          modelId: provider.modelId,
          cached: false,
          cacheExpiresAt: null,
          generatedAt: new Date().toISOString(),
        },
        disclaimer: enforceMandatoryDisclaimer(),
      };
    }

    const prompt = buildDailyMarketSummaryPrompt(bundle);
    const cacheKey = `daily-market-summary:${options.tier}`;
    const result = await this.orchestrator.executeStructured({
      cacheKey,
      bypassCache: options.bypassCache,
      request: {
        task: 'DAILY_MARKET_SUMMARY',
        systemInstruction: prompt.systemInstruction,
        userPrompt: prompt.userPrompt,
        responseSchema: DAILY_MARKET_SUMMARY_SCHEMA,
      },
      bundle,
      schemaValidator: parseMarketSummaryAiOutput,
      userId: options.userId,
      subscriptionTier: options.tier,
      researchType: 'MARKET_SUMMARY',
      requireAtLeastOneEvidenceId: false,
    });

    const report: DailyMarketSummaryReport = {
      status: 'AVAILABLE',
      sessionPhase,
      sessionLabel: overview.session.nse.sessionLabel,
      istTimestamp,
      headline: result.data.headline,
      executiveOverview: result.data.executiveOverview,
      indicesOverview,
      marketBreadthContext: result.data.marketBreadthContext,
      sectorPerformanceContext: result.data.sectorPerformanceContext,
      volumeContext: result.data.volumeContext,
      volatilityContext: result.data.volatilityContext,
      keyTechnicalMovements: result.data.keyTechnicalMovements,
      dataLimitations: Array.from(
        new Set([...bundle.unavailableSections, ...result.data.dataLimitations]),
      ),
      evidenceSources: bundle.items,
      providerMeta: {
        aiConfigured: true,
        providerId: result.providerId,
        modelId: result.modelId,
        cached: result.cached,
        cacheExpiresAt: result.cacheExpiresAt,
        generatedAt: new Date().toISOString(),
      },
      disclaimer: enforceMandatoryDisclaimer(),
    };

    if (this.repository.isConfigured && !result.cached && result.cacheExpiresAt) {
      try {
        await this.repository.upsertCachedAiMarketSummary({
          cacheKey,
          summaryType: 'DAILY_MARKET_SUMMARY',
          exchangeScope: 'ALL',
          dataFingerprint: bundle.dataFingerprint,
          structuredResult: report as unknown as Record<string, unknown>,
          evidenceMetadata: { bundleId: bundle.bundleId, itemCount: bundle.items.length },
          providerId: result.providerId,
          modelId: result.modelId,
          expiresAt: result.cacheExpiresAt,
        });
      } catch {
        // Non-blocking DB cache mirror
      }
    }

    return report;
  }

  async getMarketTrends(options: {
    exchangeScope: ScreenerExchangeScope;
    tier: SubscriptionTier;
    userId: string | null;
    bypassCache?: boolean;
  }): Promise<MarketTrendAnalysisReport> {
    const { overview, rows, observations, fundamentalConnected } = await this.gatherMarketUniverse(
      options.exchangeScope,
      options.tier,
    );
    const sessionPhase = mapSessionStateToPhase(overview.session.nse.sessionStatus);
    const istTimestamp = formatIstTimestamp();
    const bundle = buildMarketEvidenceBundle({
      overview,
      observations,
      screenerRows: rows,
      fundamentalProviderConnected: fundamentalConnected,
      newsProviderConnected: this.newsProvider.isConfigured,
    });

    const technicalLevels: MarketTrendAnalysisReport['technicalLevels'] = [];
    for (const row of rows.slice(0, 6)) {
      const evId = `EV-EQ-${row.exchange}-${row.symbol.toUpperCase()}`;
      if (row.technical?.sma50 !== null && row.technical?.sma50 !== undefined) {
        technicalLevels.push({
          instrumentId: row.instrumentId,
          levelType: 'MOVING_AVERAGE',
          value: row.technical.sma50,
          basis: '50-day Simple Moving Average (SMA 50)',
          evidenceIds: [evId],
        });
      }
      if (row.market.high52Week !== null) {
        technicalLevels.push({
          instrumentId: row.instrumentId,
          levelType: 'RESISTANCE_ZONE',
          value: row.market.high52Week,
          basis: '52-Week Verified High',
          evidenceIds: [evId],
        });
      }
    }

    const provider = this.orchestrator.getProvider();
    const makeInsufficientBlock = (
      horizon: MarketTrendHorizonBlock['horizon'],
      reason: string,
    ): MarketTrendHorizonBlock => ({
      horizon,
      direction: 'INSUFFICIENT_DATA',
      strength: 'INSUFFICIENT_DATA',
      explanation: reason,
      evidenceIds: ['EV-SESSION-IST'],
    });

    if (!provider.isConfigured) {
      return {
        status: 'AI_NOT_CONFIGURED',
        exchangeScope: options.exchangeScope,
        sessionPhase,
        istTimestamp,
        trends: {
          shortTerm: makeInsufficientBlock('SHORT_TERM', 'AI provider is not configured.'),
          mediumTerm: makeInsufficientBlock('MEDIUM_TERM', 'AI provider is not configured.'),
          longTerm: makeInsufficientBlock('LONG_TERM', 'AI provider is not configured.'),
        },
        momentumContext: 'Unavailable — AI provider is not configured.',
        volatilityContext: 'Unavailable — AI provider is not configured.',
        volumeBehavior: 'Unavailable — AI provider is not configured.',
        technicalLevels,
        dataLimitations: [
          'AI provider is not configured on the server (AI_NOT_CONFIGURED).',
          ...bundle.unavailableSections,
        ],
        evidenceSources: bundle.items,
        providerMeta: {
          aiConfigured: false,
          providerId: provider.providerId,
          modelId: provider.modelId,
          cached: false,
          cacheExpiresAt: null,
          generatedAt: new Date().toISOString(),
        },
        disclaimer: enforceMandatoryDisclaimer(),
      };
    }

    const hasSufficientData = overview.indices.length > 0 || rows.some((r) => (r.technical?.candleCount ?? 0) >= 15);
    if (!hasSufficientData) {
      return {
        status: 'INSUFFICIENT_DATA',
        exchangeScope: options.exchangeScope,
        sessionPhase,
        istTimestamp,
        trends: {
          shortTerm: makeInsufficientBlock('SHORT_TERM', 'Insufficient verified price and candle evidence.'),
          mediumTerm: makeInsufficientBlock('MEDIUM_TERM', 'Insufficient verified historical candles.'),
          longTerm: makeInsufficientBlock('LONG_TERM', 'Insufficient verified historical candles.'),
        },
        momentumContext: 'Insufficient verified market data.',
        volatilityContext: 'Insufficient verified market data.',
        volumeBehavior: 'Insufficient verified market data.',
        technicalLevels,
        dataLimitations: bundle.unavailableSections,
        evidenceSources: bundle.items,
        providerMeta: {
          aiConfigured: true,
          providerId: provider.providerId,
          modelId: provider.modelId,
          cached: false,
          cacheExpiresAt: null,
          generatedAt: new Date().toISOString(),
        },
        disclaimer: enforceMandatoryDisclaimer(),
      };
    }

    const prompt = buildMarketTrendPrompt(bundle, options.exchangeScope);
    const cacheKey = `market-trends:${options.exchangeScope}:${options.tier}`;
    const result = await this.orchestrator.executeStructured({
      cacheKey,
      bypassCache: options.bypassCache,
      request: {
        task: 'MARKET_TREND_ANALYSIS',
        systemInstruction: prompt.systemInstruction,
        userPrompt: prompt.userPrompt,
        responseSchema: MARKET_TREND_ANALYSIS_SCHEMA,
      },
      bundle,
      schemaValidator: parseMarketTrendsAiOutput,
      userId: options.userId,
      subscriptionTier: options.tier,
      researchType: 'MARKET_TRENDS',
      requireAtLeastOneEvidenceId: true,
    });

    return {
      status: 'AVAILABLE',
      exchangeScope: options.exchangeScope,
      sessionPhase,
      istTimestamp,
      trends: {
        shortTerm: { horizon: 'SHORT_TERM', ...result.data.shortTerm },
        mediumTerm: { horizon: 'MEDIUM_TERM', ...result.data.mediumTerm },
        longTerm: { horizon: 'LONG_TERM', ...result.data.longTerm },
      },
      momentumContext: result.data.momentumContext,
      volatilityContext: result.data.volatilityContext,
      volumeBehavior: result.data.volumeBehavior,
      technicalLevels,
      dataLimitations: Array.from(
        new Set([...bundle.unavailableSections, ...result.data.dataLimitations]),
      ),
      evidenceSources: bundle.items,
      providerMeta: {
        aiConfigured: true,
        providerId: result.providerId,
        modelId: result.modelId,
        cached: result.cached,
        cacheExpiresAt: result.cacheExpiresAt,
        generatedAt: new Date().toISOString(),
      },
      disclaimer: enforceMandatoryDisclaimer(),
    };
  }

  async getIntelligenceFeed(options: {
    exchangeScope: ScreenerExchangeScope;
    tier: SubscriptionTier;
    limit?: number;
  }): Promise<MarketIntelligenceFeedResponse> {
    const { overview, rows, observations, fundamentalConnected } = await this.gatherMarketUniverse(
      options.exchangeScope,
      options.tier,
    );
    const sessionPhase = mapSessionStateToPhase(overview.session.nse.sessionStatus);
    const istTimestamp = formatIstTimestamp();
    const limit = Math.max(1, Math.min(30, options.limit ?? 15));
    const sliced = observations.slice(0, limit);
    const bundle = buildMarketEvidenceBundle({
      overview,
      observations: sliced,
      screenerRows: rows,
      fundamentalProviderConnected: fundamentalConnected,
      newsProviderConnected: this.newsProvider.isConfigured,
    });

    return {
      exchangeScope: options.exchangeScope,
      sessionPhase,
      istTimestamp,
      marketDataConfigured: overview.feed.configured,
      aiConfigured: this.orchestrator.getProvider().isConfigured,
      items: sliced,
      evidenceSources: bundle.items,
      message: !overview.feed.configured
        ? 'Market data provider is not configured. Configure a verified NSE/BSE data provider to generate deterministic research observations.'
        : sliced.length === 0
          ? 'No qualifying technical or volume anomalies detected across verified instruments in the current snapshot.'
          : `${sliced.length} deterministic research observation${sliced.length === 1 ? '' : 's'} identified from verified NSE/BSE data.`,
      disclaimer: enforceMandatoryDisclaimer(),
    };
  }

  async getNewsIntelligence(options: {
    exchange?: Exchange | 'ALL';
    symbol?: string;
    limit?: number;
    tier: SubscriptionTier;
    userId: string | null;
  }): Promise<NewsIntelligenceResponse> {
    const nowIso = new Date().toISOString();
    if (!this.newsProvider.isConfigured) {
      return {
        providerConfigured: false,
        providerId: this.newsProvider.providerId,
        providerName: null,
        aiSummaryAvailable: false,
        aiDigest: null,
        articles: [],
        evidenceSources: [],
        message:
          'Verified news provider is not connected. TradeSmart AI never fabricates headlines or scrapes restricted sources.',
        generatedAt: nowIso,
        disclaimer: enforceMandatoryDisclaimer(),
      };
    }

    const rawArticles = await this.newsProvider.fetchArticles({
      exchange: options.exchange ?? 'ALL',
      symbol: options.symbol,
      limit: Math.max(1, Math.min(20, options.limit ?? 10)),
    });
    const articles = normalizeAndValidateNewsArticles(rawArticles);

    const evidenceItems: EvidenceReferenceItem[] = articles.map((art) => ({
      evidenceId: `EV-NEWS-${art.id}`,
      sourceProvider: sanitizeUntrustedExternalText(art.sourceName, 80),
      instrumentId: art.relatedInstruments[0] ?? 'MARKET:INDIA',
      exchange: options.exchange && options.exchange !== 'ALL' ? options.exchange : 'ALL',
      dataType: 'VERIFIED_NEWS',
      observationTimestamp: art.publishedAt,
      feedMode: 'HISTORICAL',
      isLive: false,
      isDelayed: false,
      candleDateRange: null,
      freshness: art.freshness === 'FRESH' ? 'FRESH' : art.freshness === 'RECENT' ? 'DELAYED' : 'STALE',
      summary: sanitizeUntrustedExternalText(`${art.headline} — ${art.summary}`, 240),
      verifiedNumbers: [],
    }));

    const bundle: EvidenceBundle = {
      bundleId: `BND-NEWS-${Date.now()}`,
      createdAt: nowIso,
      dataFingerprint: articles.map((a) => `${a.id}:${a.publishedAt}`).join('|') || 'empty',
      allowedInstrumentIds: Array.from(new Set(articles.flatMap((a) => a.relatedInstruments))),
      allowedSymbols: [],
      items: evidenceItems,
      verifiedNumberPool: [],
      unavailableSections: [],
      fundamentalProviderConnected: false,
      newsProviderConnected: true,
    };

    let aiDigest: NewsIntelligenceResponse['aiDigest'] = null;
    if (articles.length > 0 && this.orchestrator.getProvider().isConfigured) {
      try {
        const prompt = buildNewsDigestPrompt(bundle);
        const res = await this.orchestrator.executeStructured({
          cacheKey: `news-digest:${options.exchange ?? 'ALL'}:${options.symbol ?? 'ALL'}`,
          request: {
            task: 'NEWS_DIGEST',
            systemInstruction: prompt.systemInstruction,
            userPrompt: prompt.userPrompt,
            responseSchema: NEWS_DIGEST_SCHEMA,
          },
          bundle,
          schemaValidator: (raw) => {
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
              throw new Error('News digest AI output must be an object.');
            }
            const obj = raw as Record<string, unknown>;
            return {
              summary: assertString(obj.summary, 'summary'),
              keyThemes: assertStringArray(obj.keyThemes, 'keyThemes'),
              evidenceIds: assertStringArray(obj.evidenceIds, 'evidenceIds'),
            };
          },
          userId: options.userId,
          subscriptionTier: options.tier,
          researchType: 'NEWS_DIGEST',
          requireAtLeastOneEvidenceId: true,
        });
        aiDigest = res.data;
      } catch (err) {
        if (err instanceof AiServiceError && (err.code === 'AI_EVIDENCE_VIOLATION' || err.code === 'AI_SAFETY_VIOLATION')) {
          throw err;
        }
        aiDigest = null;
      }
    }

    return {
      providerConfigured: true,
      providerId: this.newsProvider.providerId,
      providerName: this.newsProvider.displayName,
      aiSummaryAvailable: Boolean(aiDigest),
      aiDigest,
      articles,
      evidenceSources: evidenceItems,
      message:
        articles.length === 0
          ? 'No verified news articles returned for the selected criteria.'
          : `${articles.length} verified news article${articles.length === 1 ? '' : 's'} loaded from ${this.newsProvider.displayName}.`,
      generatedAt: nowIso,
      disclaimer: enforceMandatoryDisclaimer(),
    };
  }
}
