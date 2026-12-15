/**
 * @fileoverview WhatsApp Channel Facade (Phase 11).
 * Exposes safe status diagnostics (WHATSAPP_NOT_CONFIGURED when absent),
 * verification challenge orchestration, explicit consent management,
 * template registry inspection, and test template dispatches.
 */

import crypto from 'node:crypto';
import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type {
  NotificationCategory,
  SubscriptionTier,
  TemplateApprovalStatus,
} from '../../models/entities';
import type { WhatsAppProvider } from '../../providers/whatsapp/whatsapp.provider';
import {
  WHATSAPP_OPT_IN_DISCLOSURE,
  type WhatsAppConsentService,
} from './consent.service';
import type { NotificationDeliveryService } from './delivery.service';
import type {
  WhatsAppConsentView,
  WhatsAppStatusSummary,
  WhatsAppTemplateView,
} from './notification.types';
import type { WhatsAppTemplateService } from './template.service';

export class WhatsAppService {
  constructor(
    private readonly repository: PersistenceRepository,
    private readonly whatsAppProvider: WhatsAppProvider,
    private readonly consentService: WhatsAppConsentService,
    private readonly templateService: WhatsAppTemplateService,
    private readonly deliveryService: NotificationDeliveryService,
  ) {}

  async getStatus(userId: string | null): Promise<WhatsAppStatusSummary> {
    const health = await this.whatsAppProvider.healthCheck();
    const consent = userId
      ? await this.consentService.getConsentView(userId)
      : this.consentService.toConsentView(null);
    const templates = await this.templateService.listTemplates();

    return {
      providerId: health.providerId,
      providerName: this.whatsAppProvider.displayName,
      providerConfigured: health.configured,
      providerOperational: health.operational,
      statusCode: health.configured ? 'READY' : 'WHATSAPP_NOT_CONFIGURED',
      statusMessage: health.message,
      boundaryNotice: WHATSAPP_OPT_IN_DISCLOSURE,
      consent,
      templateSummary: {
        total: templates.length,
        approved: templates.filter((t) => t.approvalStatus === 'APPROVED').length,
        configuredNotSubmitted: templates.filter((t) => t.approvalStatus === 'CONFIGURED').length,
        submitted: templates.filter((t) => t.approvalStatus === 'SUBMITTED').length,
        rejectedOrDisabled: templates.filter(
          (t) => t.approvalStatus === 'REJECTED' || t.approvalStatus === 'DISABLED',
        ).length,
      },
    };
  }

  requestPhoneVerification(input: {
    userId: string;
    phoneNumber: string;
    source?: string;
    ipAddress?: string;
  }) {
    return this.consentService.requestPhoneVerification(input);
  }

  verifyPhoneCode(input: {
    userId: string;
    verificationCode: string;
    source?: string;
    ipAddress?: string;
  }): Promise<WhatsAppConsentView> {
    return this.consentService.verifyPhoneCode(input);
  }

  grantOrUpdateConsent(input: {
    userId: string;
    consentAccepted: boolean;
    selectedCategories: NotificationCategory[];
    consentSource?: string;
    consentVersion?: string;
    ipAddress?: string;
  }): Promise<WhatsAppConsentView> {
    return this.consentService.grantOrUpdateExplicitConsent(input);
  }

  revokeConsent(input: {
    userId: string;
    source?: string;
    reason?: string;
    ipAddress?: string;
    deletePhoneRecord?: boolean;
  }): Promise<WhatsAppConsentView> {
    return this.consentService.revokeConsent(input);
  }

  listTemplates(): Promise<WhatsAppTemplateView[]> {
    return this.templateService.listTemplates();
  }

  upsertTemplate(input: {
    templateId: string;
    templateName: string;
    language: string;
    category: string;
    approvalStatus: TemplateApprovalStatus;
    templateVersion: string;
    variableSchema: Record<string, unknown>;
    bodyPreview: string;
    providerTemplateRef: string | null;
  }): Promise<WhatsAppTemplateView> {
    return this.templateService.upsertTemplate(input);
  }

  async sendTestNotification(input: {
    userId: string;
    tier: SubscriptionTier;
    templateId?: string;
  }) {
    if (!this.whatsAppProvider.isConfigured) {
      throw new HttpApiError(
        503,
        'WHATSAPP_NOT_CONFIGURED',
        'WhatsApp Business Cloud API credentials are not configured on the server. Test send cannot be simulated.',
      );
    }

    const templateId = input.templateId ?? 'whatsapp_optin_welcome';
    const tmpl = await this.repository.getWhatsAppTemplate(templateId, 'en');
    const consent = await this.consentService.getConsentView(input.userId);
    const categoriesLabel =
      consent.selectedCategories.length > 0
        ? consent.selectedCategories.join(', ')
        : 'DAILY_MARKET_REPORT';

    const variables =
      templateId === 'daily_market_brief'
        ? [
            'Test IST Market Brief',
            'NIFTY 50 & SENSEX informational connectivity check',
            'Verified feed diagnostic — not investment advice',
          ]
        : templateId === 'risk_threshold_notice'
          ? ['NIFTY 50', 'Test volatility & drawdown observation']
          : templateId === 'portfolio_alert_notice'
            ? ['Manual Portfolio', 'Test Threshold', 'Diagnostic alert check']
            : ['TradeSmart Subscriber', categoriesLabel];

    return this.deliveryService.dispatchWhatsAppTemplate({
      userId: input.userId,
      tier: input.tier,
      category: 'SYSTEM_NOTIFICATION',
      title: `WhatsApp Test (${tmpl?.templateName ?? templateId})`,
      message: 'TradeSmart AI informational WhatsApp connectivity check.',
      templateId,
      templateVariables: variables,
      idempotencyKey: `wa-test:${input.userId}:${crypto.randomUUID()}`,
    });
  }
}
