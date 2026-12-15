/**
 * @fileoverview Unified Phase 11 Notification Service.
 * Implements NotificationServiceContract (Phases 4–10) and integrates IN_APP inbox,
 * user notification preferences, Phase 10 portfolio alert bridge, Phase 11 daily report
 * dispatch, retry processing, and WhatsApp Business webhook reconciliation.
 */

import crypto from 'node:crypto';
import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type {
  AlertRuleEntity,
  NotificationCategory,
  NotificationChannel,
} from '../../models/entities';
import { createWhatsAppProvider } from '../../providers/whatsapp/meta-whatsapp.provider';
import type { WhatsAppProvider } from '../../providers/whatsapp/whatsapp.provider';
import type { PortfolioAlertEvaluationSummary } from '../portfolio/portfolio.intelligence.types';
import type { DailyMarketReport } from '../reports/report.types';
import {
  WhatsAppConsentService,
  type VerificationChallengeHookPayload,
} from './consent.service';
import { NotificationDeliveryService } from './delivery.service';
import { NotificationPreferencesService } from './notification-preferences.service';
import type {
  NotificationDeliveryView,
  NotificationMessage,
  NotificationServiceContract,
} from './notification.types';
import { WhatsAppTemplateService } from './template.service';
import { WhatsAppService } from './whatsapp.service';

