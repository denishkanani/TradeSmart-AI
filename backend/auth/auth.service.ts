/**
 * @fileoverview Phase 4 production Authentication & Session Service.
 * Implements scrypt password hashing, short-lived JWT access tokens, rotating opaque refresh sessions
 * with family-wide reuse detection, single-use reset/verify tokens, and audit logging.
 */

import crypto from 'node:crypto';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import { HttpApiError } from '../middleware/errorHandler';
import type { SafeUserProfile, UserEntity } from '../models/entities';
import type { EmailServiceContract } from '../services/email/email.types';
import { sanitizeAuditMetadata } from '../services/audit/audit.logger';
import type { AuthServiceContract, AuthSessionClaims } from '../auth.types';
import { generateOpaqueToken, hashOpaqueToken, signAccessToken, verifyJwtAccessToken } from './jwt';
import {
  hashPassword,
  normalizeEmail,
  runConstantTimeDummyVerify,
  validatePasswordStrength,
  verifyPassword,
} from './password';

export interface AuthRequestContext {
  ipAddress: string;
  deviceLabel: string | null;
}

export interface AuthTokenBundle {
  user: SafeUserProfile;
  accessToken: string;
  expiresInSeconds: number;
  refreshToken: string;
}

export function toSafeUserProfile(user: UserEntity): SafeUserProfile {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    tier: user.tier,
    accountStatus: user.accountStatus,
    emailVerifiedAt: user.emailVerifiedAt,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export class AuthService implements AuthServiceContract {
  readonly isConfigured: boolean;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
    private readonly emailService: EmailServiceContract,
  ) {
    this.isConfigured = repository.isConfigured;
  }

  async verifyAccessToken(token: string): Promise<AuthSessionClaims> {
  if (!this.repository.isConfigured) {
    throw new HttpApiError(
      503,
      'DATABASE_NOT_CONFIGURED',
      'PostgreSQL persistence is not configured. Configure DATABASE_URL to verify sessions.',
    );
  }

  let jwtClaims: AuthSessionClaims;

  try {
    jwtClaims = await verifyJwtAccessToken(this.env, token);
  } catch {
    throw new HttpApiError(401, 'UNAUTHORIZED', 'Access token is invalid or expired.');
  }

  // Verify the server-side session is still active.
  if (!jwtClaims.sessionId) {
  throw new HttpApiError(
    401,
    'UNAUTHORIZED',
    'Access token does not contain a valid session identifier.',
  );
}

const session = await this.repository.findRefreshSessionById(jwtClaims.sessionId);

  if (
    !session ||
    session.userId !== jwtClaims.userId ||
    session.revokedAt !== null ||
    Date.parse(session.expiresAt) <= Date.now()
  ) {
    throw new HttpApiError(
      401,
      'UNAUTHORIZED',
      'Access token session is invalid, expired, or revoked. Please sign in again.',
    );
  }

  const user = await this.repository.findUserById(jwtClaims.userId);

  if (!user) {
    throw new HttpApiError(401, 'UNAUTHORIZED', 'Account no longer exists.');
  }

  if (user.accountStatus !== 'ACTIVE') {
    throw new HttpApiError(403, 'ACCOUNT_INACTIVE', 'Account is suspended or inactive.');
  }

  return {
    userId: user.id,
    email: user.email,
    role: user.role,
    tier: user.tier,
    sessionId: jwtClaims.sessionId,
    issuedAt: jwtClaims.issuedAt,
    expiresAt: jwtClaims.expiresAt,
  };
}

  async register(
    input: {
      fullName: string;
      email: string;
      password: string;
      acceptedTerms: boolean;
    },
    ctx: AuthRequestContext,
  ): Promise<AuthTokenBundle> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(
        503,
        'DATABASE_NOT_CONFIGURED',
        'PostgreSQL persistence is not configured. Configure DATABASE_URL and run migrations first.',
      );
    }

    const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
    if (fullName.length < 2 || fullName.length > 120) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'Full name must be between 2 and 120 characters.');
    }
    if (input.acceptedTerms !== true) {
      throw new HttpApiError(
        400,
        'TERMS_NOT_ACCEPTED',
        'You must acknowledge the non-custodial platform terms and risk disclosures before registering.',
      );
    }

    let email: string;
    try {
      email = normalizeEmail(input.email);
      validatePasswordStrength(input.password, email);
    } catch (error) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        error instanceof Error ? error.message : 'Invalid registration input.',
      );
    }

    const existing = await this.repository.findUserByEmail(email);
    if (existing) {
      throw new HttpApiError(409, 'EMAIL_ALREADY_REGISTERED', 'An account with this email already exists.');
    }

    const passwordHash = await hashPassword(input.password);
    const now = new Date();
    const nowIso = now.toISOString();
    const refreshRaw = generateOpaqueToken(48);
    const refreshHash = hashOpaqueToken(refreshRaw);
    const familyId = crypto.randomUUID();
    const refreshExpiresAt = new Date(now.getTime() + this.env.auth.refreshTtlSeconds * 1000).toISOString();

    const { user, sessionId } = await this.repository.withTransaction(async (txRepo) => {
      const createdUser = await txRepo.createUser({
        fullName,
        email,
        passwordHash,
        role: 'USER',
        accountStatus: 'ACTIVE',
        termsAcceptedAt: nowIso,
      });

      await txRepo.createDefaultSubscription(createdUser.id);
      const session = await txRepo.createRefreshSession({
        userId: createdUser.id,
        familyId,
        tokenHash: refreshHash,
        expiresAt: refreshExpiresAt,
        deviceLabel: ctx.deviceLabel,
      });

      await txRepo.createAuditLog({
        actorUserId: createdUser.id,
        action: 'USER_REGISTERED',
        resourceType: 'USER',
        resourceId: createdUser.id,
        ipAddress: ctx.ipAddress,
        outcome: 'SUCCESS',
        metadata: sanitizeAuditMetadata({ roleAssigned: 'USER', tierAssigned: 'FREE' }),
      });

      return { user: createdUser, sessionId: session.id };
    });

    const signed = await signAccessToken(this.env, {
      userId: user.id,
      email: user.email,
      role: user.role,
      tier: user.tier,
      sessionId,
    });

    return {
      user: toSafeUserProfile(user),
      accessToken: signed.token,
      expiresInSeconds: signed.expiresInSeconds,
      refreshToken: refreshRaw,
    };
  }

  async login(
    input: { email: string; password: string },
    ctx: AuthRequestContext,
  ): Promise<AuthTokenBundle> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(
        503,
        'DATABASE_NOT_CONFIGURED',
        'PostgreSQL persistence is not configured. Configure DATABASE_URL before signing in.',
      );
    }

    const password = typeof input.password === 'string' ? input.password : '';
    let email: string;
    try {
      email = normalizeEmail(input.email);
    } catch {
      await runConstantTimeDummyVerify(password);
      throw new HttpApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const user = await this.repository.findUserByEmail(email);
    if (!user) {
      await runConstantTimeDummyVerify(password);
      await this.repository.createAuditLog({
        actorUserId: null,
        action: 'USER_LOGIN_FAILED',
        resourceType: 'AUTH_SESSION',
        resourceId: null,
        ipAddress: ctx.ipAddress,
        outcome: 'DENIED',
        metadata: sanitizeAuditMetadata({ reason: 'invalid_credentials' }),
      });
      throw new HttpApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const passwordOk = await verifyPassword(password, user.passwordHash);
    if (!passwordOk) {
      await this.repository.createAuditLog({
        actorUserId: user.id,
        action: 'USER_LOGIN_FAILED',
        resourceType: 'AUTH_SESSION',
        resourceId: null,
        ipAddress: ctx.ipAddress,
        outcome: 'DENIED',
        metadata: sanitizeAuditMetadata({ reason: 'invalid_password' }),
      });
      throw new HttpApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (user.accountStatus !== 'ACTIVE') {
      await this.repository.createAuditLog({
        actorUserId: user.id,
        action: 'USER_LOGIN_DENIED_STATUS',
        resourceType: 'USER',
        resourceId: user.id,
        ipAddress: ctx.ipAddress,
        outcome: 'DENIED',
        metadata: sanitizeAuditMetadata({ accountStatus: user.accountStatus }),
      });
      throw new HttpApiError(403, 'ACCOUNT_INACTIVE', 'Account is not active. Contact support.');
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const refreshRaw = generateOpaqueToken(48);
    const refreshHash = hashOpaqueToken(refreshRaw);
    const familyId = crypto.randomUUID();
    const refreshExpiresAt = new Date(now.getTime() + this.env.auth.refreshTtlSeconds * 1000).toISOString();

    const session = await this.repository.withTransaction(async (txRepo) => {
      await txRepo.updateUserLoginTimestamp(user.id, nowIso);
      const createdSession = await txRepo.createRefreshSession({
        userId: user.id,
        familyId,
        tokenHash: refreshHash,
        expiresAt: refreshExpiresAt,
        deviceLabel: ctx.deviceLabel,
      });

      await txRepo.createAuditLog({
        actorUserId: user.id,
        action: 'USER_LOGIN',
        resourceType: 'AUTH_SESSION',
        resourceId: createdSession.id,
        ipAddress: ctx.ipAddress,
        outcome: 'SUCCESS',
        metadata: sanitizeAuditMetadata({ deviceLabel: ctx.deviceLabel ?? 'unknown' }),
      });

      return createdSession;
    });

    const signed = await signAccessToken(this.env, {
      userId: user.id,
      email: user.email,
      role: user.role,
      tier: user.tier,
      sessionId: session.id,
    });

    return {
      user: toSafeUserProfile({ ...user, lastLoginAt: nowIso }),
      accessToken: signed.token,
      expiresInSeconds: signed.expiresInSeconds,
      refreshToken: refreshRaw,
    };
  }

  async refreshSession(rawRefreshToken: string, ctx: AuthRequestContext): Promise<AuthTokenBundle> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'PostgreSQL persistence is not configured.');
    }

    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const existingSession = await this.repository.findRefreshSessionByTokenHash(tokenHash);
    if (!existingSession) {
      throw new HttpApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session is invalid or missing.');
    }

    const now = new Date();
    const nowIso = now.toISOString();

    // Critical security control: refresh token reuse detection revokes the entire session family
    if (existingSession.revokedAt !== null) {
      await this.repository.revokeRefreshFamily(existingSession.familyId, nowIso);
      await this.repository.createAuditLog({
        actorUserId: existingSession.userId,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        resourceType: 'AUTH_SESSION',
        resourceId: existingSession.id,
        ipAddress: ctx.ipAddress,
        outcome: 'DENIED',
        metadata: sanitizeAuditMetadata({ familyId: existingSession.familyId }),
      });
      throw new HttpApiError(
        401,
        'REFRESH_TOKEN_REUSE_DETECTED',
        'Refresh token reuse detected. All active sessions in this token family were revoked for security.',
      );
    }

    if (Date.parse(existingSession.expiresAt) <= now.getTime()) {
      await this.repository.revokeRefreshSessionById(existingSession.id, existingSession.userId, nowIso);
      throw new HttpApiError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh session expired. Please sign in again.');
    }

    const user = await this.repository.findUserById(existingSession.userId);
    if (!user || user.accountStatus !== 'ACTIVE') {
      await this.repository.revokeRefreshFamily(existingSession.familyId, nowIso);
      throw new HttpApiError(403, 'ACCOUNT_INACTIVE', 'Account is not active.');
    }

    const nextRaw = generateOpaqueToken(48);
    const nextHash = hashOpaqueToken(nextRaw);
    const nextExpiresAt = new Date(now.getTime() + this.env.auth.refreshTtlSeconds * 1000).toISOString();

    const rotatedSession = await this.repository.rotateRefreshSession(
      existingSession.id,
      {
        userId: user.id,
        familyId: existingSession.familyId,
        tokenHash: nextHash,
        expiresAt: nextExpiresAt,
        deviceLabel: ctx.deviceLabel ?? existingSession.deviceLabel,
      },
      nowIso,
    );

    await this.repository.createAuditLog({
      actorUserId: user.id,
      action: 'AUTH_SESSION_ROTATED',
      resourceType: 'AUTH_SESSION',
      resourceId: rotatedSession.id,
      ipAddress: ctx.ipAddress,
      outcome: 'SUCCESS',
      metadata: sanitizeAuditMetadata({ familyId: existingSession.familyId }),
    });

    const signed = await signAccessToken(this.env, {
      userId: user.id,
      email: user.email,
      role: user.role,
      tier: user.tier,
      sessionId: rotatedSession.id,
    });

    return {
      user: toSafeUserProfile(user),
      accessToken: signed.token,
      expiresInSeconds: signed.expiresInSeconds,
      refreshToken: nextRaw,
    };
  }

  async logout(rawRefreshToken: string | null, ctx: AuthRequestContext): Promise<void> {
    if (!this.repository.isConfigured || !rawRefreshToken) return;
    const session = await this.repository.findRefreshSessionByTokenHash(hashOpaqueToken(rawRefreshToken));
    if (!session || session.revokedAt !== null) return;

    const nowIso = new Date().toISOString();
    await this.repository.revokeRefreshSessionById(session.id, session.userId, nowIso);
    await this.repository.createAuditLog({
      actorUserId: session.userId,
      action: 'USER_LOGOUT',
      resourceType: 'AUTH_SESSION',
      resourceId: session.id,
      ipAddress: ctx.ipAddress,
      outcome: 'SUCCESS',
      metadata: {},
    });
  }

  async logoutAll(userId: string, ctx: AuthRequestContext): Promise<number> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'PostgreSQL persistence is not configured.');
    }
    const revokedCount = await this.repository.revokeAllUserRefreshSessions(userId, new Date().toISOString());
    await this.repository.createAuditLog({
      actorUserId: userId,
      action: 'USER_LOGOUT_ALL',
      resourceType: 'AUTH_SESSION',
      resourceId: null,
      ipAddress: ctx.ipAddress,
      outcome: 'SUCCESS',
      metadata: { revokedCount },
    });
    return revokedCount;
  }

  async getSafeUserById(userId: string): Promise<SafeUserProfile> {
    const user = await this.repository.findUserById(userId);
    if (!user) {
      throw new HttpApiError(404, 'USER_NOT_FOUND', 'User record not found.');
    }
    return toSafeUserProfile(user);
  }

  async requestPasswordReset(
    rawEmail: string,
    ctx: AuthRequestContext,
  ): Promise<{ accepted: boolean; emailConfigured: boolean }> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'PostgreSQL persistence is not configured.');
    }

    if (!this.emailService.isConfigured) {
      await this.repository.createAuditLog({
        actorUserId: null,
        action: 'PASSWORD_RESET_EMAIL_UNCONFIGURED',
        resourceType: 'AUTH_ACTION_TOKEN',
        resourceId: null,
        ipAddress: ctx.ipAddress,
        outcome: 'ERROR',
        metadata: { provider: this.emailService.provider },
      });
      throw new HttpApiError(
        503,
        'EMAIL_PROVIDER_NOT_CONFIGURED',
        'Password reset email delivery is not configured. Configure EMAIL_PROVIDER and SMTP credentials before sending reset links.',
      );
    }

    let email: string;
    try {
      email = normalizeEmail(rawEmail);
    } catch {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'Please provide a valid email address.');
    }

    const user = await this.repository.findUserByEmail(email);
    if (user && user.accountStatus === 'ACTIVE') {
      const rawToken = generateOpaqueToken(32);
      const tokenHash = hashOpaqueToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      await this.repository.createAuthActionToken({
        userId: user.id,
        purpose: 'PASSWORD_RESET',
        tokenHash,
        expiresAt,
      });

      const resetUrl = `${this.env.appOrigin}/#/reset-password?token=${encodeURIComponent(rawToken)}`;
      await this.emailService.sendPasswordResetEmail({
        toEmail: user.email,
        fullName: user.fullName,
        resetUrl,
        expiresInMinutes: 30,
      });

      await this.repository.createAuditLog({
        actorUserId: user.id,
        action: 'PASSWORD_RESET_REQUESTED',
        resourceType: 'AUTH_ACTION_TOKEN',
        resourceId: null,
        ipAddress: ctx.ipAddress,
        outcome: 'SUCCESS',
        metadata: {},
      });
    }

    return { accepted: true, emailConfigured: true };
  }

  async resetPassword(
    rawToken: string,
    newPassword: string,
    ctx: AuthRequestContext,
  ): Promise<void> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'PostgreSQL persistence is not configured.');
    }
    if (!rawToken || rawToken.trim().length < 16) {
      throw new HttpApiError(400, 'INVALID_ACTION_TOKEN', 'Reset token is missing or invalid.');
    }

    const tokenRecord = await this.repository.findAuthActionTokenByHash(
      'PASSWORD_RESET',
      hashOpaqueToken(rawToken.trim()),
    );
    if (!tokenRecord || tokenRecord.usedAt !== null) {
      throw new HttpApiError(400, 'INVALID_ACTION_TOKEN', 'Password reset token is invalid or already used.');
    }
    if (Date.parse(tokenRecord.expiresAt) <= Date.now()) {
      throw new HttpApiError(400, 'EXPIRED_ACTION_TOKEN', 'Password reset token has expired.');
    }

    const user = await this.repository.findUserById(tokenRecord.userId);
    if (!user) {
      throw new HttpApiError(404, 'USER_NOT_FOUND', 'Account no longer exists.');
    }

    try {
      validatePasswordStrength(newPassword, user.email);
    } catch (error) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        error instanceof Error ? error.message : 'Password does not meet security policy.',
      );
    }

    const nextHash = await hashPassword(newPassword);
    const nowIso = new Date().toISOString();

    await this.repository.withTransaction(async (txRepo) => {
      const consumed = await txRepo.consumeAuthActionToken(tokenRecord.id, nowIso);
      if (!consumed) {
        throw new HttpApiError(400, 'INVALID_ACTION_TOKEN', 'Reset token was already consumed.');
      }
      await txRepo.updateUserPassword(user.id, nextHash);
      await txRepo.revokeAllUserRefreshSessions(user.id, nowIso);
      await txRepo.createAuditLog({
        actorUserId: user.id,
        action: 'PASSWORD_RESET_COMPLETED',
        resourceType: 'USER',
        resourceId: user.id,
        ipAddress: ctx.ipAddress,
        outcome: 'SUCCESS',
        metadata: {},
      });
    });
  }

  async requestEmailVerification(userId: string, ctx: AuthRequestContext): Promise<{ sent: boolean }> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'PostgreSQL persistence is not configured.');
    }
    if (!this.emailService.isConfigured) {
      throw new HttpApiError(
        503,
        'EMAIL_PROVIDER_NOT_CONFIGURED',
        'Verification email delivery is not configured. Configure EMAIL_PROVIDER and SMTP credentials first.',
      );
    }

    const user = await this.repository.findUserById(userId);
    if (!user) {
      throw new HttpApiError(404, 'USER_NOT_FOUND', 'User record not found.');
    }
    if (user.emailVerifiedAt) {
      return { sent: false };
    }

    const rawToken = generateOpaqueToken(32);
    await this.repository.createAuthActionToken({
      userId: user.id,
      purpose: 'EMAIL_VERIFY',
      tokenHash: hashOpaqueToken(rawToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    });

    const verificationUrl = `${this.env.appOrigin}/#/account-security?verifyToken=${encodeURIComponent(rawToken)}`;
    await this.emailService.sendVerificationEmail({
      toEmail: user.email,
      fullName: user.fullName,
      verificationUrl,
    });

    await this.repository.createAuditLog({
      actorUserId: user.id,
      action: 'EMAIL_VERIFICATION_REQUESTED',
      resourceType: 'AUTH_ACTION_TOKEN',
      resourceId: null,
      ipAddress: ctx.ipAddress,
      outcome: 'SUCCESS',
      metadata: {},
    });

    return { sent: true };
  }

  async verifyEmailToken(rawToken: string, ctx: AuthRequestContext): Promise<void> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'PostgreSQL persistence is not configured.');
    }
    if (!rawToken || rawToken.trim().length < 16) {
      throw new HttpApiError(400, 'INVALID_ACTION_TOKEN', 'Verification token is invalid.');
    }

    const tokenRecord = await this.repository.findAuthActionTokenByHash(
      'EMAIL_VERIFY',
      hashOpaqueToken(rawToken.trim()),
    );
    if (!tokenRecord || tokenRecord.usedAt !== null) {
      throw new HttpApiError(400, 'INVALID_ACTION_TOKEN', 'Verification token is invalid or already used.');
    }
    if (Date.parse(tokenRecord.expiresAt) <= Date.now()) {
      throw new HttpApiError(400, 'EXPIRED_ACTION_TOKEN', 'Verification token has expired.');
    }

    const nowIso = new Date().toISOString();
    await this.repository.withTransaction(async (txRepo) => {
      const consumed = await txRepo.consumeAuthActionToken(tokenRecord.id, nowIso);
      if (!consumed) {
        throw new HttpApiError(400, 'INVALID_ACTION_TOKEN', 'Verification token already consumed.');
      }
      await txRepo.markUserEmailVerified(tokenRecord.userId, nowIso);
      await txRepo.createAuditLog({
        actorUserId: tokenRecord.userId,
        action: 'EMAIL_VERIFIED',
        resourceType: 'USER',
        resourceId: tokenRecord.userId,
        ipAddress: ctx.ipAddress,
        outcome: 'SUCCESS',
        metadata: {},
      });
    });
  }
}

