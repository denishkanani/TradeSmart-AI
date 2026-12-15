/**
 * @fileoverview Structured audit logging with recursive PII and secret redaction.
 */

import type { PersistenceRepository } from '../../db/repository.types';
import type { AuditEventInput, AuditLogger as AuditLoggerContract } from './audit.types';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'passwd',
  'token',
  'accesstoken',
  'refreshtoken',
  'sessiontoken',
  'authtoken',
  'apikey',
  'clientcode',
  'secret',
  'appsecret',
  'privatekey',
  'verifytoken',
  'verificationcode',
  'authorization',
  'signature',
  'phone',
  'phonenumber',
  'e164',
  'whatsappnumber',
  'recipientphone',
  'otp',
  'pin',
  'totp',
  'feedtoken',
  'jwt',
  'jwttoken',
]);

function normalizeSensitiveKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function redactSensitiveText(value: string): string {
  const redacted = value
    // Bearer credentials
    .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED]')

    // Sensitive key=value or key: value patterns, including JSON-style strings.
    .replace(
      /(["']?(?:api[_-]?key|client[_-]?code|password|passwd|secret|app[_-]?secret|private[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?token|auth[_-]?token|feed[_-]?token|jwt(?:[_-]?token)?|authorization|signature|verification[_-]?code|verify[_-]?token|phone|phone[_-]?number|whatsapp[_-]?number|recipient[_-]?phone|otp|pin|totp)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&}]+)/gi,
      '$1"[REDACTED]"',
    );

  // Mask E.164 or 10-digit Indian phone numbers in remaining freeform text.
  return redacted.replace(/\+?[1-9]\d{8,14}/g, (match) => {
    if (match.length <= 4) return '••••';
    return `${match.slice(0, 3)}••••${match.slice(-2)}`;
  });
}

function sanitizeAuditValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return redactSensitiveText(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditValue(item));
  }

  if (value && typeof value === 'object') {
    return sanitizeAuditMetadata(value as Record<string, unknown>);
  }

  return value;
}

export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> = {},
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(metadata)) {
    if (SENSITIVE_KEYS.has(normalizeSensitiveKey(key))) {
      sanitized[key] = '[REDACTED]';
    } else {
      sanitized[key] = sanitizeAuditValue(value);
    }
  }

  return sanitized;
}

export class StructuredAuditLogger implements AuditLoggerContract {
  private readonly buffer: Array<AuditEventInput & { timestamp: string }> = [];

  async record(event: AuditEventInput): Promise<void> {
    const entry = {
      ...event,
      metadata: sanitizeAuditMetadata(event.metadata),
      timestamp: new Date().toISOString(),
    };

    if (this.buffer.length >= 200) {
      this.buffer.shift();
    }

    this.buffer.push(entry);
  }

  getRecentEvents(limit = 20) {
    return this.buffer.slice(-limit);
  }
}

export interface PersistentAuditEventInput {
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  metadata?: Record<string, unknown>;
}

/**
 * Persistent repository-backed audit logger enforcing automatic PII/secret redaction.
 * Gracefully no-ops when PostgreSQL persistence is unconfigured.
 */
export class AuditLogger {
  constructor(private readonly repository: PersistenceRepository) {}

  async log(event: PersistentAuditEventInput): Promise<void> {
    if (!this.repository.isConfigured) return;

    await this.repository.createAuditLog({
      actorUserId: event.actorUserId,
      action: event.action,
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      ipAddress: event.ipAddress,
      outcome: event.outcome,
      metadata: sanitizeAuditMetadata(event.metadata ?? {}),
    });
  }
}
