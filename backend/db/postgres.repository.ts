/**
 * @fileoverview Drizzle ORM PostgreSQL repository implementation for TradeSmart AI Phase 4.
 * All SQL statements are strictly parameterized via Drizzle query builders.
 */

import { and, asc, count, desc, eq, isNull } from 'drizzle-orm';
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
import type { DrizzlePgDb } from './client';
import {
  RepositoryError,
  type PersistenceRepository,
  type WatchlistWithItems,
} from './repository.types';
import {
  auditLogs,
  authActionTokens,
  portfolioTrackers,
  refreshSessions,
  trackedHoldings,
  userSubscriptions,
  userWatchlists,
  users,
  watchlistItems,
} from './schema';

function mapPgError(error: unknown, fallbackMessage: string): never {
  if (error instanceof RepositoryError) throw error;
  const pgCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : null;

  if (pgCode === '23505') {
    throw new RepositoryError('CONFLICT', 'A record with the same unique key already exists.');
  }
  if (pgCode === '23503') {
    throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'Referenced parent record does not exist.');
  }
  if (pgCode === '23514' || pgCode === '22P02') {
    throw new RepositoryError('CONSTRAINT_VIOLATION', 'Input violates database validation constraints.');
  }

  throw error instanceof Error ? error : new Error(fallbackMessage);
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function toRequiredIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function resolveTierFromSubscription(
  sub: typeof userSubscriptions.$inferSelect | undefined,
): SubscriptionTier {
  if (!sub) return 'FREE';
  if (sub.subscriptionStatus === 'ACTIVE' || sub.subscriptionStatus === 'TRIALING') {
    if (sub.expiresAt && sub.expiresAt.getTime() <= Date.now()) {
      return 'FREE';
    }
    return sub.tier;
  }
  return 'FREE';
}

export class PostgresRepository implements PersistenceRepository {
  readonly isConfigured = true;

  constructor(private readonly db: DrizzlePgDb) {}

