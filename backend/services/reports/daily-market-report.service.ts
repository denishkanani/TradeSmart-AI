/**
 * @fileoverview Coordinates deterministic Daily Market Report building with optional
 * Phase 8 evidence-grounded AI narrative synthesis and graceful deterministic fallback.
 */

import type { AppEnvConfig } from '../../config/env';
import type { MarketReportType, SubscriptionTier } from '../../models/entities';
import type { AiIntelligenceService } from '../ai/ai.service';
import type { DailyMarketReport } from './report.types';
import { DailyMarketReportBuilder } from './report-builder';
import { enforceReportDisclosure, validateDailyMarketReport } from './report-validation';

export class DailyMarketReportService {
  constructor(
    private readonly env: AppEnvConfig,
    private readonly builder: DailyMarketReportBuilder,
    private readonly aiService: AiIntelligenceService,
  ) {}

  async generate(options: {
    reportType: MarketReportType;
    scheduleKey?: string;
    includeAiSummary?: boolean;
    userId?: string | null;
    tier?: SubscriptionTier;
    referenceDate?: Date;
    bypassCache?: boolean;
  }): Promise<DailyMarketReport> {
    const built = await this.builder.buildDeterministicReport({
      reportType: options.reportType,
      scheduleKey: options.scheduleKey,
      referenceDate: options.referenceDate,
      bypassCache: options.bypassCache,
    });

    let report = built.report;
    const wantAi = options.includeAiSummary ?? this.env.ai.configured;

    if (report.status === 'UNAVAILABLE') {
      report.riskAndLimitations.mandatoryDisclosure = enforceReportDisclosure(
        report.riskAndLimitations.mandatoryDisclosure,
      );
      return report;
    }

    if (wantAi) {
      const aiResult = await this.aiService.synthesizeDailyReportNarrative({
        reportType: report.reportType,
        reportDateIst: report.reportDateIst,
        scheduleKey: report.scheduleKey,
        deterministicFacts: built.deterministicFactsForAi,
        evidenceReferences: report.evidenceSources,
        allowedInstrumentIds: built.allowedInstrumentIds,
        verifiedNumberPool: built.verifiedNumberPool,
        newsProviderConnected: built.newsProviderConnected,
        fundamentalProviderConnected: built.fundamentalProviderConnected,
        userId: options.userId ?? null,
        tier: options.tier ?? 'PAID',
        bypassCache: options.bypassCache,
      });

      if (aiResult.status === 'GENERATED' && aiResult.headline && aiResult.executiveSummary) {
        const candidate: DailyMarketReport = {
          ...report,
          generationMode: 'AI_ENHANCED',
          headline: aiResult.headline,
          summaryText: aiResult.executiveSummary,
          aiEnhancement: {
            requested: true,
            applied: true,
            mode: 'AI_ENHANCED',
            providerId: aiResult.providerId,
            modelId: aiResult.modelId,
            headline: aiResult.headline,
            executiveSummary: aiResult.executiveSummary,
            marketOverviewNarrative: aiResult.marketOverviewNarrative,
            technicalNarrative: aiResult.technicalNarrative,
            riskNarrative: aiResult.riskNarrative,
            keyTakeaways: aiResult.keyTakeaways,
            evidenceIdsUsed: aiResult.evidenceIdsUsed,
            fallbackReason: null,
          },
        };

        const check = validateDailyMarketReport(candidate);
        if (check.valid) {
          report = candidate;
        } else {
          report = {
            ...report,
            generationMode: 'DETERMINISTIC_FALLBACK',
            aiEnhancement: {
              ...report.aiEnhancement,
              requested: true,
              applied: false,
              mode: 'DETERMINISTIC_FALLBACK',
              providerId: aiResult.providerId,
              modelId: aiResult.modelId,
              fallbackReason: `AI commentary failed post-synthesis validation (${check.errors.join('; ')}); deterministic summary preserved.`,
            },
          };
        }
      } else {
        report = {
          ...report,
          generationMode: 'DETERMINISTIC_FALLBACK',
          aiEnhancement: {
            requested: true,
            applied: false,
            mode: 'DETERMINISTIC_FALLBACK',
            providerId: aiResult.providerId,
            modelId: aiResult.modelId,
            headline: null,
            executiveSummary: null,
            marketOverviewNarrative: null,
            technicalNarrative: null,
            riskNarrative: null,
            keyTakeaways: [],
            evidenceIdsUsed: [],
            fallbackReason:
              aiResult.fallbackReason ??
              'AI enhancement unavailable; deterministic report summary preserved.',
          },
        };
      }
    }

    report.riskAndLimitations.mandatoryDisclosure = enforceReportDisclosure(
      report.riskAndLimitations.mandatoryDisclosure,
    );
    return report;
  }
}
