/**
 * @fileoverview Strict request validation schemas for Phase 11 Notifications,
 * Explicit WhatsApp Consent, Template Registry, and Webhook endpoints.
 */

import { HttpApiError } from '../middleware/errorHandler';
import type {
  NotificationCategory,
  NotificationChannel,
  TemplateApprovalStatus,
} from '../models/entities';
import type { NotificationPreferencesPatch } from '../services/notifications/notification-preferences.service';

const VALID_CHANNELS = new Set<NotificationChannel>(['IN_APP', 'WHATSAPP']);
const VALID_CATEGORIES = new Set<NotificationCategory>([
  'DAILY_MARKET_REPORT',
  'WATCHLIST_ALERT',
  'PORTFOLIO_ALERT',
  'RISK_NOTIFICATION',
  'SYSTEM_NOTIFICATION',
]);
const VALID_TEMPLATE_STATUSES = new Set<TemplateApprovalStatus>([
  'CONFIGURED',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'DISABLED',
]);

const PROHIBITED_PAYLOAD_KEYS = new Set([
  'brokeragePassword',
  'netbankingPassword',
  'otp',
  'mpin',
  'cvv',
  'pin',
  'cardNumber',
  'orderExecution',
  'tradeOrder',
]);

function assertSafeObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const obj = body as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (PROHIBITED_PAYLOAD_KEYS.has(key)) {
      throw new HttpApiError(
        400,
        'NON_CUSTODIAL_POLICY_VIOLATION',
        `Field "${key}" is prohibited. TradeSmart AI never collects brokerage credentials, banking OTPs, or payment details.`,
      );
    }
  }
  return obj;
}

export function parseNotificationsListQuery(query: Record<string, unknown>): {
  channel?: NotificationChannel;
  category?: NotificationCategory;
  unreadOnly: boolean;
  limit: number;
  offset: number;
} {
  let channel: NotificationChannel | undefined;
  if (typeof query.channel === 'string' && query.channel.trim()) {
    const c = query.channel.trim().toUpperCase() as NotificationChannel;
    if (!VALID_CHANNELS.has(c)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'channel must be IN_APP or WHATSAPP.');
    }
    channel = c;
  }

  let category: NotificationCategory | undefined;
  if (typeof query.category === 'string' && query.category.trim()) {
    const cat = query.category.trim().toUpperCase() as NotificationCategory;
    if (!VALID_CATEGORIES.has(cat)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'Invalid notification category.');
    }
    category = cat;
  }

  const unreadOnly = query.unreadOnly === 'true' || query.unreadOnly === '1';
  const limit = query.limit !== undefined ? Number(query.limit) : 50;
  const offset = query.offset !== undefined ? Number(query.offset) : 0;

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'limit must be an integer between 1 and 100.');
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > 5000) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'offset must be an integer between 0 and 5000.');
  }

  return { channel, category, unreadOnly, limit, offset };
}

export function parseNotificationPreferencesPatch(body: unknown): NotificationPreferencesPatch {
  const obj = assertSafeObject(body);
  const booleanKeys: Array<keyof Omit<NotificationPreferencesPatch, 'quietHoursIst'>> = [
    'inAppEnabled',
    'whatsappEnabled',
    'dailyMarketReports',
    'preMarketReports',
    'postMarketReports',
    'weeklyReports',
    'watchlistAlerts',
    'portfolioAlerts',
    'riskNotifications',
    'systemNotifications',
  ];

  const patch: NotificationPreferencesPatch = {};
  for (const key of booleanKeys) {
    if (obj[key] !== undefined) {
      if (typeof obj[key] !== 'boolean') {
        throw new HttpApiError(400, 'VALIDATION_ERROR', `${key} must be a boolean.`);
      }
      patch[key] = obj[key] as boolean;
    }
  }

  if (obj.quietHoursIst !== undefined) {
    if (obj.quietHoursIst === null || obj.quietHoursIst === '') {
      patch.quietHoursIst = null;
    } else if (typeof obj.quietHoursIst === 'string') {
      const trimmed = obj.quietHoursIst.trim();
      if (!/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(trimmed)) {
        throw new HttpApiError(
          400,
          'VALIDATION_ERROR',
          'quietHoursIst must use HH:MM-HH:MM IST format (e.g. 22:00-07:00).',
        );
      }
      patch.quietHoursIst = trimmed;
    } else {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'quietHoursIst must be a string or null.');
    }
  }

  if (Object.keys(patch).length === 0) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'Provide at least one notification preference field to update.',
    );
  }

  return patch;
}