  async withTransaction<T>(fn: (txRepo: PersistenceRepository) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      const txRepo = new PostgresRepository(tx as unknown as DrizzlePgDb);
      return fn(txRepo);
    });
  }

  private mapUser(
    row: typeof users.$inferSelect,
    sub: typeof userSubscriptions.$inferSelect | undefined,
  ): UserEntity {
    return {
      id: row.id,
      email: row.email,
      fullName: row.fullName,
      role: row.role,
      tier: resolveTierFromSubscription(sub),
      accountStatus: row.accountStatus,
      passwordHash: row.passwordHash,
      isActive: row.accountStatus === 'ACTIVE',
      termsAcceptedAt: toRequiredIso(row.termsAcceptedAt),
      emailVerifiedAt: toIso(row.emailVerifiedAt),
      lastLoginAt: toIso(row.lastLoginAt),
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapSubscription(row: typeof userSubscriptions.$inferSelect): UserSubscriptionEntity {
    return {
      id: row.id,
      userId: row.userId,
      tier: row.tier,
      planCode: row.planCode,
      status: row.subscriptionStatus,
      billingCycle: row.billingInterval,
      startedAt: toRequiredIso(row.startedAt),
      expiresAt: toIso(row.expiresAt),
      cancelledAt: toIso(row.cancelledAt),
      autoRenew: row.autoRenew,
      gatewayProvider: row.gatewayProvider,
      gatewaySubscriptionRef: row.gatewaySubscriptionRef,
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapRefreshSession(row: typeof refreshSessions.$inferSelect): RefreshSessionEntity {
    return {
      id: row.id,
      userId: row.userId,
      familyId: row.familyId,
      tokenHash: row.tokenHash,
      expiresAt: toRequiredIso(row.expiresAt),
      revokedAt: toIso(row.revokedAt),
      replacedBySessionId: row.replacedBySessionId,
      deviceLabel: row.deviceLabel,
      createdAt: toRequiredIso(row.createdAt),
      lastUsedAt: toRequiredIso(row.lastUsedAt),
    };
  }

  private mapPortfolio(row: typeof portfolioTrackers.$inferSelect): PortfolioTrackerEntity {
    return {
      id: row.id,
      userId: row.userId,
      name: row.name,
      currency: 'INR',
      trackingMode: 'MANUAL_HOLDINGS_ONLY',
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapHolding(row: typeof trackedHoldings.$inferSelect): TrackedHoldingEntity {
    return {
      id: row.id,
      portfolioId: row.portfolioId,
      exchange: row.exchange,
      symbol: row.symbol,
      quantity: Number(row.quantity),
      averagePurchasePriceInr: Number(row.averagePurchasePriceInr).toFixed(2),
      purchaseDate: row.purchaseDate,
      sector: row.sector,
      notes: row.notes,
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  async createUser(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    role: UserRole;
    accountStatus: AccountStatus;
    termsAcceptedAt: string;
  }): Promise<UserEntity> {
    try {
      const [created] = await this.db
        .insert(users)
        .values({
          fullName: input.fullName,
          email: input.email.toLowerCase(),
          passwordHash: input.passwordHash,
          role: input.role,
          accountStatus: input.accountStatus,
          termsAcceptedAt: new Date(input.termsAcceptedAt),
        })
        .returning();

      return this.mapUser(created, undefined);
    } catch (error) {
      mapPgError(error, 'Failed to create user record.');
    }
  }

  async findUserByEmail(email: string): Promise<UserEntity | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);

    if (!row) return null;
    const [sub] = await this.db
      .select()
      .from(userSubscriptions)
      .where(eq(userSubscriptions.userId, row.id))
      .limit(1);
    return this.mapUser(row, sub);
  }

  async findUserById(userId: string): Promise<UserEntity | null> {
    try {
      const [row] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!row) return null;
      const [sub] = await this.db
        .select()
        .from(userSubscriptions)
        .where(eq(userSubscriptions.userId, row.id))
        .limit(1);
      return this.mapUser(row, sub);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to lookup user by id.');
    }
  }

  async updateUserProfile(userId: string, patch: { fullName?: string }): Promise<UserEntity | null> {
    const [updated] = await this.db
      .update(users)
      .set({
        ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();

    if (!updated) return null;
    const [sub] = await this.db
      .select()
      .from(userSubscriptions)
      .where(eq(userSubscriptions.userId, updated.id))
      .limit(1);
    return this.mapUser(updated, sub);
  }

  async updateUserLoginTimestamp(userId: string, timestamp: string): Promise<void> {
    const ts = new Date(timestamp);
    await this.db
      .update(users)
      .set({ lastLoginAt: ts, updatedAt: ts })
      .where(eq(users.id, userId));
  }

  async updateUserPassword(userId: string, passwordHash: string): Promise<void> {
    await this.db
      .update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, userId));
  }

  async markUserEmailVerified(userId: string, verifiedAt: string): Promise<void> {
    const ts = new Date(verifiedAt);
    await this.db
      .update(users)
      .set({ emailVerifiedAt: ts, updatedAt: ts })
      .where(eq(users.id, userId));
  }

  async updateUserRole(userId: string, role: UserRole): Promise<UserEntity | null> {
    const [updated] = await this.db
      .update(users)
      .set({ role, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();

    if (!updated) return null;
    const [sub] = await this.db
      .select()
      .from(userSubscriptions)
      .where(eq(userSubscriptions.userId, updated.id))
      .limit(1);
    return this.mapUser(updated, sub);
  }

  async createRefreshSession(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: string;
    deviceLabel: string | null;
  }): Promise<RefreshSessionEntity> {
    try {
      const [created] = await this.db
        .insert(refreshSessions)
        .values({
          userId: input.userId,
          familyId: input.familyId,
          tokenHash: input.tokenHash,
          expiresAt: new Date(input.expiresAt),
          deviceLabel: input.deviceLabel,
        })
        .returning();
      return this.mapRefreshSession(created);
    } catch (error) {
      mapPgError(error, 'Failed to create refresh session.');
    }
  }

  async findRefreshSessionByTokenHash(tokenHash: string): Promise<RefreshSessionEntity | null> {
    const [row] = await this.db
      .select()
      .from(refreshSessions)
      .where(eq(refreshSessions.tokenHash, tokenHash))
      .limit(1);
    return row ? this.mapRefreshSession(row) : null;
  }

  async listUserRefreshSessions(userId: string): Promise<RefreshSessionEntity[]> {
    const rows = await this.db
      .select()
      .from(refreshSessions)
      .where(and(eq(refreshSessions.userId, userId), isNull(refreshSessions.revokedAt)))
      .orderBy(desc(refreshSessions.createdAt));
    return rows.map((row) => this.mapRefreshSession(row));
  }

  async rotateRefreshSession(
    oldSessionId: string,
    replacement: {
      userId: string;
      familyId: string;
      tokenHash: string;
      expiresAt: string;
      deviceLabel: string | null;
    },
    revokedAt: string,
  ): Promise<RefreshSessionEntity> {
    return this.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(refreshSessions)
        .values({
          userId: replacement.userId,
          familyId: replacement.familyId,
          tokenHash: replacement.tokenHash,
          expiresAt: new Date(replacement.expiresAt),
          deviceLabel: replacement.deviceLabel,
        })
        .returning();

      await tx
        .update(refreshSessions)
        .set({
          revokedAt: new Date(revokedAt),
          replacedBySessionId: inserted.id,
          lastUsedAt: new Date(revokedAt),
        })
        .where(eq(refreshSessions.id, oldSessionId));

      return this.mapRefreshSession(inserted);
    });
  }

  async revokeRefreshSessionById(sessionId: string, userId: string, revokedAt: string): Promise<boolean> {
    const updated = await this.db
      .update(refreshSessions)
      .set({ revokedAt: new Date(revokedAt) })
      .where(
        and(
          eq(refreshSessions.id, sessionId),
          eq(refreshSessions.userId, userId),
          isNull(refreshSessions.revokedAt),
        ),
      )
      .returning({ id: refreshSessions.id });
    return updated.length > 0;
  }

  async revokeRefreshFamily(familyId: string, revokedAt: string): Promise<void> {
    await this.db
      .update(refreshSessions)
      .set({ revokedAt: new Date(revokedAt) })
      .where(and(eq(refreshSessions.familyId, familyId), isNull(refreshSessions.revokedAt)));
  }

  async revokeAllUserRefreshSessions(userId: string, revokedAt: string): Promise<number> {
    const updated = await this.db
      .update(refreshSessions)
      .set({ revokedAt: new Date(revokedAt) })
      .where(and(eq(refreshSessions.userId, userId), isNull(refreshSessions.revokedAt)))
      .returning({ id: refreshSessions.id });
    return updated.length;
  }

  async createAuthActionToken(input: {
    userId: string;
    purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET';
    tokenHash: string;
    expiresAt: string;
  }): Promise<AuthActionTokenEntity> {
    const [created] = await this.db
      .insert(authActionTokens)
      .values({
        userId: input.userId,
        purpose: input.purpose,
        tokenHash: input.tokenHash,
        expiresAt: new Date(input.expiresAt),
      })
      .returning();

    return {
      id: created.id,
      userId: created.userId,
      purpose: created.purpose,
      tokenHash: created.tokenHash,
      expiresAt: toRequiredIso(created.expiresAt),
      usedAt: toIso(created.usedAt),
      createdAt: toRequiredIso(created.createdAt),
    };
  }

  async findAuthActionTokenByHash(
    purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET',
    tokenHash: string,
  ): Promise<AuthActionTokenEntity | null> {
    const [row] = await this.db
      .select()
      .from(authActionTokens)
      .where(and(eq(authActionTokens.purpose, purpose), eq(authActionTokens.tokenHash, tokenHash)))
      .limit(1);

    if (!row) return null;
    return {
      id: row.id,
      userId: row.userId,
      purpose: row.purpose,
      tokenHash: row.tokenHash,
      expiresAt: toRequiredIso(row.expiresAt),
      usedAt: toIso(row.usedAt),
      createdAt: toRequiredIso(row.createdAt),
    };
  }

  async consumeAuthActionToken(tokenId: string, usedAt: string): Promise<boolean> {
    const updated = await this.db
      .update(authActionTokens)
      .set({ usedAt: new Date(usedAt) })
      .where(and(eq(authActionTokens.id, tokenId), isNull(authActionTokens.usedAt)))
      .returning({ id: authActionTokens.id });
    return updated.length > 0;
  }

  async createDefaultSubscription(userId: string): Promise<UserSubscriptionEntity> {
    try {
      const [created] = await this.db
        .insert(userSubscriptions)
        .values({
          userId,
          planCode: 'tradesmart-free',
          tier: 'FREE',
          subscriptionStatus: 'ACTIVE',
          billingInterval: 'NONE',
          autoRenew: false,
          gatewayProvider: 'unconfigured',
        })
        .returning();
      return this.mapSubscription(created);
    } catch (error) {
      mapPgError(error, 'Failed to create default subscription.');
    }
  }

  async getSubscriptionByUserId(userId: string): Promise<UserSubscriptionEntity | null> {
    const [row] = await this.db
      .select()
      .from(userSubscriptions)
      .where(eq(userSubscriptions.userId, userId))
      .limit(1);
    return row ? this.mapSubscription(row) : null;
  }

  async upsertUserSubscription(
    userId: string,
    input: {
      tier: SubscriptionTier;
      planCode: string;
      status: SubscriptionStatus;
      billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL';
      expiresAt: string | null;
    },
  ): Promise<UserSubscriptionEntity> {
    const now = new Date();
    const expiresDate = input.expiresAt ? new Date(input.expiresAt) : null;
    const [row] = await this.db
      .insert(userSubscriptions)
      .values({
        userId,
        tier: input.tier,
        planCode: input.planCode,
        subscriptionStatus: input.status,
        billingInterval: input.billingCycle,
        startedAt: now,
        expiresAt: expiresDate,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userSubscriptions.userId,
        set: {
          tier: input.tier,
          planCode: input.planCode,
          subscriptionStatus: input.status,
          billingInterval: input.billingCycle,
          expiresAt: expiresDate,
          updatedAt: now,
        },
      })
      .returning();

    return this.mapSubscription(row);
  }

  async countUserWatchlists(userId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(userWatchlists)
      .where(eq(userWatchlists.userId, userId));
    return Number(res?.total ?? 0);
  }

  private async attachItemsToWatchlists(
    lists: Array<typeof userWatchlists.$inferSelect>,
  ): Promise<WatchlistWithItems[]> {
    const results: WatchlistWithItems[] = [];
    for (const wl of lists) {
      const items = await this.db
        .select()
        .from(watchlistItems)
        .where(eq(watchlistItems.watchlistId, wl.id))
        .orderBy(asc(watchlistItems.createdAt));

      results.push({
        id: wl.id,
        userId: wl.userId,
        name: wl.name,
        createdAt: toRequiredIso(wl.createdAt),
        updatedAt: toRequiredIso(wl.updatedAt),
        items: items.map((it) => ({
          id: it.id,
          watchlistId: it.watchlistId,
          symbol: it.symbol,
          exchange: it.exchange,
          createdAt: toRequiredIso(it.createdAt),
        })),
      });
    }
    return results;
  }

  async listUserWatchlists(userId: string): Promise<WatchlistWithItems[]> {
    const lists = await this.db
      .select()
      .from(userWatchlists)
      .where(eq(userWatchlists.userId, userId))
      .orderBy(asc(userWatchlists.createdAt));
    return this.attachItemsToWatchlists(lists);
  }

  async createWatchlist(userId: string, name: string): Promise<WatchlistWithItems> {
    try {
      const [created] = await this.db
        .insert(userWatchlists)
        .values({ userId, name })
        .returning();
      return {
        id: created.id,
        userId: created.userId,
        name: created.name,
        createdAt: toRequiredIso(created.createdAt),
        updatedAt: toRequiredIso(created.updatedAt),
        items: [],
      };
    } catch (error) {
      mapPgError(error, 'Failed to create watchlist.');
    }
  }

  async getWatchlistById(watchlistId: string): Promise<WatchlistWithItems | null> {
    try {
      const [wl] = await this.db
        .select()
        .from(userWatchlists)
        .where(eq(userWatchlists.id, watchlistId))
        .limit(1);
      if (!wl) return null;
      const [hydrated] = await this.attachItemsToWatchlists([wl]);
      return hydrated ?? null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to fetch watchlist.');
    }
  }

  async renameWatchlist(
    watchlistId: string,
    userId: string,
    name: string,
  ): Promise<WatchlistWithItems | null> {
    const [updated] = await this.db
      .update(userWatchlists)
      .set({ name, updatedAt: new Date() })
      .where(and(eq(userWatchlists.id, watchlistId), eq(userWatchlists.userId, userId)))
      .returning();
    if (!updated) return null;
    const [hydrated] = await this.attachItemsToWatchlists([updated]);
    return hydrated ?? null;
  }

  async deleteWatchlist(watchlistId: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(userWatchlists)
      .where(and(eq(userWatchlists.id, watchlistId), eq(userWatchlists.userId, userId)))
      .returning({ id: userWatchlists.id });
    return deleted.length > 0;
  }

  async countWatchlistItems(watchlistId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(watchlistItems)
      .where(eq(watchlistItems.watchlistId, watchlistId));
    return Number(res?.total ?? 0);
  }

  async addWatchlistItem(
    watchlistId: string,
    item: { exchange: 'NSE' | 'BSE'; symbol: string },
  ): Promise<WatchlistItemEntity> {
    try {
      const [created] = await this.db
        .insert(watchlistItems)
        .values({
          watchlistId,
          exchange: item.exchange,
          symbol: item.symbol.toUpperCase(),
        })
        .returning();

      return {
        id: created.id,
        watchlistId: created.watchlistId,
        symbol: created.symbol,
        exchange: created.exchange,
        createdAt: toRequiredIso(created.createdAt),
      };
    } catch (error) {
      mapPgError(error, 'Failed to add symbol to watchlist.');
    }
  }

  async removeWatchlistItem(watchlistId: string, itemId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(watchlistItems)
      .where(and(eq(watchlistItems.id, itemId), eq(watchlistItems.watchlistId, watchlistId)))
      .returning({ id: watchlistItems.id });
    return deleted.length > 0;
  }

  async countUserPortfolios(userId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(portfolioTrackers)
      .where(eq(portfolioTrackers.userId, userId));
    return Number(res?.total ?? 0);
  }

  async listUserPortfolios(userId: string): Promise<PortfolioTrackerEntity[]> {
    const rows = await this.db
      .select()
      .from(portfolioTrackers)
      .where(eq(portfolioTrackers.userId, userId))
      .orderBy(asc(portfolioTrackers.createdAt));
    return rows.map((row) => this.mapPortfolio(row));
  }

  async createPortfolio(userId: string, name: string): Promise<PortfolioTrackerEntity> {
    try {
      const [created] = await this.db
        .insert(portfolioTrackers)
        .values({ userId, name })
        .returning();
      return this.mapPortfolio(created);
    } catch (error) {
      mapPgError(error, 'Failed to create portfolio.');
    }
  }

  async getPortfolioById(portfolioId: string): Promise<PortfolioTrackerEntity | null> {
    try {
      const [row] = await this.db
        .select()
        .from(portfolioTrackers)
        .where(eq(portfolioTrackers.id, portfolioId))
        .limit(1);
      return row ? this.mapPortfolio(row) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to get portfolio.');
    }
  }

  async renamePortfolio(
    portfolioId: string,
    userId: string,
    name: string,
  ): Promise<PortfolioTrackerEntity | null> {
    const [updated] = await this.db
      .update(portfolioTrackers)
      .set({ name, updatedAt: new Date() })
      .where(and(eq(portfolioTrackers.id, portfolioId), eq(portfolioTrackers.userId, userId)))
      .returning();
    return updated ? this.mapPortfolio(updated) : null;
  }

  async deletePortfolio(portfolioId: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(portfolioTrackers)
      .where(and(eq(portfolioTrackers.id, portfolioId), eq(portfolioTrackers.userId, userId)))
      .returning({ id: portfolioTrackers.id });
    return deleted.length > 0;
  }

  async countPortfolioHoldings(portfolioId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(trackedHoldings)
      .where(eq(trackedHoldings.portfolioId, portfolioId));
    return Number(res?.total ?? 0);
  }

  async listPortfolioHoldings(portfolioId: string): Promise<TrackedHoldingEntity[]> {
    const rows = await this.db
      .select()
      .from(trackedHoldings)
      .where(eq(trackedHoldings.portfolioId, portfolioId))
      .orderBy(asc(trackedHoldings.createdAt));
    return rows.map((row) => this.mapHolding(row));
  }

  async getHoldingById(holdingId: string): Promise<TrackedHoldingEntity | null> {
    try {
      const [row] = await this.db
        .select()
        .from(trackedHoldings)
        .where(eq(trackedHoldings.id, holdingId))
        .limit(1);
      return row ? this.mapHolding(row) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to fetch holding.');
    }
  }

  async addTrackedHolding(input: {
    portfolioId: string;
    exchange: 'NSE' | 'BSE';
    symbol: string;
    quantity: number;
    averagePurchasePriceInr: string;
    purchaseDate: string;
    sector: string;
    notes: string;
  }): Promise<TrackedHoldingEntity> {
    try {
      const [created] = await this.db
        .insert(trackedHoldings)
        .values({
          portfolioId: input.portfolioId,
          exchange: input.exchange,
          symbol: input.symbol.toUpperCase(),
          quantity: input.quantity.toFixed(4),
          averagePurchasePriceInr: input.averagePurchasePriceInr,
          purchaseDate: input.purchaseDate,
          sector: input.sector,
          notes: input.notes,
        })
        .returning();
      return this.mapHolding(created);
    } catch (error) {
      mapPgError(error, 'Failed to add holding.');
    }
  }

  async updateTrackedHolding(
    holdingId: string,
    portfolioId: string,
    patch: {
      quantity?: number;
      averagePurchasePriceInr?: string;
      purchaseDate?: string;
      sector?: string;
      notes?: string;
    },
  ): Promise<TrackedHoldingEntity | null> {
    try {
      const [updated] = await this.db
        .update(trackedHoldings)
        .set({
          ...(patch.quantity !== undefined ? { quantity: patch.quantity.toFixed(4) } : {}),
          ...(patch.averagePurchasePriceInr !== undefined
            ? { averagePurchasePriceInr: patch.averagePurchasePriceInr }
            : {}),
          ...(patch.purchaseDate !== undefined ? { purchaseDate: patch.purchaseDate } : {}),
          ...(patch.sector !== undefined ? { sector: patch.sector } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(eq(trackedHoldings.id, holdingId), eq(trackedHoldings.portfolioId, portfolioId)),
        )
        .returning();
      return updated ? this.mapHolding(updated) : null;
    } catch (error) {
      mapPgError(error, 'Failed to update holding.');
    }
  }

  async deleteTrackedHolding(holdingId: string, portfolioId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(trackedHoldings)
      .where(and(eq(trackedHoldings.id, holdingId), eq(trackedHoldings.portfolioId, portfolioId)))
      .returning({ id: trackedHoldings.id });
    return deleted.length > 0;
  }

  async createAuditLog(event: {
    actorUserId: string | null;
    action: string;
    resourceType: string;
    resourceId: string | null;
    ipAddress: string;
    outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
    metadata: Record<string, unknown>;
  }): Promise<AuditLogEntity> {
    const [created] = await this.db
      .insert(auditLogs)
      .values({
        actorUserId: event.actorUserId,
        action: event.action,
        resourceType: event.resourceType,
        resourceId: event.resourceId,
        ipAddress: event.ipAddress,
        outcome: event.outcome,
        metadata: event.metadata,
      })
      .returning();

    return {
      id: created.id,
      actorUserId: created.actorUserId,
      action: created.action,
      resourceType: created.resourceType,
      resourceId: created.resourceId,
      ipAddress: created.ipAddress,
      outcome: created.outcome as 'SUCCESS' | 'DENIED' | 'ERROR',
      metadata: created.metadata,
      createdAt: toRequiredIso(created.createdAt),
    };
  }
}
