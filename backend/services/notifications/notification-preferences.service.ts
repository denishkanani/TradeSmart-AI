/**
 * @fileoverview User Notification Channel & Category Preferences Service (Phase 11).
 * Strictly enforces separation between Paid subscription entitlement and explicit WhatsApp opt-in consent:
 * upgrading to Paid never automatically enables `whatsappEnabled`.
 */

import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type {
  NotificationPreferencesEntity,
  SubscriptionTier,
} from '../../models/entities';
import { AuditLogger } from '../audit/audit.logger';
import { EntitlementService } from '../subscription/entitlement.service';
import type { WhatsAppConsentService } from './consent.service';
import type { NotificationPreferencesView } from './notification.types';

export interface NotificationPreferencesPatch {
  inAppEnabled?: boolean;
  whatsappEnabled?: boolean;
  dailyMarketReports?: boolean;
  preMarketReports?: boolean;
  postMarketReports?: boolean;
  weeklyReports?: boolean;
  watchlistAlerts?: boolean;
  portfolioAlerts?: boolean;
  riskNotifications?: boolean;
  systemNotifications?: boolean;
  quietHoursIst?: string | null;
}

export class NotificationPreferencesService {
  private readonly entitlements: EntitlementService;
  private readonly audit: AuditLogger;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
    private readonly consentService: WhatsAppConsentService,
  ) {
    this.entitlements = new EntitlementService(env);
    this.audit = new AuditLogger(repository);
  }

  private async evaluateWhatsAppEligibility(
    userId: string,
    tier: SubscriptionTier,
  ): Promise<{ eligible: boolean; blockedReason: string | null }> {
    if (!this.entitlements.hasFeatureAccess(tier, 'whatsappNotifications')) {
      return {
        eligible: false,
        blockedReason: 'WhatsApp notifications require a PAID subscription tier.',
      };
    }

    const consent = await this.consentService.getConsentRecord(userId);
    if (!consent || !consent.phoneVerified) {
      return {
        eligible: false,
        blockedReason: 'Verify your WhatsApp phone number before enabling WhatsApp alerts.',
      };
    }

    if (consent.optOutStatus || !consent.consentGiven || consent.consentStatus !== 'OPTED_IN') {
      return {
        eligible: false,
        blockedReason: 'Explicit WhatsApp messaging consent (opt-in) is required separately from Paid tier.',
      };
    }

    return { eligible: true, blockedReason: null };
  }

  private toView(
    userId: string,
    entity: NotificationPreferencesEntity | null,
    eligibility: { eligible: boolean; blockedReason: string | null },
  ): NotificationPreferencesView {
    const nowIso = new Date().toISOString();
    return {
      userId,
      inAppEnabled: entity?.inAppEnabled ?? true,
      // Strict invariant: WhatsApp never active unless opted in and paid-eligible
      whatsappEnabled: Boolean(entity?.whatsappEnabled && eligibility.eligible),
      whatsappEligible: eligibility.eligible,
      whatsappBlockedReason: eligibility.blockedReason,
      dailyMarketReports: entity?.dailyMarketReports ?? true,
      preMarketReports: entity?.preMarketReports ?? false,
      postMarketReports: entity?.postMarketReports ?? true,
      weeklyReports: entity?.weeklyReports ?? true,
      watchlistAlerts: entity?.watchlistAlerts ?? true,
      portfolioAlerts: entity?.portfolioAlerts ?? true,
      riskNotifications: entity?.riskNotifications ?? true,
      systemNotifications: entity?.systemNotifications ?? true,
      quietHoursIst: entity?.quietHoursIst ?? null,
      updatedAt: entity?.updatedAt ?? nowIso,
    };
  }

  async getPreferences(userId: string, tier: SubscriptionTier): Promise<NotificationPreferencesView> {
    const entity = this.repository.isConfigured
      ? await this.repository.getNotificationPreferences(userId)
      : null;
    const eligibility = await this.evaluateWhatsAppEligibility(userId, tier);
    return this.toView(userId, entity, eligibility);
  }

  async updatePreferences(
    userId: string,
    tier: SubscriptionTier,
    patch: NotificationPreferencesPatch,
    ipAddress = '127.0.0.1',
  ): Promise<NotificationPreferencesView> {
    const eligibility = await this.evaluateWhatsAppEligibility(userId, tier);

    if (patch.whatsappEnabled === true && !eligibility.eligible) {
      const code = !this.entitlements.hasFeatureAccess(tier, 'whatsappNotifications')
        ? 'SUBSCRIPTION_TIER_RESTRICTED'
        : 'WHATSAPP_CONSENT_REQUIRED';
      throw new HttpApiError(
        403,
        code,
        eligibility.blockedReason ?? 'WhatsApp notifications require both a Paid tier and explicit opt-in consent.',
      );
    }

    const saved = await this.repository.upsertNotificationPreferences(userId, patch);
    await this.audit.log({
      actorUserId: userId,
      action: 'NOTIFICATION_PREFERENCES_UPDATED',
      resourceType: 'notification_preferences',
      resourceId: saved.id,
      ipAddress,
      outcome: 'SUCCESS',
      metadata: {
        inAppEnabled: saved.inAppEnabled,
        whatsappEnabled: saved.whatsappEnabled,
      },
    });

    return this.toView(userId, saved, eligibility);
  }
}
