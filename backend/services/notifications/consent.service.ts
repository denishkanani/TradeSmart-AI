/**
 * @fileoverview Explicit WhatsApp Consent, Phone Normalization, Encryption,
 * Salted Verification Challenges, and Audit History Service (Phase 11).
 *
 * Security & Compliance guarantees:
 * - Normalizes phone numbers strictly to E.164.
 * - Never stores plaintext phone numbers or verification codes.
 * - Uses AES-256-GCM encryption at rest and keyed HMAC-SHA256 for lookups.
 * - Never preselects consent; requires explicit user opt-in + verified phone.
 * - Supports instant revocation, inbound STOP opt-out, and complete record deletion.
 */

import crypto from 'node:crypto';
import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type {
  ConsentAuditEntry,
  NotificationCategory,
  WhatsAppConsentEntity,
} from '../../models/entities';
import { AuditLogger } from '../audit/audit.logger';
import type { WhatsAppConsentView } from './notification.types';

export const CURRENT_WHATSAPP_CONSENT_VERSION = '2026-03.v1';
export const MAX_VERIFICATION_ATTEMPTS = 5;
export const VERIFICATION_CODE_TTL_MS = 15 * 60 * 1000;

export const WHATSAPP_OPT_IN_DISCLOSURE =
  'TradeSmart AI WhatsApp notifications are strictly informational research summaries and portfolio alert notices. TradeSmart AI never executes trades, requests brokerage/banking credentials, or guarantees investment returns. Reply STOP anytime to opt out.';

export function normalizePhoneToE164(rawInput: string): string {
  const cleaned = rawInput.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) {
    throw new HttpApiError(400, 'INVALID_PHONE_NUMBER', 'Phone number is required.');
  }

  let e164: string;
  if (cleaned.startsWith('+')) {
    e164 = `+${cleaned.slice(1).replace(/\D/g, '')}`;
  } else if (/^[6-9]\d{9}$/.test(cleaned)) {
    // Convenience normalization for standard 10-digit Indian mobile numbers
    e164 = `+91${cleaned}`;
  } else if (/^91[6-9]\d{9}$/.test(cleaned)) {
    e164 = `+${cleaned}`;
  } else {
    throw new HttpApiError(
      400,
      'INVALID_PHONE_NUMBER',
      'Provide a valid E.164 phone number (e.g. +919876543210) or 10-digit Indian mobile number.',
    );
  }

  if (!/^\+[1-9]\d{7,14}$/.test(e164)) {
    throw new HttpApiError(
      400,
      'INVALID_PHONE_NUMBER',
      'Phone number must conform to E.164 format (+countryCode and 8 to 15 digits).',
    );
  }

  return e164;
}

export function maskPhoneNumber(e164: string): string {
  const digits = e164.replace(/^\+/, '');
  if (digits.length <= 4) return '+••••';
  const prefix = e164.startsWith('+91') && digits.length >= 12 ? '+91' : `+${digits.slice(0, 2)}`;
  const last4 = digits.slice(-4);
  const maskedCount = Math.max(4, e164.length - prefix.length - last4.length);
  return `${prefix}${'•'.repeat(maskedCount)}${last4}`;
}

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export function hashPhoneNumber(e164: string, pepper: string): string {
  return crypto.createHmac('sha256', pepper).update(e164, 'utf8').digest('hex');
}

