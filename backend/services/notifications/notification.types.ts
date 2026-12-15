/**
 * @fileoverview Notification, WhatsApp Consent, Template Registry & Delivery Contracts (Phases 4–11).
 */

import type {
  AlertRuleEntity,
  ConsentAuditEntry,
  ConsentStatus,
  DeliveryStatus,
  NotificationCategory,
  NotificationChannel,
  TemplateApprovalStatus,
} from '../../models/entities';

export interface NotificationMessage {
  id: string;
  userId: string;
  title: string;
  body: string;
  severity: 'INFO' | 'WARNING' | 'ALERT';
  createdAt: string;
  readAt: string | null;
}

export interface NotificationServiceContract {
  evaluateAlertRule(rule: AlertRuleEntity, latestPriceInr: number, pctChange: number): boolean;
  dispatchInApp(
    message: Omit<NotificationMessage, 'id' | 'createdAt' | 'readAt'>,
  ): Promise<NotificationMessage>;
}

export interface WhatsAppConsentView {
  configured: boolean;
  phoneMasked: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  verificationPending: boolean;
  verificationExpiresAt: string | null;
  verificationAttemptsRemaining: number;
  consentStatus: ConsentStatus | 'NOT_ENROLLED';
  consentGiven: boolean;
  consentTimestamp: string | null;
  consentSource: string | null;
  consentVersion: string | null;
  selectedCategories: NotificationCategory[];
  optOutStatus: boolean;
  revokedAt: string | null;
  auditHistory: ConsentAuditEntry[];
}

export interface NotificationPreferencesView {
  userId: string;
  inAppEnabled: boolean;
  whatsappEnabled: boolean;
  whatsappEligible: boolean;
  whatsappBlockedReason: string | null;
  dailyMarketReports: boolean;
  preMarketReports: boolean;
  postMarketReports: boolean;
  weeklyReports: boolean;
  watchlistAlerts: boolean;
  portfolioAlerts: boolean;
  riskNotifications: boolean;
  systemNotifications: boolean;
  quietHoursIst: string | null;
  updatedAt: string;
}

export interface WhatsAppTemplateView {
  id: string;
  templateId: string;
  templateName: string;
  language: string;
  category: string;
  approvalStatus: TemplateApprovalStatus;
  approvedForDispatch: boolean;
  templateVersion: string;
  variableSchema: Record<string, unknown>;
  bodyPreview: string;
  providerTemplateRef: string | null;
  updatedAt: string;
}

export interface NotificationDeliveryView {
  id: string;
  channel: NotificationChannel;
  category: NotificationCategory;
  title: string;
  message: string;
  templateId: string | null;
  destinationMasked: string | null;
  deliveryStatus: DeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  expiresAt: string | null;
  readAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  lastErrorCategory: string | null;
  lastErrorMessage: string | null;
  createdAt: string;
}

export interface WhatsAppStatusSummary {
  providerId: string;
  providerName: string;
  providerConfigured: boolean;
  providerOperational: boolean;
  statusCode: 'READY' | 'WHATSAPP_NOT_CONFIGURED';
  statusMessage: string;
  boundaryNotice: string;
  consent: WhatsAppConsentView;
  templateSummary: {
    total: number;
    approved: number;
    configuredNotSubmitted: number;
    submitted: number;
    rejectedOrDisabled: number;
  };
}
