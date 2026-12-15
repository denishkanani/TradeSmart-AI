/**
 * @fileoverview Regulatory compliance gate, DPDP privacy consent manager, personal data export,
 * and transactional account erasure service.
 */

import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type { PrivacyConsentEntity, PrivacyConsentType } from '../../models/entities';
import type {
  ComplianceReadinessReport,
  GatedFeatureCategory,
  PrivacyConsentCatalogItem,
} from './compliance.types';

const CONSENT_CATALOG: Array<{
  consentType: PrivacyConsentType;
  title: string;
  description: string;
  requiredForPaidCheckout: boolean;
  policyVersion: string;
}> = [
  {
    consentType: 'TERMS_OF_SERVICE',
    title: 'Platform Terms of Service',
    description:
      'Governs use of TradeSmart AI NSE/BSE market intelligence tools as a non-custodial software platform.',
    requiredForPaidCheckout: true,
    policyVersion: '2026-12',
  },
  {
    consentType: 'PRIVACY_POLICY',
    title: 'DPDP Privacy Notice & Data Processing Consent',
    description:
      'Authorizes processing of account, watchlist, manual portfolio, and billing metadata under the DPDP Act, 2023 & DPDP Rules, 2025.',
    requiredForPaidCheckout: true,
    policyVersion: '2026-12',
  },
  {
    consentType: 'SUBSCRIPTION_BILLING_TERMS',
    title: 'SaaS Subscription Billing & Cancellation Terms',
    description:
      'Confirms subscription fees cover software access only (never brokerage or investment custody) and describes renewal/cancellation rights.',
    requiredForPaidCheckout: true,
    policyVersion: '2026-12',
  },
  {
    consentType: 'MARKET_INTELLIGENCE_DISCLAIMER',
    title: 'Market Intelligence & SEBI Risk Disclosure Acknowledgement',
    description:
      'Acknowledges that insights and AI summaries are educational/informational only and do not guarantee returns or substitute registered advice.',
    requiredForPaidCheckout: false,
    policyVersion: '2026-12',
  },
  {
    consentType: 'WHATSAPP_ALERTS',
    title: 'WhatsApp Market Alert Delivery Consent',
    description:
      'Explicit opt-in for receiving threshold and report alerts via verified WhatsApp Cloud delivery.',
    requiredForPaidCheckout: false,
    policyVersion: '2026-12',
  },
];

