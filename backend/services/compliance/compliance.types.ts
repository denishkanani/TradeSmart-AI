/**
 * @fileoverview Indian regulatory readiness, pre-launch compliance gate, and DPDP Act 2023 types.
 */

import type { ComponentHealthState } from '../cache/cache.interface';
import type { PrivacyConsentType } from '../../models/entities';

export type GatedFeatureCategory =
  | 'PAID_SUBSCRIPTION_CHECKOUT'
  | 'AI_RESEARCH_FEATURES'
  | 'COMMERCIAL_MARKET_DATA';

export interface ComplianceReadinessReport {
  checkedAt: string;
  gateEnabled: boolean;
  status: ComponentHealthState;
  launchReady: boolean;
  checks: {
    legalReviewCompleted: boolean;
    marketDataLicenseVerified: boolean;
    applicableRegistrationVerified: boolean;
    paymentGatewayConfigured: boolean;
    pricingConfigured: boolean;
    grievanceOfficerConfigured: boolean;
  };
  blockedFeatures: GatedFeatureCategory[];
  missingVerifications: string[];
  dataRetentionDays: number;
  grievanceOfficer: {
    configured: boolean;
    name: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
  };
  regulatoryBoundaries: {
    nonCustodialModel: string;
    sebiStatusNote: string;
    marketDataLicensingNote: string;
    rbiPaymentsNote: string;
    dpdpPrivacyNote: string;
  };
}

export interface PrivacyConsentCatalogItem {
  consentType: PrivacyConsentType;
  title: string;
  description: string;
  requiredForPaidCheckout: boolean;
  policyVersion: string;
  granted: boolean;
  grantedAt: string | null;
  withdrawnAt: string | null;
}
