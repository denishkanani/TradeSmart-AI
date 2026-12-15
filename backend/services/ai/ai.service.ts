/**
 * @fileoverview Unified Phase 8 AI Market Intelligence & Stock Research Service facade.
 */

import crypto from 'node:crypto';
import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import type { RiskReportType, ScreenerExchangeScope, SubscriptionTier } from '../../models/entities';
import { UnconfiguredNewsProvider } from '../../providers/news/news.provider';
import type { Exchange } from '../../schemas/market.schema';
import type { MarketDataService } from '../market_data/marketData.service';
import type { ScreenerService } from '../screener/screener.service';
import { EntitlementService } from '../subscription/entitlement.service';
import { resolveAiRuntimeConfig } from './ai.config';
import { AiServiceError } from './ai.errors';
import { sanitizeAndValidateUserFocusPrompt } from './ai.guardrails';
import { AiMarketIntelligenceService } from './ai.market-summary.service';
import { AiOrchestrator } from './ai.orchestrator';
import {
  buildPhase11ReportSynthesisPrompt,
  buildPortfolioExplanationPrompt,
  buildRiskExplanationPrompt,
  PHASE11_REPORT_SYNTHESIS_SCHEMA,
  PORTFOLIO_EXPLANATION_SCHEMA,
  RISK_EXPLANATION_SCHEMA,
} from './ai.prompts';
import { createAiProvider } from './ai.provider';
import { AiStockResearchService, getStartOfUtcDayIso } from './ai.stock-research.service';
import {
  MANDATORY_AI_DISCLAIMER,
  type AiProvider,
  type AiProviderHealth,
  type EvidenceBundle,
  type EvidenceReferenceItem,
  type NewsProvider,
  type StockResearchDepth,
} from './ai.types';

export interface AiServiceStatusPayload {
  aiProvider: AiProviderHealth;
  newsProvider: {
    providerId: string;
    displayName: string;
    configured: boolean;
  };
  fundamentalProvider: {
    configured: boolean;
    providerName: string | null;
    message: string;
  };
  capabilities: {
    dailyMarketSummary: boolean;
    marketTrendAnalysis: boolean;
    deterministicIntelligenceFeed: boolean;
    stockResearchBasic: boolean;
    stockResearchDetailed: boolean;
    newsIntelligence: boolean;
  };
  config: {
    timeoutMs: number;
    maxRetries: number;
    cacheTtlSeconds: number;
  };
  tierLimits: {
    tier: SubscriptionTier;
    maxDailyAiRequests: number;
    maxAiResearchHistory: number;
    detailedResearchAllowed: boolean;
  };
  disclaimer: string;
}