export function parseWhatsAppVerifyBody(body: unknown):
  | { action: 'REQUEST_CODE'; phoneNumber: string; source?: string }
  | { action: 'CONFIRM_CODE'; verificationCode: string; source?: string } {
  const obj = assertSafeObject(body);
  const source = typeof obj.source === 'string' ? obj.source.trim().slice(0, 60) : undefined;

  if (typeof obj.verificationCode === 'string' && obj.verificationCode.trim().length > 0) {
    const code = obj.verificationCode.trim();
    if (!/^\d{6}$/.test(code)) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'verificationCode must be a 6-digit numeric code.',
      );
    }
    return { action: 'CONFIRM_CODE', verificationCode: code, source };
  }

  if (typeof obj.phoneNumber === 'string' && obj.phoneNumber.trim().length > 0) {
    return { action: 'REQUEST_CODE', phoneNumber: obj.phoneNumber.trim(), source };
  }

  throw new HttpApiError(
    400,
    'VALIDATION_ERROR',
    'Provide phoneNumber to request a verification challenge or verificationCode to confirm ownership.',
  );
}

export function parseWhatsAppConsentBody(body: unknown): {
  consentAccepted: boolean;
  selectedCategories: NotificationCategory[];
  consentSource?: string;
  consentVersion?: string;
} {
  const obj = assertSafeObject(body);

  if (typeof obj.consentAccepted !== 'boolean') {
    throw new HttpApiError(
      400,
      'EXPLICIT_CONSENT_REQUIRED',
      'consentAccepted must be explicitly provided as a boolean.',
    );
  }

  if (!Array.isArray(obj.selectedCategories)) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'selectedCategories must be an array of notification categories.',
    );
  }

  const parsedCategories: NotificationCategory[] = [];
  for (const item of obj.selectedCategories) {
    if (typeof item !== 'string') {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'selectedCategories items must be strings.');
    }
    const norm = item.trim().toUpperCase() as NotificationCategory;
    if (!VALID_CATEGORIES.has(norm)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', `Unsupported category "${item}".`);
    }
    parsedCategories.push(norm);
  }

  return {
    consentAccepted: obj.consentAccepted,
    selectedCategories: parsedCategories,
    consentSource:
      typeof obj.consentSource === 'string' ? obj.consentSource.trim().slice(0, 80) : undefined,
    consentVersion:
      typeof obj.consentVersion === 'string' ? obj.consentVersion.trim().slice(0, 40) : undefined,
  };
}

export function parseTemplateUpsertBody(body: unknown): {
  templateId: string;
  templateName: string;
  language: string;
  category: string;
  approvalStatus: TemplateApprovalStatus;
  templateVersion: string;
  variableSchema: Record<string, unknown>;
  bodyPreview: string;
  providerTemplateRef: string | null;
} {
  const obj = assertSafeObject(body);
  const templateId = typeof obj.templateId === 'string' ? obj.templateId.trim() : '';
  const templateName = typeof obj.templateName === 'string' ? obj.templateName.trim() : '';
  const language = typeof obj.language === 'string' && obj.language.trim() ? obj.language.trim() : 'en';
  const category = typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim().toUpperCase() : 'UTILITY';
  const approvalStatus =
    typeof obj.approvalStatus === 'string'
      ? (obj.approvalStatus.trim().toUpperCase() as TemplateApprovalStatus)
      : 'CONFIGURED';
  const templateVersion =
    typeof obj.templateVersion === 'string' && obj.templateVersion.trim()
      ? obj.templateVersion.trim()
      : '1.0.0';
  const bodyPreview = typeof obj.bodyPreview === 'string' ? obj.bodyPreview.trim() : '';

  if (!templateId || !templateName || !bodyPreview) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'templateId, templateName, and bodyPreview are required.',
    );
  }
  if (!VALID_TEMPLATE_STATUSES.has(approvalStatus)) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Invalid template approvalStatus.');
  }

  const variableSchema =
    obj.variableSchema && typeof obj.variableSchema === 'object' && !Array.isArray(obj.variableSchema)
      ? (obj.variableSchema as Record<string, unknown>)
      : { parameters: [] };

  const providerTemplateRef =
    typeof obj.providerTemplateRef === 'string' && obj.providerTemplateRef.trim()
      ? obj.providerTemplateRef.trim()
      : null;

  return {
    templateId,
    templateName,
    language,
    category,
    approvalStatus,
    templateVersion,
    variableSchema,
    bodyPreview,
    providerTemplateRef,
  };
}
