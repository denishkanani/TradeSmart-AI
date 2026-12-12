/**
 * @fileoverview Unified Phase 11 Daily Market Reporting Facade.
 * Coordinates report generation, PostgreSQL persistence, TTL caching, Free/Paid
 * tier projections, stale report validation, IST schedule status, and CSV/JSON export.
 */

import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type {
  MarketReportEntity,
  MarketReportType,
  SubscriptionTier,
} from '../../models/entities';
import { toIstDateParts } from '../../providers/market_data/marketCalendar';
import type { AiIntelligenceService } from '../ai/ai.service';
import { AuditLogger } from '../audit/audit.logger';
import type { MarketDataService } from '../market_data/marketData.service';
import type { RiskAnalysisService } from '../risk/risk.service';
import type { ScreenerService } from '../screener/screener.service';
import { EntitlementService } from '../subscription/entitlement.service';
import { DailyMarketReportService } from './daily-market-report.service';
import { DailyMarketReportBuilder } from './report-builder';
import { ReportCacheService } from './report-cache';
import {
  ReportSchedulerService,
  type ScheduleEvaluationResult,
} from './report-scheduler';
import type {
  DailyMarketReport,
  ReportScheduleOverview,
} from './report.types';
import {
  enforceReportDisclosure,
  evaluateReportFreshness,
  validateDailyMarketReport,
} from './report-validation';

export interface NotificationDispatcherBridge {
  dispatchDailyReportNotifications?(report: DailyMarketReport): Promise<void>;
}