export class AiIntelligenceService {
  private readonly provider: AiProvider;
  private readonly newsProvider: NewsProvider;
  private readonly orchestrator: AiOrchestrator;
  private readonly marketSummaryService: AiMarketIntelligenceService;
  private readonly stockResearchService: AiStockResearchService;
  private readonly entitlements: EntitlementService;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly marketService: MarketDataService,
    private readonly screenerService: ScreenerService,
    private readonly repository: PersistenceRepository,
    deps: { aiProvider?: AiProvider; newsProvider?: NewsProvider } = {},
  ) {
    this.provider = createAiProvider(env, deps.aiProvider);
    this.newsProvider = deps.newsProvider ?? new UnconfiguredNewsProvider();
    this.orchestrator = new AiOrchestrator(env, this.provider, repository);
    this.marketSummaryService = new AiMarketIntelligenceService(
      env,
      marketService,
      screenerService,
      this.orchestrator,
      this.newsProvider,
      repository,
    );
    this.stockResearchService = new AiStockResearchService(
      env,
      marketService,
      screenerService,
      this.orchestrator,
      this.newsProvider,
      repository,
    );
    this.entitlements = new EntitlementService(env);
  }

  clearCaches(): void {
    this.orchestrator.clearCache();
  }

  async getStatus(tier: SubscriptionTier): Promise<AiServiceStatusPayload> {
    const aiHealth = await this.provider.healthCheck();
    const resolved = resolveAiRuntimeConfig(this.env);
    const plan = this.entitlements.getPlan(tier);
    const fundamentalStatus = this.screenerService.getFundamentalProviderStatus();

    return {
      aiProvider: aiHealth,
      newsProvider: {
        providerId: this.newsProvider.providerId,
        displayName: this.newsProvider.displayName,
        configured: this.newsProvider.isConfigured,
      },
      fundamentalProvider: fundamentalStatus,
      capabilities: {
        dailyMarketSummary: aiHealth.configured,
        marketTrendAnalysis: aiHealth.configured,
        deterministicIntelligenceFeed: true,
        stockResearchBasic: aiHealth.configured,
        stockResearchDetailed:
          aiHealth.configured && this.entitlements.hasFeatureAccess(tier, 'detailedStockAnalysis'),
        newsIntelligence: this.newsProvider.isConfigured,
      },
      config: {
        timeoutMs: resolved.timeoutMs,
        maxRetries: resolved.maxRetries,
        cacheTtlSeconds: resolved.cacheTtlSeconds,
      },
      tierLimits: {
        tier,
        maxDailyAiRequests: plan.limits.maxDailyAiRequests,
        maxAiResearchHistory: plan.limits.maxAiResearchHistory,
        detailedResearchAllowed: this.entitlements.hasFeatureAccess(tier, 'detailedStockAnalysis'),
      },
      disclaimer: MANDATORY_AI_DISCLAIMER,
    };
  }

  getDailyMarketSummary(options: {
    tier: SubscriptionTier;
    userId: string | null;
    bypassCache?: boolean;
  }) {
    return this.marketSummaryService.getDailyMarketSummary(options);
  }

  getMarketTrends(options: {
    exchangeScope: ScreenerExchangeScope;
    tier: SubscriptionTier;
    userId: string | null;
    bypassCache?: boolean;
  }) {
    return this.marketSummaryService.getMarketTrends(options);
  }

  getIntelligenceFeed(options: {
    exchangeScope: ScreenerExchangeScope;
    tier: SubscriptionTier;
    limit?: number;
  }) {
    return this.marketSummaryService.getIntelligenceFeed(options);
  }

  getNewsIntelligence(options: {
    exchange?: Exchange | 'ALL';
    symbol?: string;
    limit?: number;
    tier: SubscriptionTier;
    userId: string | null;
  }) {
    return this.marketSummaryService.getNewsIntelligence(options);
  }

  generateStockResearch(input: {
    userId: string;
    tier: SubscriptionTier;
    exchange: Exchange;
    symbol: string;
    depth: StockResearchDepth;
    focusPrompt?: string;
    bypassCache?: boolean;
  }) {
    return this.stockResearchService.generateStockResearch(input);
  }

  async getUserUsage(userId: string, tier: SubscriptionTier) {
    const plan = this.entitlements.getPlan(tier);
    const sinceIso = getStartOfUtcDayIso();
    const summary = await this.repository.getUserAiUsageSummary(userId, sinceIso);
    const quota = this.entitlements.checkQuota(tier, 'dailyAiRequests', summary.dailyCount);

    return {
      tier,
      dailyLimit: quota.limit,
      dailyUsed: summary.dailyCount,
      dailyRemaining: quota.remaining,
      totalRequests: summary.totalRequests,
      totalTokensToday: summary.totalTokensToday,
      maxResearchHistory: plan.limits.maxAiResearchHistory,
      detailedResearchAllowed: this.entitlements.hasFeatureAccess(tier, 'detailedStockAnalysis'),
      recentLogs: summary.recentLogs,
      resetWindowUtc: sinceIso,
      disclaimer: MANDATORY_AI_DISCLAIMER,
    };
  }

  /**
   * Phase 9 integration: Explains ONLY pre-calculated, validated deterministic risk metrics.
   * Reuses Phase 8 prompt-injection detection, daily quota check, AiOrchestrator, and strict
   * evidence validation (rejecting mutated numbers, unknown symbols, or prohibited Buy/Sell advice).
   */
  async explainValidatedRiskMetrics(input: {
    userId: string | null;
    tier: SubscriptionTier;
    reportType: RiskReportType;
    subjectLabel: string;
    validatedMetrics: Record<string, unknown>;
    evidenceReferences: EvidenceReferenceItem[];
    allowedInstrumentIds: string[];
    verifiedNumberPool: number[];
    focusPrompt?: string;
  }): Promise<{
    status: 'GENERATED' | 'UNCONFIGURED' | 'VALIDATION_FAILED' | 'QUOTA_EXCEEDED';
    summary: string | null;
    keyRiskDrivers: string[];
    educationalContext: string[];
    limitations: string[];
    evidenceIdsUsed: string[];
    providerId: string;
    modelId: string;
    generatedAt: string | null;
    message: string | null;
  }> {
    // Prompt-injection validation ALWAYS runs even if AI provider is unconfigured
    const safeFocus = sanitizeAndValidateUserFocusPrompt(input.focusPrompt);

    if (!this.provider.isConfigured) {
      return {
        status: 'UNCONFIGURED',
        summary: null,
        keyRiskDrivers: [],
        educationalContext: [],
        limitations: [],
        evidenceIdsUsed: [],
        providerId: this.provider.providerId,
        modelId: this.provider.modelId,
        generatedAt: null,
        message:
          'AI explanation provider is not configured on the server. All deterministic risk calculations remain fully operational.',
      };
    }

    if (input.userId && this.repository.isConfigured) {
      const sinceIso = getStartOfUtcDayIso();
      const usedToday = await this.repository.countUserDailyAiRequests(input.userId, sinceIso);
      const quota = this.entitlements.checkQuota(input.tier, 'dailyAiRequests', usedToday);
      if (!quota.allowed) {
        return {
          status: 'QUOTA_EXCEEDED',
          summary: null,
          keyRiskDrivers: [],
          educationalContext: [],
          limitations: [],
          evidenceIdsUsed: [],
          providerId: this.provider.providerId,
          modelId: this.provider.modelId,
          generatedAt: null,
          message: `Daily AI request limit (${quota.limit}) reached for your tier. Deterministic risk metrics remain available.`,
        };
      }
    }

    const fingerprint = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          reportType: input.reportType,
          subjectLabel: input.subjectLabel,
          metrics: input.validatedMetrics,
          focus: safeFocus ?? '',
        }),
      )
      .digest('hex')
      .slice(0, 32);

    const bundle: EvidenceBundle = {
      bundleId: `RISK-EV-${fingerprint.slice(0, 12)}`,
      createdAt: new Date().toISOString(),
      dataFingerprint: fingerprint,
      items: input.evidenceReferences,
      allowedInstrumentIds: input.allowedInstrumentIds,
      allowedSymbols: input.allowedInstrumentIds.map((id) =>
        id.includes(':') ? id.split(':')[1] : id,
      ),
      verifiedNumberPool: input.verifiedNumberPool,
      fundamentalProviderConnected: false,
      newsProviderConnected: false,
      unavailableSections: ['Fundamentals', 'External News'],
    };

    const prompt = buildRiskExplanationPrompt({
      reportType: input.reportType,
      subjectLabel: input.subjectLabel,
      validatedMetricsJson: input.validatedMetrics,
      bundle,
      focusPrompt: safeFocus,
    });

    try {
      const orchestrated = await this.orchestrator.executeStructured<{
        summary: string;
        keyRiskDrivers: string[];
        educationalContext: string[];
        limitations: string[];
        evidenceIds: string[];
      }>({
        cacheKey: `risk-explain:${input.reportType}:${fingerprint}`,
        request: {
          task: 'RISK_EXPLANATION',
          systemInstruction: prompt.systemInstruction,
          userPrompt: prompt.userPrompt,
          responseSchema: RISK_EXPLANATION_SCHEMA,
        },
        bundle,
        schemaValidator: (parsed) => {
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('AI risk explanation must be a JSON object.');
          }
          const obj = parsed as Record<string, unknown>;
          if (typeof obj.summary !== 'string' || !obj.summary.trim()) {
            throw new Error('AI risk explanation missing summary string.');
          }
          const toStrArr = (val: unknown): string[] =>
            Array.isArray(val)
              ? val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
              : [];
          return {
            summary: obj.summary.trim(),
            keyRiskDrivers: toStrArr(obj.keyRiskDrivers),
            educationalContext: toStrArr(obj.educationalContext),
            limitations: toStrArr(obj.limitations),
            evidenceIds: toStrArr(obj.evidenceIds),
          };
        },
        userId: input.userId,
        subscriptionTier: input.tier,
        researchType: 'RISK_EXPLANATION',
        requireAtLeastOneEvidenceId: input.evidenceReferences.length > 0,
      });

      return {
        status: 'GENERATED',
        summary: orchestrated.data.summary,
        keyRiskDrivers: orchestrated.data.keyRiskDrivers,
        educationalContext: orchestrated.data.educationalContext,
        limitations: orchestrated.data.limitations,
        evidenceIdsUsed: orchestrated.data.evidenceIds,
        providerId: orchestrated.providerId,
        modelId: orchestrated.modelId,
        generatedAt: new Date().toISOString(),
        message: null,
      };
    } catch (error) {
      if (error instanceof AiServiceError) {
        if (error.code === 'AI_PROMPT_INJECTION_DETECTED') {
          throw error;
        }
        if (
          error.code === 'AI_EVIDENCE_VIOLATION' ||
          error.code === 'AI_SAFETY_VIOLATION' ||
          error.code === 'AI_SCHEMA_VIOLATION' ||
          error.code === 'AI_OUTPUT_INVALID_JSON'
        ) {
          return {
            status: 'VALIDATION_FAILED',
            summary: null,
            keyRiskDrivers: [],
            educationalContext: [],
            limitations: [],
            evidenceIdsUsed: [],
            providerId: this.provider.providerId,
            modelId: this.provider.modelId,
            generatedAt: null,
            message:
              'AI explanation was blocked by the evidence & compliance validator because it contained unsupported figures or disallowed advisory language. Deterministic metrics remain intact.',
          };
        }
      }
      return {
        status: 'UNCONFIGURED',
        summary: null,
        keyRiskDrivers: [],
        educationalContext: [],
        limitations: [],
        evidenceIdsUsed: [],
        providerId: this.provider.providerId,
        modelId: this.provider.modelId,
        generatedAt: null,
        message:
          'AI explanation could not be generated at this time. Deterministic risk metrics remain valid.',
      };
    }
  }

  /**
   * Phase 10: Evidence-grounded educational explanation of pre-computed deterministic
   * manual portfolio performance, allocation, and benchmark metrics.
   * Never alters numbers, never invents transactions or prices, and blocks Buy/Sell/rebalance advice.
   */
  async explainValidatedPortfolioIntelligence(input: {
    userId: string;
    tier: SubscriptionTier;
    portfolioId: string;
    portfolioName: string;
    validatedMetrics: Record<string, unknown>;
    evidenceReferences: EvidenceReferenceItem[];
    allowedInstrumentIds: string[];
    verifiedNumberPool: number[];
    focusPrompt?: string;
  }): Promise<{
    status: 'GENERATED' | 'UNCONFIGURED' | 'QUOTA_EXCEEDED' | 'VALIDATION_FAILED';
    summary: string | null;
    performanceDrivers: string[];
    concentrationAndExposureNotes: string[];
    dataLimitationsAndCaveats: string[];
    educationalTakeaways: string[];
    evidenceIdsUsed: string[];
    providerId: string;
    modelId: string;
    generatedAt: string | null;
    message: string | null;
  }> {
    const safeFocus = sanitizeAndValidateUserFocusPrompt(input.focusPrompt);

    if (!this.provider.isConfigured) {
      return {
        status: 'UNCONFIGURED',
        summary: null,
        performanceDrivers: [],
        concentrationAndExposureNotes: [],
        dataLimitationsAndCaveats: [],
        educationalTakeaways: [],
        evidenceIdsUsed: [],
        providerId: this.provider.providerId,
        modelId: this.provider.modelId,
        generatedAt: null,
        message:
          'AI explanation provider is not configured on the server. All deterministic portfolio performance, allocation, and benchmark metrics remain fully operational.',
      };
    }

    if (input.userId && this.repository.isConfigured) {
      const sinceIso = getStartOfUtcDayIso();
      const usedToday = await this.repository.countUserDailyAiRequests(input.userId, sinceIso);
      const quota = this.entitlements.checkQuota(input.tier, 'dailyAiRequests', usedToday);
      if (!quota.allowed) {
        return {
          status: 'QUOTA_EXCEEDED',
          summary: null,
          performanceDrivers: [],
          concentrationAndExposureNotes: [],
          dataLimitationsAndCaveats: [],
          educationalTakeaways: [],
          evidenceIdsUsed: [],
          providerId: this.provider.providerId,
          modelId: this.provider.modelId,
          generatedAt: null,
          message: `Daily AI request limit (${quota.limit}) reached for your tier. Deterministic portfolio analytics remain available.`,
        };
      }
    }

    const fingerprint = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          portfolioId: input.portfolioId,
          metrics: input.validatedMetrics,
          focus: safeFocus ?? '',
        }),
      )
      .digest('hex')
      .slice(0, 32);

    const bundle: EvidenceBundle = {
      bundleId: `PORT-EV-${fingerprint.slice(0, 12)}`,
      createdAt: new Date().toISOString(),
      dataFingerprint: fingerprint,
      items: input.evidenceReferences,
      allowedInstrumentIds: input.allowedInstrumentIds,
      allowedSymbols: input.allowedInstrumentIds.map((id) =>
        id.includes(':') ? id.split(':')[1] : id,
      ),
      verifiedNumberPool: input.verifiedNumberPool,
      fundamentalProviderConnected: false,
      newsProviderConnected: false,
      unavailableSections: ['Brokerage Execution', 'Custodial Cash Balances', 'External Tax Ledger'],
    };

    const prompt = buildPortfolioExplanationPrompt({
      portfolioName: input.portfolioName,
      validatedMetricsJson: input.validatedMetrics,
      bundle,
      focusPrompt: safeFocus,
    });

    try {
      const orchestrated = await this.orchestrator.executeStructured<{
        summary: string;
        performanceDrivers: string[];
        concentrationAndExposureNotes: string[];
        dataLimitationsAndCaveats: string[];
        educationalTakeaways: string[];
        evidenceIds: string[];
      }>({
        cacheKey: `portfolio-explain:${input.portfolioId}:${fingerprint}`,
        request: {
          task: 'PORTFOLIO_EXPLANATION',
          systemInstruction: prompt.systemInstruction,
          userPrompt: prompt.userPrompt,
          responseSchema: PORTFOLIO_EXPLANATION_SCHEMA,
        },
        bundle,
        schemaValidator: (parsed) => {
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('AI portfolio explanation must be a JSON object.');
          }
          const obj = parsed as Record<string, unknown>;
          if (typeof obj.summary !== 'string' || !obj.summary.trim()) {
            throw new Error('AI portfolio explanation missing summary string.');
          }
          const toStrArr = (val: unknown): string[] =>
            Array.isArray(val)
              ? val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
              : [];
          return {
            summary: obj.summary.trim(),
            performanceDrivers: toStrArr(obj.performanceDrivers),
            concentrationAndExposureNotes: toStrArr(obj.concentrationAndExposureNotes),
            dataLimitationsAndCaveats: toStrArr(obj.dataLimitationsAndCaveats),
            educationalTakeaways: toStrArr(obj.educationalTakeaways),
            evidenceIds: toStrArr(obj.evidenceIds),
          };
        },
        userId: input.userId,
        subscriptionTier: input.tier,
        researchType: 'PORTFOLIO_EXPLANATION',
        requireAtLeastOneEvidenceId: input.evidenceReferences.length > 0,
      });

      return {
        status: 'GENERATED',
        summary: orchestrated.data.summary,
        performanceDrivers: orchestrated.data.performanceDrivers,
        concentrationAndExposureNotes: orchestrated.data.concentrationAndExposureNotes,
        dataLimitationsAndCaveats: orchestrated.data.dataLimitationsAndCaveats,
        educationalTakeaways: orchestrated.data.educationalTakeaways,
        evidenceIdsUsed: orchestrated.data.evidenceIds,
        providerId: orchestrated.providerId,
        modelId: orchestrated.modelId,
        generatedAt: new Date().toISOString(),
        message: null,
      };
    } catch (error) {
      if (error instanceof AiServiceError) {
        if (error.code === 'AI_PROMPT_INJECTION_DETECTED') {
          throw error;
        }
        if (
          error.code === 'AI_EVIDENCE_VIOLATION' ||
          error.code === 'AI_SAFETY_VIOLATION' ||
          error.code === 'AI_SCHEMA_VIOLATION' ||
          error.code === 'AI_OUTPUT_INVALID_JSON'
        ) {
          return {
            status: 'VALIDATION_FAILED',
            summary: null,
            performanceDrivers: [],
            concentrationAndExposureNotes: [],
            dataLimitationsAndCaveats: [],
            educationalTakeaways: [],
            evidenceIdsUsed: [],
            providerId: this.provider.providerId,
            modelId: this.provider.modelId,
            generatedAt: null,
            message:
              'AI portfolio explanation was blocked by the evidence & compliance validator because it contained unsupported figures or disallowed advisory/rebalancing language. Deterministic metrics remain intact.',
          };
        }
      }
      return {
        status: 'UNCONFIGURED',
        summary: null,
        performanceDrivers: [],
        concentrationAndExposureNotes: [],
        dataLimitationsAndCaveats: [],
        educationalTakeaways: [],
        evidenceIdsUsed: [],
        providerId: this.provider.providerId,
        modelId: this.provider.modelId,
        generatedAt: null,
        message:
          'AI portfolio explanation could not be generated at this time. Deterministic portfolio metrics remain valid.',
      };
    }
  }

  /**
   * Phase 11: Synthesizes readable, strictly evidence-grounded narrative sections for a
   * pre-computed deterministic Daily Market Report. Never fabricates data or throws on failure;
   * returns explicit fallback status so deterministic report delivery remains uninterrupted.
   */
  async synthesizeDailyReportNarrative(input: {
    reportType: string;
    reportDateIst: string;
    scheduleKey: string;
    deterministicFacts: Record<string, unknown>;
    evidenceReferences: EvidenceReferenceItem[];
    allowedInstrumentIds: string[];
    verifiedNumberPool: number[];
    newsProviderConnected: boolean;
    fundamentalProviderConnected: boolean;
    userId: string | null;
    tier: SubscriptionTier;
    bypassCache?: boolean;
  }): Promise<{
    status: 'GENERATED' | 'UNCONFIGURED' | 'VALIDATION_FAILED' | 'FAILED';
    headline: string | null;
    executiveSummary: string | null;
    marketOverviewNarrative: string | null;
    technicalNarrative: string | null;
    riskNarrative: string | null;
    keyTakeaways: string[];
    evidenceIdsUsed: string[];
    providerId: string;
    modelId: string;
    fallbackReason: string | null;
  }> {
    if (!this.provider.isConfigured) {
      return {
        status: 'UNCONFIGURED',
        headline: null,
        executiveSummary: null,
        marketOverviewNarrative: null,
        technicalNarrative: null,
        riskNarrative: null,
        keyTakeaways: [],
        evidenceIdsUsed: [],
        providerId: this.provider.providerId,
        modelId: this.provider.modelId,
        fallbackReason: 'AI provider is not configured; using deterministic summary.',
      };
    }

    const fingerprint = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          scheduleKey: input.scheduleKey,
          reportType: input.reportType,
          facts: input.deterministicFacts,
        }),
      )
      .digest('hex')
      .slice(0, 32);

    const bundle: EvidenceBundle = {
      bundleId: `REP-EV-${fingerprint.slice(0, 12)}`,
      createdAt: new Date().toISOString(),
      dataFingerprint: fingerprint,
      items: input.evidenceReferences,
      allowedInstrumentIds: input.allowedInstrumentIds,
      allowedSymbols: input.allowedInstrumentIds.map((id) =>
        id.includes(':') ? id.split(':')[1] : id,
      ),
      verifiedNumberPool: input.verifiedNumberPool,
      fundamentalProviderConnected: input.fundamentalProviderConnected,
      newsProviderConnected: input.newsProviderConnected,
      unavailableSections: [],
    };

    const prompt = buildPhase11ReportSynthesisPrompt({
      reportType: input.reportType,
      reportDateIst: input.reportDateIst,
      deterministicFactsJson: input.deterministicFacts,
      bundle,
    });

    try {
      const orchestrated = await this.orchestrator.executeStructured<{
        headline: string;
        executiveSummary: string;
        marketOverviewNarrative: string;
        technicalNarrative: string;
        riskNarrative: string;
        keyTakeaways: string[];
        evidenceIds: string[];
      }>({
        cacheKey: `phase11-report:${input.scheduleKey}:${fingerprint}`,
        bypassCache: input.bypassCache,
        request: {
          task: 'DAILY_MARKET_SUMMARY',
          systemInstruction: prompt.systemInstruction,
          userPrompt: prompt.userPrompt,
          responseSchema: PHASE11_REPORT_SYNTHESIS_SCHEMA,
        },
        bundle,
        schemaValidator: (parsed) => {
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Phase 11 AI narrative must be a JSON object.');
          }
          const obj = parsed as Record<string, unknown>;
          const reqStr = (k: string): string => {
            const v = obj[k];
            if (typeof v !== 'string' || !v.trim()) {
              throw new Error(`Missing required non-empty string field "${k}".`);
            }
            return v.trim();
          };
          const toArr = (v: unknown): string[] =>
            Array.isArray(v)
              ? v.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
              : [];
          return {
            headline: reqStr('headline'),
            executiveSummary: reqStr('executiveSummary'),
            marketOverviewNarrative: reqStr('marketOverviewNarrative'),
            technicalNarrative: reqStr('technicalNarrative'),
            riskNarrative: reqStr('riskNarrative'),
            keyTakeaways: toArr(obj.keyTakeaways),
            evidenceIds: toArr(obj.evidenceIds),
          };
        },
        userId: input.userId,
        subscriptionTier: input.tier,
        researchType: 'MARKET_SUMMARY',
        requireAtLeastOneEvidenceId: input.evidenceReferences.length > 0,
      });

      return {
        status: 'GENERATED',
        headline: orchestrated.data.headline,
        executiveSummary: orchestrated.data.executiveSummary,
        marketOverviewNarrative: orchestrated.data.marketOverviewNarrative,
        technicalNarrative: orchestrated.data.technicalNarrative,
        riskNarrative: orchestrated.data.riskNarrative,
        keyTakeaways: orchestrated.data.keyTakeaways,
        evidenceIdsUsed: orchestrated.data.evidenceIds,
        providerId: orchestrated.providerId,
        modelId: orchestrated.modelId,
        fallbackReason: null,
      };
    } catch (error) {
      if (
        error instanceof AiServiceError &&
        (error.code === 'AI_EVIDENCE_VIOLATION' ||
          error.code === 'AI_SAFETY_VIOLATION' ||
          error.code === 'AI_SCHEMA_VIOLATION' ||
          error.code === 'AI_OUTPUT_INVALID_JSON')
      ) {
        return {
          status: 'VALIDATION_FAILED',
          headline: null,
          executiveSummary: null,
          marketOverviewNarrative: null,
          technicalNarrative: null,
          riskNarrative: null,
          keyTakeaways: [],
          evidenceIdsUsed: [],
          providerId: this.provider.providerId,
          modelId: this.provider.modelId,
          fallbackReason:
            'AI narrative failed strict evidence/compliance validation; reverted cleanly to deterministic summary.',
        };
      }
      return {
        status: 'FAILED',
        headline: null,
        executiveSummary: null,
        marketOverviewNarrative: null,
        technicalNarrative: null,
        riskNarrative: null,
        keyTakeaways: [],
        evidenceIdsUsed: [],
        providerId: this.provider.providerId,
        modelId: this.provider.modelId,
        fallbackReason:
          error instanceof Error
            ? `AI synthesis unavailable (${error.message}); using deterministic summary.`
            : 'AI synthesis failed; using deterministic summary.',
      };
    }
  }
}
