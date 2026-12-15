/**
 * @fileoverview IST (Asia/Kolkata) Report Scheduler for Phase 11 Daily & Weekly Market Reports.
 * Respects NSE/BSE exchange holiday calendar & special trading sessions, enforces
 * duplicate-run prevention via unique job keys, supports bounded retries with backoff,
 * and cleans up interval timers on graceful shutdown.
 */

import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import type { MarketReportType, ScheduledReportJobEntity } from '../../models/entities';
import {
  evaluateIndianMarketCalendar,
  toIstDateParts,
} from '../../providers/market_data/marketCalendar';
import { AuditLogger } from '../audit/audit.logger';
import type { DailyMarketReport } from './report.types';

export interface SchedulerTriggerTarget {
  generateAndPersistScheduledReport(input: {
    reportType: MarketReportType;
    scheduleKey: string;
    referenceDate: Date;
  }): Promise<DailyMarketReport>;
  onScheduledReportReady?(report: DailyMarketReport): Promise<void>;
}

export interface ScheduleEvaluationResult {
  istDate: string;
  istTimeFormatted: string;
  isTradingDay: boolean;
  holidayName: string | null;
  executed: Array<{
    reportType: MarketReportType;
    jobKey: string;
    outcome: 'COMPLETED' | 'SKIPPED_DUPLICATE' | 'SKIPPED_HOLIDAY' | 'FAILED_RETRY_SCHEDULED' | 'DEAD_LETTER';
    reportId: string | null;
    error: string | null;
  }>;
}