export class ReportService {
  private readonly entitlements: EntitlementService;
  private readonly cache: ReportCacheService;
  private readonly builder: DailyMarketReportBuilder;
  private readonly generator: DailyMarketReportService;
  private readonly scheduler: ReportSchedulerService;
  private readonly audit: AuditLogger;
  private notificationBridge: NotificationDispatcherBridge | null = null;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
    marketService: MarketDataService,
    screenerService: ScreenerService,
    aiService: AiIntelligenceService,
    riskService: RiskAnalysisService,
  ) {
    this.entitlements = new EntitlementService(env);
    this.cache = new ReportCacheService(env.reports.cacheTtlSeconds);
    this.builder = new DailyMarketReportBuilder(
      env,
      marketService,
      screenerService,
      aiService,
      riskService,
    );
    this.generator = new DailyMarketReportService(env, this.builder, aiService);
    this.audit = new AuditLogger(repository);
    this.scheduler = new ReportSchedulerService(env, repository, {
      generateAndPersistScheduledReport: async ({ reportType, scheduleKey, referenceDate }) => {
        return this.generateAndPersistReport({
          reportType,
          scheduleKey,
          includeAiSummary: this.env.ai.configured,
          userId: null,
          tier: 'PAID',
          referenceDate,
          bypassCache: true,
        });
      },
      onScheduledReportReady: async (report) => {
        if (this.notificationBridge?.dispatchDailyReportNotifications) {
          await this.notificationBridge.dispatchDailyReportNotifications(report);
        }
      },
    });
  }

  setNotificationBridge(bridge: NotificationDispatcherBridge): void {
    this.notificationBridge = bridge;
  }

  startScheduler(): void {
    this.scheduler.start();
  }

  stopScheduler(): void {
    this.scheduler.stop();
  }

  runDueSchedules(referenceDate: Date = new Date()): Promise<ScheduleEvaluationResult> {
    return this.scheduler.runDueSchedules(referenceDate);
  }

  private hydrateEntity(entity: MarketReportEntity): DailyMarketReport {
    const payload = entity.reportPayload as unknown as DailyMarketReport;
    const freshnessCheck = evaluateReportFreshness(payload, {
      maxDataAgeSeconds: this.env.reports.staleThresholdSeconds,
    });
    const hydrated: DailyMarketReport = {
      ...payload,
      id: entity.id,
      reportType: entity.reportType,
      reportDateIst: entity.reportDateIst,
      scheduleKey: entity.scheduleKey,
      status:
        payload.status === 'UNAVAILABLE'
          ? 'UNAVAILABLE'
          : !freshnessCheck.isFreshEnough
            ? 'STALE'
            : payload.status,
      isStale: !freshnessCheck.isFreshEnough && payload.status !== 'UNAVAILABLE',
      staleReason: freshnessCheck.reason ?? payload.staleReason ?? null,
    };
    hydrated.riskAndLimitations.mandatoryDisclosure = enforceReportDisclosure(
      hydrated.riskAndLimitations.mandatoryDisclosure,
    );
    return hydrated;
  }

  /**
   * Applies server-side Free vs Paid intelligence projection without fabricating missing metrics.
   * Free users always retain basic market overview, data limitations, and mandatory non-advisory disclosures.
   */
  projectForTier(report: DailyMarketReport, tier: SubscriptionTier): DailyMarketReport {
    if (tier === 'PAID' || this.entitlements.hasFeatureAccess(tier, 'dailyMarketReports')) {
      return {
        ...structuredClone(report),
        tierView: tier,
        restrictedSectionsForFreeTier: [],
      };
    }

    const projected = structuredClone(report);
    projected.tierView = 'FREE';
    projected.restrictedSectionsForFreeTier = [
      'technicalIntelligence.keyLevels',
      'sectorIntelligence.weakestSectors',
      'importantObservations.intelligenceFeedItems',
      'importantObservations.riskObservations',
    ];
    projected.sectorIntelligence = {
      ...projected.sectorIntelligence,
      strongestSectors: projected.sectorIntelligence.strongestSectors.slice(0, 1),
      weakestSectors: [],
    };
    projected.technicalIntelligence = {
      ...projected.technicalIntelligence,
      trendObservations: projected.technicalIntelligence.trendObservations.slice(0, 1),
      movingAverageContext: projected.technicalIntelligence.movingAverageContext.slice(0, 1),
      rsiContext: [],
      volumeObservations: [],
      volatilityObservations: [],
      drawdownContext: [],
      keyLevels: [],
    };
    projected.importantObservations = {
      ...projected.importantObservations,
      screenerHighlights: projected.importantObservations.screenerHighlights.slice(0, 2),
      intelligenceFeedItems: [],
      riskObservations: ['Detailed Phase 9 risk context is available on Paid Intelligence plans.'],
    };
    return projected;
  }

  private async generateAndPersistReport(input: {
    reportType: MarketReportType;
    scheduleKey: string;
    includeAiSummary?: boolean;
    userId: string | null;
    tier: SubscriptionTier;
    referenceDate?: Date;
    bypassCache?: boolean;
  }): Promise<DailyMarketReport> {
    const generated = await this.generator.generate({
      reportType: input.reportType,
      scheduleKey: input.scheduleKey,
      includeAiSummary: input.includeAiSummary,
      userId: input.userId,
      tier: 'PAID',
      referenceDate: input.referenceDate,
      bypassCache: input.bypassCache,
    });

    const validation = validateDailyMarketReport(generated);
    if (!validation.valid) {
      throw new HttpApiError(
        500,
        'REPORT_VALIDATION_FAILED',
        `Generated report failed structural validation: ${validation.errors.join('; ')}`,
      );
    }

    if (this.repository.isConfigured) {
      const saved = await this.repository.upsertMarketReport({
        reportType: generated.reportType,
        reportDateIst: generated.reportDateIst,
        scheduleKey: generated.scheduleKey,
        status: generated.status,
        generationMode: generated.generationMode,
        sessionStatus: generated.marketOverview.marketSession,
        dataFreshness: generated.marketOverview.dataFreshness,
        providerId: generated.riskAndLimitations.providerId,
        feedMode: generated.riskAndLimitations.feedMode,
        dataTimestamp: generated.riskAndLimitations.dataTimestamp,
        expiresAt: generated.expiresAt,
        summaryHeadline: generated.headline.slice(0, 235),
        reportPayload: generated as unknown as Record<string, unknown>,
        aiMetadata: generated.aiEnhancement as unknown as Record<string, unknown>,
        createdByUserId: input.userId,
      });

      const hydrated = this.hydrateEntity(saved);
      this.cache.set(
        `report:${generated.reportType}:latest`,
        hydrated,
        this.env.reports.cacheTtlSeconds,
      );
      return hydrated;
    }

    this.cache.set(
      `report:${generated.reportType}:latest`,
      generated,
      this.env.reports.cacheTtlSeconds,
    );
    return generated;
  }

  async generateReport(input: {
    reportType: MarketReportType;
    includeAiSummary?: boolean;
    userId: string | null;
    tier: SubscriptionTier;
    referenceDate?: Date;
    ipAddress?: string;
  }): Promise<DailyMarketReport> {
    const { istDate } = toIstDateParts(input.referenceDate ?? new Date());
    const scheduleKey = `${input.reportType}:${istDate}`;
    const generated = await this.generateAndPersistReport({
      reportType: input.reportType,
      scheduleKey,
      includeAiSummary: input.includeAiSummary,
      userId: input.userId,
      tier: input.tier,
      referenceDate: input.referenceDate,
      bypassCache: true,
    });

    if (this.repository.isConfigured) {
      await this.audit.log({
        actorUserId: input.userId,
        action: 'MARKET_REPORT_GENERATED',
        resourceType: 'market_report',
        resourceId: generated.id,
        ipAddress: input.ipAddress ?? '127.0.0.1',
        outcome: 'SUCCESS',
        metadata: {
          reportType: generated.reportType,
          status: generated.status,
          generationMode: generated.generationMode,
        },
      });
    }

    return this.projectForTier(generated, input.tier);
  }

  async listReports(input: {
    reportType?: MarketReportType;
    limit?: number;
    offset?: number;
    tier: SubscriptionTier;
  }): Promise<{
    items: Array<{
      id: string;
      reportType: MarketReportType;
      reportDateIst: string;
      status: DailyMarketReport['status'];
      generationMode: DailyMarketReport['generationMode'];
      headline: string;
      summaryText: string;
      dataFreshness: string;
      feedMode: string;
      generatedAt: string;
      expiresAt: string;
      isStale: boolean;
    }>;
    tierLimitApplied: number;
    tier: SubscriptionTier;
  }> {
    const quota = this.entitlements.checkQuota(input.tier, 'reportHistory', 0);
    const maxAllowed = quota.limit;
    const effectiveLimit = Math.min(maxAllowed, Math.max(1, input.limit ?? maxAllowed));

    if (!this.repository.isConfigured) {
      const types: MarketReportType[] = input.reportType
        ? [input.reportType]
        : ['POST_MARKET', 'PRE_MARKET', 'WEEKLY_SUMMARY'];
      const cached: DailyMarketReport[] = [];
      for (const t of types) {
        const hit = this.cache.get(`report:${t}:latest`);
        if (hit) cached.push(hit);
      }
      return {
        items: cached.slice(0, effectiveLimit).map((r) => ({
          id: r.id,
          reportType: r.reportType,
          reportDateIst: r.reportDateIst,
          status: r.status,
          generationMode: r.generationMode,
          headline: r.headline,
          summaryText: r.summaryText,
          dataFreshness: r.marketOverview.dataFreshness,
          feedMode: r.marketOverview.feedMode,
          generatedAt: r.generatedAt,
          expiresAt: r.expiresAt,
          isStale: r.isStale,
        })),
        tierLimitApplied: maxAllowed,
        tier: input.tier,
      };
    }

    const rows = await this.repository.listMarketReports({
      reportType: input.reportType,
      limit: effectiveLimit,
      offset: input.offset ?? 0,
    });

    return {
      items: rows.map((row) => {
        const hydrated = this.hydrateEntity(row);
        return {
          id: hydrated.id,
          reportType: hydrated.reportType,
          reportDateIst: hydrated.reportDateIst,
          status: hydrated.status,
          generationMode: hydrated.generationMode,
          headline: hydrated.headline,
          summaryText: hydrated.summaryText,
          dataFreshness: hydrated.marketOverview.dataFreshness,
          feedMode: hydrated.marketOverview.feedMode,
          generatedAt: hydrated.generatedAt,
          expiresAt: hydrated.expiresAt,
          isStale: hydrated.isStale,
        };
      }),
      tierLimitApplied: maxAllowed,
      tier: input.tier,
    };
  }

  async getLatestReport(input: {
    reportType?: MarketReportType;
    tier: SubscriptionTier;
    allowStaleFallback?: boolean;
  }): Promise<DailyMarketReport> {
    const effectiveType = input.reportType ?? 'POST_MARKET';
    const cacheKey = `report:${effectiveType}:latest`;
    const cachedHit = this.cache.get(cacheKey);
    if (cachedHit) {
      const check = evaluateReportFreshness(cachedHit, {
        maxDataAgeSeconds: this.env.reports.staleThresholdSeconds,
      });
      if (check.isFreshEnough || input.allowStaleFallback) {
        return this.projectForTier({ ...cachedHit, cached: true }, input.tier);
      }
    }

    if (this.repository.isConfigured) {
      const stored = await this.repository.getLatestMarketReport(effectiveType);
      if (stored) {
        const hydrated = this.hydrateEntity(stored);
        const check = evaluateReportFreshness(hydrated, {
          maxDataAgeSeconds: this.env.reports.staleThresholdSeconds,
        });
        if (check.isFreshEnough || input.allowStaleFallback) {
          this.cache.set(cacheKey, hydrated, this.env.reports.cacheTtlSeconds);
          return this.projectForTier(hydrated, input.tier);
        }
      }
    }

    // Generate a fresh on-demand report synchronously if none exists or existing is stale
    const fresh = await this.generateReport({
      reportType: effectiveType,
      includeAiSummary: this.env.ai.configured,
      userId: null,
      tier: input.tier,
    });
    return fresh;
  }

  async getReportById(input: {
    reportId: string;
    tier: SubscriptionTier;
  }): Promise<DailyMarketReport> {
    if (!this.repository.isConfigured) {
      const types: MarketReportType[] = ['POST_MARKET', 'PRE_MARKET', 'WEEKLY_SUMMARY'];
      for (const t of types) {
        const hit = this.cache.get(`report:${t}:latest`);
        if (hit && hit.id === input.reportId) {
          return this.projectForTier(hit, input.tier);
        }
      }
      throw new HttpApiError(404, 'REPORT_NOT_FOUND', 'Market report not found.');
    }

    const row = await this.repository.getMarketReportById(input.reportId);
    if (!row) {
      throw new HttpApiError(404, 'REPORT_NOT_FOUND', 'Market report not found.');
    }
    return this.projectForTier(this.hydrateEntity(row), input.tier);
  }

  async getScheduleOverview(): Promise<ReportScheduleOverview> {
    const now = new Date();
    const { istDate, istTimeFormatted } = toIstDateParts(now);
    const calendar = evaluateIndianMarketCalendarProxy(this.env, now);
    const jobs = this.repository.isConfigured
      ? await this.repository.listScheduledReportJobs(15)
      : [];

    const slots = this.scheduler.getConfiguredScheduleSlots().map((slot) => {
      const matchingJob = jobs.find((j) => j.reportType === slot.reportType);
      return {
        reportType: slot.reportType,
        label: slot.label,
        istTime: slot.istTime,
        frequency: slot.frequency,
        lastJobStatus: matchingJob?.status ?? ('NOT_RUN' as const),
        lastRunIstDate: matchingJob?.istDate ?? null,
        lastReportId: matchingJob?.reportId ?? null,
        nextScheduledIst: `${istDate} ${slot.istTime}`,
      };
    });

    return {
      timezone: 'Asia/Kolkata',
      currentIstDate: istDate,
      currentIstTime: istTimeFormatted,
      isTradingDay: calendar.isTradingDay,
      holidayName: calendar.holidayName,
      sessionStatus: calendar.sessionStatus,
      slots,
      recentJobs: jobs.map((j) => ({
        id: j.id,
        jobKey: j.jobKey,
        reportType: j.reportType,
        scheduledForIst: j.scheduledForIst,
        istDate: j.istDate,
        status: j.status,
        attemptCount: j.attemptCount,
        maxAttempts: j.maxAttempts,
        reportId: j.reportId,
        lastErrorCode: j.lastErrorCode,
        lastErrorMessage: j.lastErrorMessage,
        completedAt: j.completedAt,
      })),
    };
  }

  formatReportAsCsv(report: DailyMarketReport): string {
    const lines: string[] = [
      'Section,Metric,Value,Details',
      `Meta,Report ID,${report.id},${report.reportType} (${report.reportDateIst} IST)`,
      `Meta,Status,${report.status},${report.generationMode}`,
      `Meta,Headline,"${report.headline.replace(/"/g, '""')}","${report.summaryText.replace(/"/g, '""')}"`,
    ];
    for (const idx of report.marketOverview.allIndices) {
      lines.push(
        `Market Overview,${idx.name} (${idx.exchange}),${idx.lastPrice ?? 'N/A'},"Change ${idx.changePercent !== null ? `${idx.changePercent.toFixed(2)}%` : 'N/A'}"`,
      );
    }
    lines.push(
      `Market Breadth,Advancing / Declining,${report.marketBreadth.advancing ?? 'N/A'} / ${report.marketBreadth.declining ?? 'N/A'},"${report.marketBreadth.exchangeCoverage}"`,
    );
    for (const sec of report.sectorIntelligence.strongestSectors) {
      lines.push(
        `Sector Strength,${sec.sector},${sec.averageChangePercent}%,${sec.stockCount} stocks`,
      );
    }
    lines.push(
      `Disclosure,Mandatory Non-Advisory Notice,"Non-Custodial Research Only","${report.riskAndLimitations.mandatoryDisclosure.replace(/"/g, '""')}"`,
    );
    return lines.join('\n');
  }
}

function evaluateIndianMarketCalendarProxy(env: AppEnvConfig, now: Date) {
  const { istDate, dayOfWeek } = toIstDateParts(now);
  const holidaysRaw = env.marketData.nseHolidaysRaw ?? '';
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const holidayEntries = holidaysRaw
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  const holidayMatch = holidayEntries.find((e) => e.startsWith(istDate));
  if (holidayMatch) {
    return {
      isTradingDay: false,
      holidayName: holidayMatch.split(':')[1] ?? 'Exchange Holiday',
      sessionStatus: 'HOLIDAY',
    };
  }
  return {
    isTradingDay: !isWeekend,
    holidayName: null,
    sessionStatus: isWeekend ? 'WEEKEND' : 'REGULAR',
  };
}