export class ComplianceService {
  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
  ) {}

  evaluateReadiness(): ComplianceReadinessReport {
    const {
      gateEnabled,
      legalReviewCompleted,
      marketDataLicenseVerified,
      applicableRegistrationVerified,
      dataRetentionDays,
      grievanceOfficer,
    } = this.env.compliance;

    const pricingConfigured =
      this.env.subscription.paidMonthlyPriceInr !== null ||
      this.env.subscription.paidAnnualPriceInr !== null;
    const paymentGatewayConfigured = this.env.subscription.paymentGatewayConfigured;
    const grievanceOfficerConfigured = Boolean(grievanceOfficer.name && grievanceOfficer.email);

    const missingVerifications: string[] = [];
    if (!legalReviewCompleted) missingVerifications.push('LEGAL_REVIEW_COMPLETED');
    if (!marketDataLicenseVerified) missingVerifications.push('MARKET_DATA_LICENSE_VERIFIED');
    if (!applicableRegistrationVerified) missingVerifications.push('APPLICABLE_REGISTRATION_VERIFIED');

    const blockedFeatures: GatedFeatureCategory[] = [];
    if (gateEnabled) {
      if (!legalReviewCompleted || !applicableRegistrationVerified || !marketDataLicenseVerified) {
        blockedFeatures.push('PAID_SUBSCRIPTION_CHECKOUT');
      }
      if (!legalReviewCompleted || !applicableRegistrationVerified) {
        blockedFeatures.push('AI_RESEARCH_FEATURES');
      }
      if (!marketDataLicenseVerified) {
        blockedFeatures.push('COMMERCIAL_MARKET_DATA');
      }
    }

    const launchReady = missingVerifications.length === 0;
    const status = gateEnabled && blockedFeatures.length > 0 ? 'Unavailable' : launchReady ? 'Operational' : 'Degraded';

    return {
      checkedAt: new Date().toISOString(),
      gateEnabled,
      status,
      launchReady,
      checks: {
        legalReviewCompleted,
        marketDataLicenseVerified,
        applicableRegistrationVerified,
        paymentGatewayConfigured,
        pricingConfigured,
        grievanceOfficerConfigured,
      },
      blockedFeatures,
      missingVerifications,
      dataRetentionDays,
      grievanceOfficer: {
        configured: grievanceOfficerConfigured,
        name: grievanceOfficer.name,
        email: grievanceOfficer.email,
        phone: grievanceOfficer.phone,
        address: grievanceOfficer.address,
      },
      regulatoryBoundaries: {
        nonCustodialModel:
          'Strict software-only intelligence & manual portfolio tracking. No investment deposits, wallets, or trade execution.',
        sebiStatusNote: applicableRegistrationVerified
          ? 'Applicable SEBI regulatory review/registration verification flag marked complete by deployment operator.'
          : 'No SEBI Investment Adviser (IA) or Research Analyst (RA) registration is claimed. Legal counsel review required before commercial advisory/research rollout.',
        marketDataLicensingNote: marketDataLicenseVerified
          ? 'Commercial NSE/BSE market data license verification flag marked complete.'
          : 'Commercial redistribution of NSE/BSE live/delayed feeds requires an executed exchange or authorized vendor redistribution agreement.',
        rbiPaymentsNote:
          'Subscription payments are processed via PCI-compliant Indian gateways (Razorpay/Cashfree) in INR only without storing raw card data; recurring e-mandates must comply with RBI AFA and pre-debit rules.',
        dpdpPrivacyNote:
          'Supports DPDP Act, 2023 & DPDP Rules, 2025 consent tracking, personal data export, account deletion, and configurable retention policies.',
      },
    };
  }

  assertFeatureGateAllowed(feature: GatedFeatureCategory): void {
    if (!this.env.compliance.gateEnabled) {
      return;
    }
    const report = this.evaluateReadiness();
    if (report.blockedFeatures.includes(feature)) {
      throw new HttpApiError(
        403,
        'COMPLIANCE_GATE_BLOCKED',
        `Feature "${feature}" is blocked by the Pre-Launch Regulatory Compliance Gate until required verifications (${report.missingVerifications.join(', ')}) are completed.`,
        {
          blockedFeature: feature,
          missingVerifications: report.missingVerifications,
        },
      );
    }
  }

  async getUserPrivacyConsents(userId: string): Promise<PrivacyConsentCatalogItem[]> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'Database not configured.');
    }
    const stored = await this.repository.listUserPrivacyConsents(userId);
    const byType = new Map(stored.map((c) => [c.consentType, c]));

    return CONSENT_CATALOG.map((item) => {
      const existing = byType.get(item.consentType);
      return {
        consentType: item.consentType,
        title: item.title,
        description: item.description,
        requiredForPaidCheckout: item.requiredForPaidCheckout,
        policyVersion: existing?.consentVersion ?? item.policyVersion,
        granted: existing?.granted ?? false,
        grantedAt: existing?.grantedAt ?? null,
        withdrawnAt: existing?.revokedAt ?? null,
      };
    });
  }

  async updateUserPrivacyConsents(params: {
    userId: string;
    consents: Array<{ consentType: PrivacyConsentType; granted: boolean; policyVersion?: string }>;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<PrivacyConsentEntity[]> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'Database not configured.');
    }

    const results: PrivacyConsentEntity[] = [];
    for (const item of params.consents) {
      const catalogEntry = CONSENT_CATALOG.find((c) => c.consentType === item.consentType);
      const saved = await this.repository.upsertPrivacyConsent({
        userId: params.userId,
        consentType: item.consentType,
        consentVersion: item.policyVersion ?? catalogEntry?.policyVersion ?? '2026-12',
        granted: item.granted,
        source: 'USER_PRIVACY_CONTROLS',
        ipAddress: params.ipAddress ?? 'unknown',
      });
      results.push(saved);
    }

    await this.repository.createAuditLog({
      actorUserId: params.userId,
      action: 'USER_PRIVACY_CONSENTS_UPDATED',
      resourceType: 'privacy_consent',
      resourceId: params.userId,
      ipAddress: params.ipAddress ?? 'unknown',
      outcome: 'SUCCESS',
      metadata: {
        updatedTypes: params.consents.map((c) => ({ type: c.consentType, granted: c.granted })),
      },
    });

    return results;
  }

  async exportUserPersonalData(userId: string, ipAddress?: string | null) {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'Database not configured.');
    }
    const user = await this.repository.findUserById(userId);
    if (!user) {
      throw new HttpApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }

    const [
      subscription,
      watchlists,
      portfolios,
      privacyConsents,
      payments,
      invoices,
      whatsappConsent,
      notificationPrefs,
    ] = await Promise.all([
      this.repository.getSubscriptionByUserId(userId),
      this.repository.listUserWatchlists(userId),
      this.repository.listUserPortfolios(userId),
      this.repository.listUserPrivacyConsents(userId),
      this.repository.listUserSubscriptionPayments(userId, 100),
      this.repository.listUserSubscriptionInvoices(userId, 100),
      this.repository.getWhatsAppConsentByUserId(userId),
      this.repository.getNotificationPreferences(userId),
    ]);

    const portfoliosWithDetails = await Promise.all(
      portfolios.map(async (pf) => ({
        ...pf,
        holdings: await this.repository.listPortfolioHoldings(pf.id),
        transactions: await this.repository.listPortfolioTransactions(pf.id),
      })),
    );

    await this.repository.createAuditLog({
      actorUserId: userId,
      action: 'USER_PERSONAL_DATA_EXPORTED',
      resourceType: 'user_data_export',
      resourceId: userId,
      ipAddress: ipAddress ?? 'unknown',
      outcome: 'SUCCESS',
      metadata: { format: 'json', retentionPolicyDays: this.env.compliance.dataRetentionDays },
    });

    return {
      exportedAt: new Date().toISOString(),
      framework: 'DPDP Act, 2023 & DPDP Rules, 2025 (Data Principal Access Export)',
      retentionPolicyDays: this.env.compliance.dataRetentionDays,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        emailVerified: user.emailVerifiedAt !== null,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      subscription,
      consents: privacyConsents,
      notificationPreferences: notificationPrefs,
      whatsappConsent: whatsappConsent
        ? {
            id: whatsappConsent.id,
            phoneMasked: whatsappConsent.phoneMasked,
            status: whatsappConsent.consentStatus,
            optedInAt: whatsappConsent.consentTimestamp,
            optedOutAt: whatsappConsent.revokedAt,
          }
        : null,
      watchlists,
      portfolios: portfoliosWithDetails,
      subscriptionPayments: payments,
      subscriptionInvoices: invoices,
    };
  }

  async deleteUserAccount(params: {
    userId: string;
    ipAddress?: string | null;
    reason?: string;
  }): Promise<{ deleted: boolean; deletedAt: string }> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'Database not configured.');
    }

    const user = await this.repository.findUserById(params.userId);
    if (!user) {
      throw new HttpApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }

    const deletedAt = new Date().toISOString();
    await this.repository.createAuditLog({
      actorUserId: null,
      action: 'USER_ACCOUNT_ERASURE_EXECUTED',
      resourceType: 'user_account',
      resourceId: params.userId,
      ipAddress: params.ipAddress ?? 'unknown',
      outcome: 'SUCCESS',
      metadata: {
        reason: params.reason ?? 'User initiated DPDP account erasure request.',
        erasedAt: deletedAt,
        previousRole: user.role,
      },
    });

    const deleted = await this.repository.deleteUserAccountData(params.userId);
    if (!deleted) {
      throw new HttpApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }

    return { deleted: true, deletedAt };
  }
}
