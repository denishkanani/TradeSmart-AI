/**
 * @fileoverview Structured in-memory / stdout audit logger foundation for Phase 1+.
 * Future PostgreSQL persistence will record security, subscription billing, and portfolio tracking events to `audit_logs`.
 */

import type { AuditEventInput, AuditLogger } from './audit.types';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'apikey',
  'secret',
  'authorization',
]);

export function sanitizeAuditMetadata(metadata: Record<string, unknown> = {}): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      sanitized[key] = '[REDACTED]';
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

export class StructuredAuditLogger implements AuditLogger {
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