export function encryptPhoneNumber(e164: string, keySecret: string): string {
  const key = deriveAesKey(keySecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(e164, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptPhoneNumber(cipherPayload: string, keySecret: string): string {
  const parts = cipherPayload.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted phone payload.');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = deriveAesKey(keySecret);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function hashVerificationCode(
  userId: string,
  phoneHash: string,
  code: string,
  pepper: string,
): string {
  return crypto
    .createHmac('sha256', pepper)
    .update(`${userId}:${phoneHash}:${code}`, 'utf8')
    .digest('hex');
}

export interface VerificationChallengeHookPayload {
  userId: string;
  phoneMasked: string;
  code: string;
  expiresAt: string;
}

export class WhatsAppConsentService {
  private readonly audit: AuditLogger;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
    private readonly onVerificationCodeIssued?: (payload: VerificationChallengeHookPayload) => void,
  ) {
    this.audit = new AuditLogger(repository);
  }

  toConsentView(entity: WhatsAppConsentEntity | null): WhatsAppConsentView {
    if (!entity) {
      return {
        configured: false,
        phoneMasked: null,
        phoneVerified: false,
        phoneVerifiedAt: null,
        verificationPending: false,
        verificationExpiresAt: null,
        verificationAttemptsRemaining: MAX_VERIFICATION_ATTEMPTS,
        consentStatus: 'NOT_ENROLLED',
        consentGiven: false,
        consentTimestamp: null,
        consentSource: null,
        consentVersion: null,
        selectedCategories: [],
        optOutStatus: false,
        revokedAt: null,
        auditHistory: [],
      };
    }

    return {
      configured: true,
      phoneMasked: entity.phoneMasked,
      phoneVerified: entity.phoneVerified,
      phoneVerifiedAt: entity.phoneVerifiedAt,
      verificationPending: Boolean(entity.verificationCodeHash && !entity.phoneVerified),
      verificationExpiresAt: entity.verificationExpiresAt,
      verificationAttemptsRemaining: Math.max(
        0,
        MAX_VERIFICATION_ATTEMPTS - entity.verificationAttempts,
      ),
      consentStatus: entity.consentStatus,
      consentGiven: entity.consentGiven,
      consentTimestamp: entity.consentTimestamp,
      consentSource: entity.consentSource,
      consentVersion: entity.consentVersion,
      selectedCategories: [...entity.selectedCategories],
      optOutStatus: entity.optOutStatus,
      revokedAt: entity.revokedAt,
      auditHistory: [...entity.auditHistory],
    };
  }

  async getConsentRecord(userId: string): Promise<WhatsAppConsentEntity | null> {
    if (!this.repository.isConfigured) return null;
    return this.repository.getWhatsAppConsentByUserId(userId);
  }

  async getConsentView(userId: string): Promise<WhatsAppConsentView> {
    const entity = await this.getConsentRecord(userId);
    return this.toConsentView(entity);
  }

  async requestPhoneVerification(input: {
    userId: string;
    phoneNumber: string;
    source?: string;
    ipAddress?: string;
    now?: Date;
  }): Promise<{
    consent: WhatsAppConsentView;
    challengeIssued: boolean;
    expiresAt: string;
    message: string;
  }> {
    const now = input.now ?? new Date();
    const e164 = normalizePhoneToE164(input.phoneNumber);
    const phoneMasked = maskPhoneNumber(e164);
    const phoneHash = hashPhoneNumber(e164, this.env.whatsapp.phoneHashPepper);
    const phoneEncrypted = encryptPhoneNumber(e164, this.env.whatsapp.phoneEncryptionKey);
    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = hashVerificationCode(
      input.userId,
      phoneHash,
      code,
      this.env.whatsapp.phoneHashPepper,
    );
    const expiresAt = new Date(now.getTime() + VERIFICATION_CODE_TTL_MS).toISOString();

    const existing = await this.repository.getWhatsAppConsentByUserId(input.userId);
    const auditEntry: ConsentAuditEntry = {
      action: 'PHONE_SUBMITTED',
      timestamp: now.toISOString(),
      source: input.source ?? 'WEB_SETTINGS',
      consentVersion: CURRENT_WHATSAPP_CONSENT_VERSION,
      categories: [],
      note: `Verification challenge issued for ${phoneMasked}. Explicit opt-in still required after verification.`,
    };

    const saved = await this.repository.upsertWhatsAppConsent({
      userId: input.userId,
      phoneHash,
      phoneEncrypted,
      phoneMasked,
      phoneVerified: false,
      verificationCodeHash: codeHash,
      verificationExpiresAt: expiresAt,
      verificationAttempts: 0,
      phoneVerifiedAt: null,
      consentStatus: 'PENDING_VERIFICATION',
      consentGiven: false,
      consentTimestamp: null,
      consentSource: input.source ?? 'WEB_SETTINGS',
      consentVersion: CURRENT_WHATSAPP_CONSENT_VERSION,
      selectedCategories: [],
      optOutStatus: existing?.optOutStatus ?? false,
      revokedAt: existing?.revokedAt ?? null,
      auditHistory: [...(existing?.auditHistory ?? []), auditEntry].slice(-25),
    });

    if (this.onVerificationCodeIssued) {
      this.onVerificationCodeIssued({
        userId: input.userId,
        phoneMasked,
        code,
        expiresAt,
      });
    }

    await this.audit.log({
      actorUserId: input.userId,
      action: 'WHATSAPP_PHONE_VERIFICATION_REQUESTED',
      resourceType: 'whatsapp_consent',
      resourceId: saved.id,
      ipAddress: input.ipAddress ?? '127.0.0.1',
      outcome: 'SUCCESS',
      metadata: {
        phoneMasked,
        expiresAt,
      },
    });

    return {
      consent: this.toConsentView(saved),
      challengeIssued: true,
      expiresAt,
      message: `Phone number ${phoneMasked} saved in encrypted form and verification challenge generated (valid for 15 minutes).`,
    };
  }

  async verifyPhoneCode(input: {
    userId: string;
    verificationCode: string;
    source?: string;
    ipAddress?: string;
    now?: Date;
  }): Promise<WhatsAppConsentView> {
    const now = input.now ?? new Date();
    const record = await this.repository.getWhatsAppConsentByUserId(input.userId);
    if (!record) {
      throw new HttpApiError(
        404,
        'WHATSAPP_PHONE_NOT_REGISTERED',
        'Register a phone number before verifying.',
      );
    }

    if (record.phoneVerified) {
      return this.toConsentView(record);
    }

    if (!record.verificationCodeHash || !record.verificationExpiresAt) {
      throw new HttpApiError(
        400,
        'VERIFICATION_CHALLENGE_MISSING',
        'No active verification challenge exists. Request a new verification code.',
      );
    }

    if (record.verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
      throw new HttpApiError(
        429,
        'VERIFICATION_ATTEMPTS_EXCEEDED',
        'Maximum verification attempts reached. Request a new verification challenge.',
      );
    }

    if (Date.parse(record.verificationExpiresAt) < now.getTime()) {
      throw new HttpApiError(
        400,
        'VERIFICATION_CODE_EXPIRED',
        'Verification code has expired. Request a new verification challenge.',
      );
    }

    const candidate = input.verificationCode.trim();
    const expectedHash = record.verificationCodeHash;
    const providedHash = hashVerificationCode(
      input.userId,
      record.phoneHash,
      candidate,
      this.env.whatsapp.phoneHashPepper,
    );

    const matched =
      providedHash.length === expectedHash.length &&
      crypto.timingSafeEqual(
        Buffer.from(providedHash, 'hex'),
        Buffer.from(expectedHash, 'hex'),
      );

    if (!matched) {
      const nextAttempts = record.verificationAttempts + 1;
      await this.repository.upsertWhatsAppConsent({
        ...record,
        verificationAttempts: nextAttempts,
      });

      await this.audit.log({
        actorUserId: input.userId,
        action: 'WHATSAPP_PHONE_VERIFICATION_FAILED',
        resourceType: 'whatsapp_consent',
        resourceId: record.id,
        ipAddress: input.ipAddress ?? '127.0.0.1',
        outcome: 'DENIED',
        metadata: {
          attemptsUsed: nextAttempts,
          maxAttempts: MAX_VERIFICATION_ATTEMPTS,
        },
      });

      throw new HttpApiError(
        400,
        'INVALID_VERIFICATION_CODE',
        `Invalid verification code (${MAX_VERIFICATION_ATTEMPTS - nextAttempts} attempt(s) remaining).`,
      );
    }

    const auditEntry: ConsentAuditEntry = {
      action: 'PHONE_VERIFIED',
      timestamp: now.toISOString(),
      source: input.source ?? 'WEB_SETTINGS',
      consentVersion: record.consentVersion,
      categories: record.selectedCategories,
      note: `Phone ownership verified for ${record.phoneMasked}. Explicit opt-in still required.`,
    };

    const updated = await this.repository.upsertWhatsAppConsent({
      ...record,
      phoneVerified: true,
      verificationCodeHash: null,
      verificationExpiresAt: null,
      verificationAttempts: 0,
      phoneVerifiedAt: now.toISOString(),
      auditHistory: [...record.auditHistory, auditEntry].slice(-25),
    });

    await this.audit.log({
      actorUserId: input.userId,
      action: 'WHATSAPP_PHONE_VERIFIED',
      resourceType: 'whatsapp_consent',
      resourceId: updated.id,
      ipAddress: input.ipAddress ?? '127.0.0.1',
      outcome: 'SUCCESS',
      metadata: { phoneMasked: updated.phoneMasked },
    });

    return this.toConsentView(updated);
  }

  async grantOrUpdateExplicitConsent(input: {
    userId: string;
    consentAccepted: boolean;
    selectedCategories: NotificationCategory[];
    consentSource?: string;
    consentVersion?: string;
    ipAddress?: string;
    now?: Date;
  }): Promise<WhatsAppConsentView> {
    const now = input.now ?? new Date();
    if (input.consentAccepted !== true) {
      throw new HttpApiError(
        400,
        'EXPLICIT_CONSENT_REQUIRED',
        'WhatsApp notifications require explicit user opt-in (consentAccepted must be true).',
      );
    }

    const uniqueCategories = Array.from(new Set(input.selectedCategories));
    if (uniqueCategories.length === 0) {
      throw new HttpApiError(
        400,
        'CONSENT_CATEGORIES_REQUIRED',
        'Select at least one informational notification category for WhatsApp consent.',
      );
    }

    const record = await this.repository.getWhatsAppConsentByUserId(input.userId);
    if (!record) {
      throw new HttpApiError(
        400,
        'WHATSAPP_PHONE_NOT_REGISTERED',
        'Register and verify your WhatsApp phone number before granting messaging consent.',
      );
    }

    if (!record.phoneVerified) {
      throw new HttpApiError(
        403,
        'WHATSAPP_PHONE_NOT_VERIFIED',
        'Phone ownership verification is required before enabling WhatsApp messaging consent.',
      );
    }

    const source = input.consentSource?.trim() || 'WEB_SETTINGS_EXPLICIT_OPT_IN';
    const version = input.consentVersion?.trim() || CURRENT_WHATSAPP_CONSENT_VERSION;
    const isUpdate = record.consentGiven && record.consentStatus === 'OPTED_IN';

    const auditEntry: ConsentAuditEntry = {
      action: isUpdate ? 'CATEGORIES_UPDATED' : 'CONSENT_GRANTED',
      timestamp: now.toISOString(),
      source,
      consentVersion: version,
      categories: uniqueCategories,
      note: isUpdate
        ? 'Updated explicitly consented WhatsApp notification categories.'
        : 'User explicitly opted in to informational WhatsApp notifications.',
    };

    const updated = await this.repository.upsertWhatsAppConsent({
      ...record,
      consentStatus: 'OPTED_IN',
      consentGiven: true,
      consentTimestamp: record.consentTimestamp ?? now.toISOString(),
      consentSource: source,
      consentVersion: version,
      selectedCategories: uniqueCategories,
      optOutStatus: false,
      revokedAt: null,
      auditHistory: [...record.auditHistory, auditEntry].slice(-25),
    });

    await this.audit.log({
      actorUserId: input.userId,
      action: isUpdate ? 'WHATSAPP_CONSENT_UPDATED' : 'WHATSAPP_CONSENT_GRANTED',
      resourceType: 'whatsapp_consent',
      resourceId: updated.id,
      ipAddress: input.ipAddress ?? '127.0.0.1',
      outcome: 'SUCCESS',
      metadata: {
        phoneMasked: updated.phoneMasked,
        consentVersion: version,
        categories: uniqueCategories,
      },
    });

    return this.toConsentView(updated);
  }

  async revokeConsent(input: {
    userId: string;
    source?: string;
    reason?: string;
    ipAddress?: string;
    deletePhoneRecord?: boolean;
    now?: Date;
  }): Promise<WhatsAppConsentView> {
    const now = input.now ?? new Date();
    const record = await this.repository.getWhatsAppConsentByUserId(input.userId);

    // Always disable whatsappEnabled on user preferences immediately
    await this.repository.upsertNotificationPreferences(input.userId, {
      whatsappEnabled: false,
    });

    if (!record) {
      return this.toConsentView(null);
    }

    if (input.deletePhoneRecord) {
      await this.repository.deleteWhatsAppConsent(input.userId);
      await this.audit.log({
        actorUserId: input.userId,
        action: 'WHATSAPP_CONSENT_DELETED',
        resourceType: 'whatsapp_consent',
        resourceId: record.id,
        ipAddress: input.ipAddress ?? '127.0.0.1',
        outcome: 'SUCCESS',
        metadata: {
          reason: input.reason ?? 'User removed WhatsApp consent and encrypted phone record.',
        },
      });
      return this.toConsentView(null);
    }

    const auditEntry: ConsentAuditEntry = {
      action: input.source === 'WHATSAPP_INBOUND_STOP' ? 'OPTED_OUT' : 'CONSENT_REVOKED',
      timestamp: now.toISOString(),
      source: input.source ?? 'WEB_SETTINGS_REVOKE',
      consentVersion: record.consentVersion,
      categories: [],
      note: input.reason ?? 'User revoked WhatsApp messaging consent.',
    };

    const updated = await this.repository.upsertWhatsAppConsent({
      ...record,
      consentStatus: input.source === 'WHATSAPP_INBOUND_STOP' ? 'OPTED_OUT' : 'REVOKED',
      consentGiven: false,
      selectedCategories: [],
      optOutStatus: true,
      revokedAt: now.toISOString(),
      auditHistory: [...record.auditHistory, auditEntry].slice(-25),
    });

    await this.audit.log({
      actorUserId: input.userId,
      action: 'WHATSAPP_CONSENT_REVOKED',
      resourceType: 'whatsapp_consent',
      resourceId: updated.id,
      ipAddress: input.ipAddress ?? '127.0.0.1',
      outcome: 'SUCCESS',
      metadata: {
        phoneMasked: updated.phoneMasked,
        source: input.source ?? 'WEB_SETTINGS_REVOKE',
      },
    });

    return this.toConsentView(updated);
  }

  async revokeConsentByPhoneNumber(
    phoneE164: string,
    source = 'WHATSAPP_INBOUND_STOP',
    reason = 'Inbound STOP opt-out keyword received via WhatsApp webhook.',
  ): Promise<number> {
    if (!this.repository.isConfigured) return 0;
    let normalized: string;
    try {
      normalized = normalizePhoneToE164(phoneE164);
    } catch {
      return 0;
    }

    const phoneHash = hashPhoneNumber(normalized, this.env.whatsapp.phoneHashPepper);
    const matches = await this.repository.findWhatsAppConsentsByPhoneHash(phoneHash);
    let revokedCount = 0;
    for (const match of matches) {
      await this.revokeConsent({
        userId: match.userId,
        source,
        reason,
      });
      revokedCount += 1;
    }
    return revokedCount;
  }

  /**
   * Authoritative pre-send consent check. Returns decrypted E.164 strictly in memory
   * only when phone is verified, explicitly opted-in, not opted-out/revoked, and category is consented.
   */
  async assertCanSendWhatsApp(
    userId: string,
    category: NotificationCategory,
  ): Promise<{
    allowed: true;
    recipientE164: string;
    phoneMasked: string;
    consentVersion: string;
  } | {
    allowed: false;
    code:
      | 'CONSENT_NOT_FOUND'
      | 'PHONE_NOT_VERIFIED'
      | 'CONSENT_REVOKED_OR_OPTED_OUT'
      | 'CATEGORY_NOT_CONSENTED';
    reason: string;
  }> {
    const record = await this.repository.getWhatsAppConsentByUserId(userId);
    if (!record) {
      return {
        allowed: false,
        code: 'CONSENT_NOT_FOUND',
        reason: 'User has not registered or consented to WhatsApp notifications.',
      };
    }

    if (!record.phoneVerified) {
      return {
        allowed: false,
        code: 'PHONE_NOT_VERIFIED',
        reason: 'User WhatsApp phone number has not completed ownership verification.',
      };
    }

    if (
      record.optOutStatus ||
      record.revokedAt !== null ||
      !record.consentGiven ||
      record.consentStatus !== 'OPTED_IN'
    ) {
      return {
        allowed: false,
        code: 'CONSENT_REVOKED_OR_OPTED_OUT',
        reason: 'WhatsApp consent has been revoked or user has opted out.',
      };
    }

    if (!record.selectedCategories.includes(category)) {
      return {
        allowed: false,
        code: 'CATEGORY_NOT_CONSENTED',
        reason: `User did not explicitly consent to WhatsApp category ${category}.`,
      };
    }

    const recipientE164 = decryptPhoneNumber(
      record.phoneEncrypted,
      this.env.whatsapp.phoneEncryptionKey,
    );

    return {
      allowed: true,
      recipientE164,
      phoneMasked: record.phoneMasked,
      consentVersion: record.consentVersion,
    };
  }
}
