/**
 * @fileoverview Audit logging event contract for security, auth, and trading actions.
 */

export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'ERROR';

export interface AuditEventInput {
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress: string;
  outcome: AuditOutcome;
  metadata?: Record<string, unknown>;
}

export interface AuditLogger {
  record(event: AuditEventInput): Promise<void>;
}
