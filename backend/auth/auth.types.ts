/**
 * @fileoverview Authentication & RBAC contracts for Phase 2 implementation.
 */

import type { AccountTier, UserRole } from '../models/entities';

export interface AuthSessionClaims {
  userId: string;
  email: string;
  role: UserRole;
  tier: AccountTier;
  sessionId?: string;
  issuedAt: number;
  expiresAt: number;
}

export interface AuthServiceContract {
  readonly isConfigured: boolean;
  verifyAccessToken(token: string): Promise<AuthSessionClaims>;
}