export class NotificationService implements NotificationServiceContract {
  readonly whatsAppProvider: WhatsAppProvider;
  readonly consentService: WhatsAppConsentService;
  readonly templateService: WhatsAppTemplateService;
  readonly preferencesService: NotificationPreferencesService;
  readonly deliveryService: NotificationDeliveryService;
  readonly whatsapp: WhatsAppService;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
    options?: {
      whatsAppProvider?: WhatsAppProvider;
      onVerificationCodeIssued?: (payload: VerificationChallengeHookPayload) => void;
    },
  ) {
    this.whatsAppProvider = createWhatsAppProvider(env, options?.whatsAppProvider);
    this.consentService = new WhatsAppConsentService(
      env,
      repository,
      options?.onVerificationCodeIssued,
    );
    this.templateService = new WhatsAppTemplateService(repository);
    this.preferencesService = new NotificationPreferencesService(
      env,
      repository,
      this.consentService,
    );
    this.deliveryService = new NotificationDeliveryService(
      env,
      repository,
      this.whatsAppProvider,
      this.consentService,
      this.templateService,
    );
    this.whatsapp = new WhatsAppService(
      repository,
      this.whatsAppProvider,
      this.consentService,
      this.templateService,
      this.deliveryService,
    );
  }

  evaluateAlertRule(rule: AlertRuleEntity, latestPriceInr: number, pctChange: number): boolean {
    if (!rule.isActive) return false;
    if (rule.condition === 'ABOVE_PRICE') return latestPriceInr >= rule.thresholdValue;
    if (rule.condition === 'BELOW_PRICE') return latestPriceInr <= rule.thresholdValue;
    return Math.abs(pctChange) >= rule.thresholdValue;
  }

  async dispatchInApp(
    message: Omit<NotificationMessage, 'id' | 'createdAt' | 'readAt'>,
  ): Promise<NotificationMessage> {
    if (!this.repository.isConfigured) {
      return {
        id: crypto.randomUUID(),
        userId: message.userId,
        title: message.title,
        body: message.body,
        severity: message.severity,
        createdAt: new Date().toISOString(),
        readAt: null,
      };
    }

    const res = await this.deliveryService.dispatchInAppNotification({
      userId: message.userId,
      category: 'SYSTEM_NOTIFICATION',
      title: message.title,
      message: message.body,
      severity: message.severity,
    });

    return {
      id: res.delivery.id,
      userId: message.userId,
      title: res.delivery.title,
      body: res.delivery.message,
      severity: message.severity,
      createdAt: res.delivery.createdAt,
      readAt: res.delivery.readAt,
    };
  }

  async listUserNotifications(input: {
    userId: string;
    channel?: NotificationChannel;
    category?: NotificationCategory;
    unreadOnly?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: NotificationDeliveryView[];
    unreadCount: number;
  }> {
    if (!this.repository.isConfigured) {
      return { items: [], unreadCount: 0 };
    }
    const items = await this.repository.listUserNotificationDeliveries(input.userId, {
      channel: input.channel,
      category: input.category,
      unreadOnly: input.unreadOnly,
      limit: input.limit ?? 50,
      offset: input.offset ?? 0,
    });
    const allUnread = await this.repository.listUserNotificationDeliveries(input.userId, {
      channel: 'IN_APP',
      unreadOnly: true,
      limit: 200,
    });
    return {
      items: items.map((row) => this.deliveryService.toDeliveryView(row)),
      unreadCount: allUnread.length,
    };
  }

  async markAsRead(notificationId: string, userId: string): Promise<NotificationDeliveryView> {
    const updated = await this.repository.markNotificationRead(
      notificationId,
      userId,
      new Date().toISOString(),
    );
    if (!updated) {
      throw new HttpApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    return this.deliveryService.toDeliveryView(updated);
  }

  /**
   * Bridge for Phase 10 Portfolio Alerts: stores IN_APP alert deliveries for newly
   * triggered rules and dispatches approved WhatsApp template notifications ONLY when
   * Paid entitlement + explicit WhatsApp consent + approved template are satisfied.
   */
  async dispatchPortfolioAlertNotification(input: {
    userId: string;
    tier: 'FREE' | 'PAID';
    portfolioName: string;
    evaluation: PortfolioAlertEvaluationSummary;
  }): Promise<void> {
    if (!this.repository.isConfigured || input.evaluation.newlyTriggeredEvents.length === 0) {
      return;
    }

    const prefs = await this.preferencesService.getPreferences(input.userId, input.tier);

    for (const evt of input.evaluation.newlyTriggeredEvents) {
      if (prefs.inAppEnabled && prefs.portfolioAlerts) {
        await this.deliveryService.dispatchInAppNotification({
          userId: input.userId,
          category: 'PORTFOLIO_ALERT',
          title: `${input.portfolioName}: ${evt.title}`,
          message: `${evt.message} (Informational tracking alert only — no orders executed.)`,
          idempotencyKey: `inapp:portfolio-alert:${evt.id}`,
          severity: evt.severity === 'WARNING' ? 'WARNING' : 'INFO',
          payloadMetadata: {
            portfolioId: evt.portfolioId,
            alertRuleId: evt.ruleId,
            alertEventId: evt.id,
          },
        });
      }

      if (
        prefs.whatsappEnabled &&
        prefs.portfolioAlerts &&
        this.whatsAppProvider.isConfigured
      ) {
        try {
          await this.deliveryService.dispatchWhatsAppTemplate({
            userId: input.userId,
            tier: input.tier,
            category: 'PORTFOLIO_ALERT',
            title: `${input.portfolioName}: ${evt.title}`,
            message: evt.message,
            templateId: 'portfolio_alert_notice',
            templateVariables: [
              input.portfolioName.slice(0, 75),
              evt.alertType.slice(0, 95),
              `${evt.observedValue ?? 'N/A'} vs threshold ${evt.thresholdValue}`.slice(0, 215),
            ],
            idempotencyKey: `wa:portfolio-alert:${evt.id}`,
            payloadMetadata: {
              portfolioId: evt.portfolioId,
              alertEventId: evt.id,
            },
          });
        } catch {
          // WhatsApp failure or unapproved template must never break portfolio alert evaluation
        }
      }
    }
  }

  /**
   * Bridge for Phase 11 Scheduled Daily Market Reports: fans out IN_APP & opted-in
   * WHATSAPP report summaries when a scheduled report completes with verified data.
   */
  async dispatchDailyReportNotifications(report: DailyMarketReport): Promise<void> {
    if (!this.repository.isConfigured || report.status === 'UNAVAILABLE') return;

    const users = await this.repository.listUsers(200, 0);
    const label =
      report.reportType === 'PRE_MARKET'
        ? `Pre-Market Brief (${report.reportDateIst})`
        : report.reportType === 'WEEKLY_SUMMARY'
          ? `Weekly Market Summary (${report.reportDateIst})`
          : `Daily Post-Market Report (${report.reportDateIst})`;

    for (const user of users) {
      const prefs = await this.preferencesService.getPreferences(user.id, user.subscriptionTier);
      const reportTypeEnabled =
        report.reportType === 'PRE_MARKET'
          ? prefs.preMarketReports
          : report.reportType === 'WEEKLY_SUMMARY'
            ? prefs.weeklyReports
            : prefs.postMarketReports;

      if (prefs.inAppEnabled && prefs.dailyMarketReports && reportTypeEnabled) {
        await this.deliveryService.dispatchInAppNotification({
          userId: user.id,
          category: 'DAILY_MARKET_REPORT',
          title: report.headline,
          message: `${report.summaryText} ${report.riskAndLimitations.mandatoryDisclosure}`,
          idempotencyKey: `inapp:report:${report.scheduleKey}:${user.id}`,
          severity: report.isStale ? 'WARNING' : 'INFO',
          payloadMetadata: {
            reportId: report.id,
            reportType: report.reportType,
            scheduleKey: report.scheduleKey,
          },
        });
      }

      if (
        prefs.whatsappEnabled &&
        prefs.dailyMarketReports &&
        reportTypeEnabled &&
        this.whatsAppProvider.isConfigured
      ) {
        try {
          const niftyText = report.marketOverview.nifty50?.lastPrice
            ? `NIFTY ${report.marketOverview.nifty50.lastPrice} (${report.marketOverview.nifty50.changePercent ?? 0}%)`
            : 'Index snapshot available in app';
          const breadthText = report.marketBreadth.available
            ? `Adv ${report.marketBreadth.advancing} / Dec ${report.marketBreadth.declining} (${report.marketOverview.dataFreshness})`
            : `Freshness: ${report.marketOverview.dataFreshness}`;

          await this.deliveryService.dispatchWhatsAppTemplate({
            userId: user.id,
            tier: user.subscriptionTier,
            category: 'DAILY_MARKET_REPORT',
            title: report.headline,
            message: report.summaryText,
            templateId: 'daily_market_brief',
            templateVariables: [
              label.slice(0, 75),
              niftyText.slice(0, 235),
              breadthText.slice(0, 235),
            ],
            idempotencyKey: `wa:report:${report.scheduleKey}:${user.id}`,
            payloadMetadata: {
              reportId: report.id,
              reportType: report.reportType,
              scheduleKey: report.scheduleKey,
            },
          });
        } catch {
          // Non-fatal per user so one unapproved template or opt-out never blocks others
        }
      }
    }
  }
}
