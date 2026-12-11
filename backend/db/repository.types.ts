/**
 * @fileoverview Persistence repository interface decoupling business services from concrete PostgreSQL driver
 * while enforcing strict relational, transactional, and ownership contracts.
 */

import type {
  AccountStatus,
  AuditLogEntity,
  AuthActionTokenEntity,
  PortfolioTrackerEntity,
  RefreshSessionEntity,
  SubscriptionStatus,
  SubscriptionTier,
  TrackedHoldingEntity,
  UserEntity,
  UserRole,
  UserSubscriptionEntity,
  WatchlistEntity,
  WatchlistItemEntity,
} from '../models/entities';

export class RepositoryError extends Error {
  constructor(
    public readonly code:
      | 'CONFLICT'
      | 'NOT_FOUND'
      | 'FOREIGN_KEY_VIOLATION'
      | 'CONSTRAINT_VIOLATION'
      | 'DATABASE_NOT_CONFIGURED',
    message: string,
  ) {
    super(message);
    this.name = 'RepositoryError';
  }
}

export interface WatchlistWithItems extends WatchlistEntity {
  items: WatchlistItemEntity[];
}

export interface PersistenceRepository {
  readonly isConfigured: boolean;

  withTransaction<T>(fn: (txRepo: PersistenceRepository) => Promise<T>): Promise<T>;

  // Users
  createUser(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    role: UserRole;
    accountStatus: AccountStatus;
    termsAcceptedAt: string;
  }): Promise<UserEntity>;
  findUserByEmail(email: string): Promise<UserEntity | null>;
  findUserById(userId: string): Promise<UserEntity | null>;
  updateUserProfile(userId: string, patch: { fullName?: string }): Promise<UserEntity | null>;
  updateUserLoginTimestamp(userId: string, timestamp: string): Promise<void>;
  updateUserPassword(userId: string, passwordHash: string): Promise<void>;
  markUserEmailVerified(userId: string, verifiedAt: string): Promise<void>;
  updateUserRole(userId: string, role: UserRole): Promise<UserEntity | null>;

  // Refresh Sessions
  createRefreshSession(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: string;
    deviceLabel: string | null;
  }): Promise<RefreshSessionEntity>;
  findRefreshSessionByTokenHash(tokenHash: string): Promise<RefreshSessionEntity | null>;
  listUserRefreshSessions(userId: string): Promise<RefreshSessionEntity[]>;
  rotateRefreshSession(
    oldSessionId: string,
    replacement: {
      userId: string;
      familyId: string;
      tokenHash: string;
      expiresAt: string;
      deviceLabel: string | null;
    },
    revokedAt: string,
  ): Promise<RefreshSessionEntity>;
  revokeRefreshSessionById(sessionId: string, userId: string, revokedAt: string): Promise<boolean>;
  revokeRefreshFamily(familyId: string, revokedAt: string): Promise<void>;
  revokeAllUserRefreshSessions(userId: string, revokedAt: string): Promise<number>;

  // Action Tokens (Password Reset & Email Verification)
  createAuthActionToken(input: {
    userId: string;
    purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET';
    tokenHash: string;
    expiresAt: string;
  }): Promise<AuthActionTokenEntity>;
  findAuthActionTokenByHash(
    purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET',
    tokenHash: string,
  ): Promise<AuthActionTokenEntity | null>;
  consumeAuthActionToken(tokenId: string, usedAt: string): Promise<boolean>;

  // Subscriptions
  createDefaultSubscription(userId: string): Promise<UserSubscriptionEntity>;
  getSubscriptionByUserId(userId: string): Promise<UserSubscriptionEntity | null>;
  upsertUserSubscription(
    userId: string,
    input: {
      tier: SubscriptionTier;
      planCode: string;
      status: SubscriptionStatus;
      billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL';
      expiresAt: string | null;
    },
  ): Promise<UserSubscriptionEntity>;

  // Watchlists & Items
  countUserWatchlists(userId: string): Promise<number>;
  listUserWatchlists(userId: string): Promise<WatchlistWithItems[]>;
  createWatchlist(userId: string, name: string): Promise<WatchlistWithItems>;
  getWatchlistById(watchlistId: string): Promise<WatchlistWithItems | null>;
  renameWatchlist(watchlistId: string, userId: string, name: string): Promise<WatchlistWithItems | null>;
  deleteWatchlist(watchlistId: string, userId: string): Promise<boolean>;
  countWatchlistItems(watchlistId: string): Promise<number>;
  addWatchlistItem(
    watchlistId: string,
    item: { exchange: 'NSE' | 'BSE'; symbol: string },
  ): Promise<WatchlistItemEntity>;
  removeWatchlistItem(watchlistId: string, itemId: string): Promise<boolean>;

  // Portfolios & Holdings
  countUserPortfolios(userId: string): Promise<number>;
  listUserPortfolios(userId: string): Promise<PortfolioTrackerEntity[]>;
  createPortfolio(userId: string, name: string): Promise<PortfolioTrackerEntity>;
  getPortfolioById(portfolioId: string): Promise<PortfolioTrackerEntity | null>;
  renamePortfolio(portfolioId: string, userId: string, name: string): Promise<PortfolioTrackerEntity | null>;
  deletePortfolio(portfolioId: string, userId: string): Promise<boolean>;
  countPortfolioHoldings(portfolioId: string): Promise<number>;
  listPortfolioHoldings(portfolioId: string): Promise<TrackedHoldingEntity[]>;
  getHoldingById(holdingId: string): Promise<TrackedHoldingEntity | null>;
  addTrackedHolding(input: {
    portfolioId: string;
    exchange: 'NSE' | 'BSE';
    symbol: string;
    quantity: number;
    averagePurchasePriceInr: string;
    purchaseDate: string;
    sector: string;
    notes: string;
  }): Promise<TrackedHoldingEntity>;
  updateTrackedHolding(
    holdingId: string,
    portfolioId: string,
    patch: {
      quantity?: number;
      averagePurchasePriceInr?: string;
      purchaseDate?: string;
      sector?: string;
      notes?: string;
    },
  ): Promise<TrackedHoldingEntity | null>;
  deleteTrackedHolding(holdingId: string, portfolioId: string): Promise<boolean>;

  // Audit Logs
  createAuditLog(event: {
    actorUserId: string | null;
    action: string;
    resourceType: string;
    resourceId: string | null;
    ipAddress: string;
    outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
    metadata: Record<string, unknown>;
  }): Promise<AuditLogEntity>;
}