function parseHhMmMinutes(hhmm: string, fallbackMinutes: number): number {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return fallbackMinutes;
  const hh = Number.parseInt(m[1], 10);
  const mm = Number.parseInt(m[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallbackMinutes;
  return hh * 60 + mm;
}

export class ReportSchedulerService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private isTicking = false;
  private readonly audit: AuditLogger;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
    private readonly target: SchedulerTriggerTarget,
  ) {
    this.audit = new AuditLogger(repository);
  }

  start(): void {
    if (!this.env.reports.schedulerEnabled) return;
    if (this.timer) return;
    const pollMs = Math.max(10_000, this.env.reports.schedulerPollIntervalMs);
    this.timer = setInterval(() => {
      void this.tick().catch(() => undefined);
    }, pollMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  isRunning(): boolean {
    return this.timer !== null;
  }

  private async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      await this.runDueSchedules(new Date());
    } finally {
      this.isTicking = false;
    }
  }

  getConfiguredScheduleSlots(): Array<{
    reportType: MarketReportType;
    label: string;
    istTime: string;
    minutesIst: number;
    frequency: string;
  }> {
    return [
      {
        reportType: 'PRE_MARKET',
        label: 'Pre-Market IST Brief',
        istTime: `${this.env.reports.preMarketTimeIst} IST`,
        minutesIst: parseHhMmMinutes(this.env.reports.preMarketTimeIst, 8 * 60 + 45),
        frequency: 'NSE/BSE Trading Days',
      },
      {
        reportType: 'POST_MARKET',
        label: 'Daily Post-Market Intelligence Report',
        istTime: `${this.env.reports.postMarketTimeIst} IST`,
        minutesIst: parseHhMmMinutes(this.env.reports.postMarketTimeIst, 16 * 60),
        frequency: 'NSE/BSE Trading Days',
      },
      {
        reportType: 'WEEKLY_SUMMARY',
        label: 'Weekly Market Summary',
        istTime: `${this.env.reports.weeklyTimeIst} IST`,
        minutesIst: parseHhMmMinutes(this.env.reports.weeklyTimeIst, 17 * 60),
        frequency: 'Fridays (Market Days)',
      },
    ];
  }

  async runDueSchedules(referenceDate: Date = new Date()): Promise<ScheduleEvaluationResult> {
    const { istDate, istTimeFormatted, dayOfWeek, minutesOfDay } = toIstDateParts(referenceDate);
    const calendar = evaluateIndianMarketCalendar(this.env, {
      referenceDate,
      providerConfigured: true,
      providerId: this.env.marketData.activeProviderId,
      feedMode: 'DELAYED',
    });

    const isTradingDay = calendar.nse.isTradingDay || calendar.bse.isTradingDay;
    const holidayName = calendar.nse.holidayName ?? calendar.bse.holidayName ?? null;
    const executed: ScheduleEvaluationResult['executed'] = [];

    if (!this.repository.isConfigured) {
      return {
        istDate,
        istTimeFormatted,
        isTradingDay,
        holidayName,
        executed,
      };
    }

    const slots = this.getConfiguredScheduleSlots();
    for (const slot of slots) {
      if (minutesOfDay < slot.minutesIst) continue;
      if (slot.reportType === 'WEEKLY_SUMMARY' && dayOfWeek !== this.env.reports.weeklyDayIst) {
        continue;
      }

      const jobKey = `${slot.reportType}:${istDate}`;
      if (!isTradingDay) {
        const acquiredHoliday = await this.repository.createOrAcquireScheduledReportJob({
          jobKey,
          reportType: slot.reportType,
          scheduledForIst: `${istDate} ${slot.istTime}`,
          istDate,
          maxAttempts: this.env.reports.maxJobRetries,
          metadata: {
            reason: calendar.nse.sessionLabel,
            holidayName,
            isWeekend: calendar.nse.isWeekend,
          },
        });
        if (acquiredHoliday.acquired) {
          await this.repository.updateScheduledReportJob(acquiredHoliday.job.id, {
            status: 'SKIPPED_HOLIDAY',
            completedAt: referenceDate.toISOString(),
            lastErrorCode: calendar.nse.isHoliday ? 'EXCHANGE_HOLIDAY' : 'WEEKEND_CLOSED',
            lastErrorMessage: calendar.nse.sessionLabel,
          });
          executed.push({
            reportType: slot.reportType,
            jobKey,
            outcome: 'SKIPPED_HOLIDAY',
            reportId: null,
            error: calendar.nse.sessionLabel,
          });
        } else {
          executed.push({
            reportType: slot.reportType,
            jobKey,
            outcome: 'SKIPPED_DUPLICATE',
            reportId: acquiredHoliday.job.reportId,
            error: null,
          });
        }
        continue;
      }

      const acquired = await this.repository.createOrAcquireScheduledReportJob({
        jobKey,
        reportType: slot.reportType,
        scheduledForIst: `${istDate} ${slot.istTime}`,
        istDate,
        maxAttempts: this.env.reports.maxJobRetries,
      });

      let activeJob: ScheduledReportJobEntity = acquired.job;
      if (!acquired.acquired) {
        const retryDue =
          activeJob.status === 'FAILED' &&
          activeJob.attemptCount < activeJob.maxAttempts &&
          (!activeJob.nextRetryAt || Date.parse(activeJob.nextRetryAt) <= referenceDate.getTime());

        if (!retryDue) {
          executed.push({
            reportType: slot.reportType,
            jobKey,
            outcome: 'SKIPPED_DUPLICATE',
            reportId: activeJob.reportId,
            error: null,
          });
          continue;
        }

        const updated = await this.repository.updateScheduledReportJob(activeJob.id, {
          status: 'RUNNING',
          attemptCount: activeJob.attemptCount + 1,
          startedAt: referenceDate.toISOString(),
        });
        if (updated) activeJob = updated;
      }

      try {
        const report = await this.target.generateAndPersistScheduledReport({
          reportType: slot.reportType,
          scheduleKey: jobKey,
          referenceDate,
        });

        await this.repository.updateScheduledReportJob(activeJob.id, {
          status: 'COMPLETED',
          completedAt: new Date().toISOString(),
          reportId: report.id,
          nextRetryAt: null,
          lastErrorCode: null,
          lastErrorMessage: null,
        });

        if (this.target.onScheduledReportReady && report.status !== 'UNAVAILABLE') {
          await this.target.onScheduledReportReady(report).catch(() => undefined);
        }

        await this.audit.log({
          actorUserId: null,
          action: 'REPORT_SCHEDULED_RUN',
          resourceType: 'market_report',
          resourceId: report.id,
          ipAddress: '127.0.0.1',
          outcome: 'SUCCESS',
          metadata: {
            jobKey,
            reportType: slot.reportType,
            status: report.status,
            generationMode: report.generationMode,
          },
        });

        executed.push({
          reportType: slot.reportType,
          jobKey,
          outcome: 'COMPLETED',
          reportId: report.id,
          error: null,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Scheduled report generation failed.';
        const exhausted = activeJob.attemptCount >= activeJob.maxAttempts;
        const backoffSeconds = Math.min(300, 15 * 2 ** Math.max(0, activeJob.attemptCount - 1));
        const nextRetryAt = exhausted
          ? null
          : new Date(referenceDate.getTime() + backoffSeconds * 1000).toISOString();

        await this.repository.updateScheduledReportJob(activeJob.id, {
          status: exhausted ? 'DEAD_LETTER' : 'FAILED',
          nextRetryAt,
          completedAt: exhausted ? new Date().toISOString() : null,
          lastErrorCode: 'REPORT_GENERATION_FAILED',
          lastErrorMessage: msg.slice(0, 480),
        });

        await this.audit.log({
          actorUserId: null,
          action: 'REPORT_SCHEDULED_RUN',
          resourceType: 'scheduled_report_job',
          resourceId: activeJob.id,
          ipAddress: '127.0.0.1',
          outcome: 'ERROR',
          metadata: {
            jobKey,
            reportType: slot.reportType,
            attemptCount: activeJob.attemptCount,
            exhausted,
            error: msg.slice(0, 200),
          },
        });

        executed.push({
          reportType: slot.reportType,
          jobKey,
          outcome: exhausted ? 'DEAD_LETTER' : 'FAILED_RETRY_SCHEDULED',
          reportId: null,
          error: msg,
        });
      }
    }

    return {
      istDate,
      istTimeFormatted,
      isTradingDay,
      holidayName,
      executed,
    };
  }
}
