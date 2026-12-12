/**
 * @fileoverview Structured in-memory / stdout audit logger foundation for Phase 1+.
 * Future PostgreSQL persistence will record security, subscription billing, and portfolio tracking events to `audit_logs`.
 */

import type { PersistenceRepository } from '../../db/repository.types';
import type { AuditEventInput, AuditLogger as AuditLoggerContract } from './audit.types';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'apikey',
  'secret',
  'appsecret',
  'verifytoken',
  'authorization',
  'phone',
  'phonenumber',
  'e164',
  'whatsappnumber',
  'recipientphone',
  'verificationcode',
  'otp',
  'signature',
]);

export function redactSensitiveText(value: string): string {
  // Mask E.164 or 10-digit Indian phone numbers in freeform strings
  return value.replace(/\+?[1-9]\d{8,14}/g, (match) => {
    if (match.length <= 4) return '••••';
    return `${match.slice(0, 3)}••••${match.slice(-2)}`;
  });
}

export function sanitizeAuditMetadata(metadata: Record<string, unknown> = {}): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof value === 'string') {
      sanitized[key] = redactSensitiveText(value);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      sanitized[key] = sanitizeAuditMetadata(value as Record<string, unknown>);
    } else {
      sanitized[key] = value;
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

    // Keep bounded in-memory ring buffer in Phase 1 (max 200 entries)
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
