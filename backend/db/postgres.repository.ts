/**
 * @fileoverview Drizzle ORM PostgreSQL repository implementation for TradeSmart AI Phase 4.
 * All SQL statements are strictly parameterized via Drizzle query builders.
 */

import { and, asc, count, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import type {
  AccountStatus,
  AiMarketSummaryEntity,
  AiResearchHistoryEntity,
  AiResearchType,
  AiUsageLogEntity,
  AiUsageStatus,
  AuditLogEntity,
  AuthActionTokenEntity,
  ConsentAuditEntry,
  ConsentStatus,
  DeliveryStatus,
  MarketReportEntity,
  MarketReportStatus,
  MarketReportType,
  NotificationCategory,
  NotificationChannel,
  NotificationDeliveryEntity,
  NotificationPreferencesEntity,
  NotificationWebhookEventEntity,
  PortfolioAlertEventEntity,
  PortfolioAlertRuleEntity,
  PortfolioAlertType,
  PortfolioPerformanceSnapshotEntity,
  PortfolioTrackerEntity,
  PortfolioTransactionEntity,
  PortfolioTransactionType,
  RefreshSessionEntity,
  ReportGenerationMode,
  RiskReportHistoryEntity,
  RiskReportType,
  SavedScreenerEntity,
  SavedScreenerFilterRule,
  ScheduledJobStatus,
  ScheduledReportJobEntity,
  ScreenerExchangeScope,
  ScreenerLogicalOperator,
  SubscriptionStatus,
  SubscriptionTier,
  TemplateApprovalStatus,
  TrackedHoldingEntity,
  UserEntity,
  UserRole,
  UserSubscriptionEntity,
  WatchlistEntity,
  WatchlistItemEntity,
  WhatsAppConsentEntity,
  WhatsAppTemplateRegistryEntity,
} from '../models/entities';
import type { DrizzlePgDb } from './client';
import {
  RepositoryError,
  type PersistenceRepository,
  type WatchlistWithItems,
} from './repository.types';
import {
  aiMarketSummaries,
  aiResearchHistory,
  aiUsageLogs,
  auditLogs,
  authActionTokens,
  marketReports,
  notificationDeliveries,
  notificationPreferences,
  notificationWebhookEvents,
  portfolioAlertEvents,
  portfolioAlertRules,
  portfolioPerformanceSnapshots,
  portfolioTrackers,
  portfolioTransactions,
  refreshSessions,
  riskReportHistory,
  savedScreeners,
  scheduledReportJobs,
  trackedHoldings,
  userSubscriptions,
  userWatchlists,
  users,
  watchlistItems,
  whatsappConsents,
  whatsappTemplateRegistry,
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
      description: row.description ?? '',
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
      tags: Array.isArray(row.tags) ? row.tags : [],
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapPortfolioTransaction(
    row: typeof portfolioTransactions.$inferSelect,
  ): PortfolioTransactionEntity {
    return {
      id: row.id,
      portfolioId: row.portfolioId,
      userId: row.userId,
      entryType: row.entryType,
      entryDate: row.entryDate,
      exchange: row.exchange,
      symbol: row.symbol,
      quantity: Number(row.quantity),
      recordedPriceInr: Number(row.recordedPriceInr).toFixed(2),
      chargesInr: Number(row.chargesInr).toFixed(2),
      cashAmountInr: row.cashAmountInr !== null ? Number(row.cashAmountInr).toFixed(2) : null,
      splitRatio: row.splitRatio !== null ? Number(row.splitRatio) : null,
      notes: row.notes,
      referenceKey: row.referenceKey,
      metadata: row.metadata ?? {},
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapPortfolioAlertRule(
    row: typeof portfolioAlertRules.$inferSelect,
  ): PortfolioAlertRuleEntity {
    return {
      id: row.id,
      portfolioId: row.portfolioId,
      userId: row.userId,
      alertType: row.alertType,
      exchange: row.exchange,
      symbol: row.symbol,
      thresholdValue: Number(row.thresholdValue),
      cooldownMinutes: row.cooldownMinutes,
      isActive: row.isActive,
      notes: row.notes,
      lastTriggeredAt: toIso(row.lastTriggeredAt),
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapPortfolioAlertEvent(
    row: typeof portfolioAlertEvents.$inferSelect,
  ): PortfolioAlertEventEntity {
    return {
      id: row.id,
      ruleId: row.ruleId,
      portfolioId: row.portfolioId,
      userId: row.userId,
      alertType: row.alertType,
      dedupeKey: row.dedupeKey,
      severity: row.severity === 'WARNING' ? 'WARNING' : 'INFO',
      title: row.title,
      message: row.message,
      observedValue: row.observedValue !== null ? Number(row.observedValue) : null,
      thresholdValue: Number(row.thresholdValue),
      dataFreshness: row.dataFreshness,
      acknowledgedAt: toIso(row.acknowledgedAt),
      triggeredAt: toRequiredIso(row.triggeredAt),
    };
  }

  private mapPortfolioPerformanceSnapshot(
    row: typeof portfolioPerformanceSnapshots.$inferSelect,
  ): PortfolioPerformanceSnapshotEntity {
    return {
      id: row.id,
      portfolioId: row.portfolioId,
      userId: row.userId,
      snapshotDate: row.snapshotDate,
      investedCapitalInr: Number(row.investedCapitalInr).toFixed(2),
      estimatedMarketValueInr:
        row.estimatedMarketValueInr !== null ? Number(row.estimatedMarketValueInr).toFixed(2) : null,
      unrealizedPnlInr:
        row.unrealizedPnlInr !== null ? Number(row.unrealizedPnlInr).toFixed(2) : null,
      realizedPnlInr: Number(row.realizedPnlInr).toFixed(2),
      dividendIncomeInr: Number(row.dividendIncomeInr).toFixed(2),
      valuationComplete: row.valuationComplete,
      dataFreshness: row.dataFreshness,
      metadata: row.metadata ?? {},
      createdAt: toRequiredIso(row.createdAt),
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

  async listUsers(
    limit: number,
    offset: number,
  ): Promise<Array<{ id: string; subscriptionTier: SubscriptionTier }>> {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const safeOffset = Math.max(0, Math.floor(offset));
    const rows = await this.db
      .select({
        userId: users.id,
        subscription: userSubscriptions,
      })
      .from(users)
      .leftJoin(userSubscriptions, eq(userSubscriptions.userId, users.id))
      .orderBy(asc(users.createdAt))
      .limit(safeLimit)
      .offset(safeOffset);

    return rows.map((row) => ({
      id: row.userId,
      subscriptionTier: resolveTierFromSubscription(row.subscription ?? undefined),
    }));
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
          notes: it.notes ?? '',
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
    item: { exchange: 'NSE' | 'BSE'; symbol: string; notes?: string },
  ): Promise<WatchlistItemEntity> {
    try {
      const [created] = await this.db
        .insert(watchlistItems)
        .values({
          watchlistId,
          exchange: item.exchange,
          symbol: item.symbol.toUpperCase(),
          notes: item.notes ?? '',
        })
        .returning();

      return {
        id: created.id,
        watchlistId: created.watchlistId,
        symbol: created.symbol,
        exchange: created.exchange,
        notes: created.notes ?? '',
        createdAt: toRequiredIso(created.createdAt),
      };
    } catch (error) {
      mapPgError(error, 'Failed to add symbol to watchlist.');
    }
  }

  async updateWatchlistItemNotes(
    watchlistId: string,
    itemId: string,
    notes: string,
  ): Promise<WatchlistItemEntity | null> {
    try {
      const [updated] = await this.db
        .update(watchlistItems)
        .set({ notes })
        .where(and(eq(watchlistItems.id, itemId), eq(watchlistItems.watchlistId, watchlistId)))
        .returning();
      if (!updated) return null;
      return {
        id: updated.id,
        watchlistId: updated.watchlistId,
        symbol: updated.symbol,
        exchange: updated.exchange,
        notes: updated.notes ?? '',
        createdAt: toRequiredIso(updated.createdAt),
      };
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to update watchlist item notes.');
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

  async createPortfolio(
    userId: string,
    name: string,
    description = '',
  ): Promise<PortfolioTrackerEntity> {
    try {
      const [created] = await this.db
        .insert(portfolioTrackers)
        .values({ userId, name, description })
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
    description?: string,
  ): Promise<PortfolioTrackerEntity | null> {
    const [updated] = await this.db
      .update(portfolioTrackers)
      .set({
        name,
        ...(description !== undefined ? { description } : {}),
        updatedAt: new Date(),
      })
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
    tags?: string[];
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
          tags: input.tags ?? [],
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
      tags?: string[];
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
          ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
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

  async countPortfolioTransactions(portfolioId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(portfolioTransactions)
      .where(eq(portfolioTransactions.portfolioId, portfolioId));
    return Number(res?.total ?? 0);
  }

  async listPortfolioTransactions(
    portfolioId: string,
    options?: {
      limit?: number;
      offset?: number;
      symbol?: string;
      entryType?: PortfolioTransactionType;
    },
  ): Promise<PortfolioTransactionEntity[]> {
    const conditions = [eq(portfolioTransactions.portfolioId, portfolioId)];
    if (options?.symbol) {
      conditions.push(eq(portfolioTransactions.symbol, options.symbol.toUpperCase()));
    }
    if (options?.entryType) {
      conditions.push(eq(portfolioTransactions.entryType, options.entryType));
    }
    const safeLimit = Math.max(1, Math.min(500, Math.floor(options?.limit ?? 200)));
    const safeOffset = Math.max(0, Math.floor(options?.offset ?? 0));
    const rows = await this.db
      .select()
      .from(portfolioTransactions)
      .where(and(...conditions))
      .orderBy(asc(portfolioTransactions.entryDate), asc(portfolioTransactions.createdAt))
      .limit(safeLimit)
      .offset(safeOffset);
    return rows.map((row) => this.mapPortfolioTransaction(row));
  }

  async getPortfolioTransactionById(
    transactionId: string,
  ): Promise<PortfolioTransactionEntity | null> {
    try {
      const [row] = await this.db
        .select()
        .from(portfolioTransactions)
        .where(eq(portfolioTransactions.id, transactionId))
        .limit(1);
      return row ? this.mapPortfolioTransaction(row) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to fetch portfolio transaction.');
    }
  }

  async createPortfolioTransaction(input: {
    portfolioId: string;
    userId: string;
    entryType: PortfolioTransactionType;
    entryDate: string;
    exchange: 'NSE' | 'BSE';
    symbol: string;
    quantity: number;
    recordedPriceInr: string;
    chargesInr: string;
    cashAmountInr: string | null;
    splitRatio: number | null;
    notes: string;
    referenceKey: string | null;
    metadata: Record<string, unknown>;
  }): Promise<PortfolioTransactionEntity> {
    try {
      const [created] = await this.db
        .insert(portfolioTransactions)
        .values({
          portfolioId: input.portfolioId,
          userId: input.userId,
          entryType: input.entryType,
          entryDate: input.entryDate,
          exchange: input.exchange,
          symbol: input.symbol.toUpperCase(),
          quantity: input.quantity.toFixed(4),
          recordedPriceInr: input.recordedPriceInr,
          chargesInr: input.chargesInr,
          cashAmountInr: input.cashAmountInr,
          splitRatio: input.splitRatio !== null ? input.splitRatio.toFixed(4) : null,
          notes: input.notes,
          referenceKey: input.referenceKey,
          metadata: input.metadata,
        })
        .returning();
      return this.mapPortfolioTransaction(created);
    } catch (error) {
      mapPgError(error, 'Failed to create portfolio transaction.');
    }
  }

  async updatePortfolioTransaction(
    transactionId: string,
    portfolioId: string,
    patch: {
      entryType?: PortfolioTransactionType;
      entryDate?: string;
      quantity?: number;
      recordedPriceInr?: string;
      chargesInr?: string;
      cashAmountInr?: string | null;
      splitRatio?: number | null;
      notes?: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<PortfolioTransactionEntity | null> {
    try {
      const [updated] = await this.db
        .update(portfolioTransactions)
        .set({
          ...(patch.entryType !== undefined ? { entryType: patch.entryType } : {}),
          ...(patch.entryDate !== undefined ? { entryDate: patch.entryDate } : {}),
          ...(patch.quantity !== undefined ? { quantity: patch.quantity.toFixed(4) } : {}),
          ...(patch.recordedPriceInr !== undefined
            ? { recordedPriceInr: patch.recordedPriceInr }
            : {}),
          ...(patch.chargesInr !== undefined ? { chargesInr: patch.chargesInr } : {}),
          ...(patch.cashAmountInr !== undefined ? { cashAmountInr: patch.cashAmountInr } : {}),
          ...(patch.splitRatio !== undefined
            ? { splitRatio: patch.splitRatio !== null ? patch.splitRatio.toFixed(4) : null }
            : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.metadata !== undefined ? { metadata: patch.metadata } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(portfolioTransactions.id, transactionId),
            eq(portfolioTransactions.portfolioId, portfolioId),
          ),
        )
        .returning();
      return updated ? this.mapPortfolioTransaction(updated) : null;
    } catch (error) {
      mapPgError(error, 'Failed to update portfolio transaction.');
    }
  }

  async deletePortfolioTransaction(transactionId: string, portfolioId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(portfolioTransactions)
      .where(
        and(
          eq(portfolioTransactions.id, transactionId),
          eq(portfolioTransactions.portfolioId, portfolioId),
        ),
      )
      .returning({ id: portfolioTransactions.id });
    return deleted.length > 0;
  }

  async countPortfolioAlertRules(portfolioId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(portfolioAlertRules)
      .where(eq(portfolioAlertRules.portfolioId, portfolioId));
    return Number(res?.total ?? 0);
  }

  async listPortfolioAlertRules(portfolioId: string): Promise<PortfolioAlertRuleEntity[]> {
    const rows = await this.db
      .select()
      .from(portfolioAlertRules)
      .where(eq(portfolioAlertRules.portfolioId, portfolioId))
      .orderBy(desc(portfolioAlertRules.createdAt));
    return rows.map((row) => this.mapPortfolioAlertRule(row));
  }

  async getPortfolioAlertRuleById(ruleId: string): Promise<PortfolioAlertRuleEntity | null> {
    try {
      const [row] = await this.db
        .select()
        .from(portfolioAlertRules)
        .where(eq(portfolioAlertRules.id, ruleId))
        .limit(1);
      return row ? this.mapPortfolioAlertRule(row) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to fetch portfolio alert rule.');
    }
  }

  async createPortfolioAlertRule(input: {
    portfolioId: string;
    userId: string;
    alertType: PortfolioAlertType;
    exchange: 'NSE' | 'BSE' | null;
    symbol: string | null;
    thresholdValue: number;
    cooldownMinutes: number;
    isActive: boolean;
    notes: string;
  }): Promise<PortfolioAlertRuleEntity> {
    try {
      const [created] = await this.db
        .insert(portfolioAlertRules)
        .values({
          portfolioId: input.portfolioId,
          userId: input.userId,
          alertType: input.alertType,
          exchange: input.exchange,
          symbol: input.symbol ? input.symbol.toUpperCase() : null,
          thresholdValue: input.thresholdValue.toFixed(4),
          cooldownMinutes: Math.max(1, Math.floor(input.cooldownMinutes)),
          isActive: input.isActive,
          notes: input.notes,
        })
        .returning();
      return this.mapPortfolioAlertRule(created);
    } catch (error) {
      mapPgError(error, 'Failed to create portfolio alert rule.');
    }
  }

  async updatePortfolioAlertRule(
    ruleId: string,
    portfolioId: string,
    patch: {
      thresholdValue?: number;
      cooldownMinutes?: number;
      isActive?: boolean;
      notes?: string;
      lastTriggeredAt?: string | null;
    },
  ): Promise<PortfolioAlertRuleEntity | null> {
    try {
      const [updated] = await this.db
        .update(portfolioAlertRules)
        .set({
          ...(patch.thresholdValue !== undefined
            ? { thresholdValue: patch.thresholdValue.toFixed(4) }
            : {}),
          ...(patch.cooldownMinutes !== undefined
            ? { cooldownMinutes: Math.max(1, Math.floor(patch.cooldownMinutes)) }
            : {}),
          ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.lastTriggeredAt !== undefined
            ? { lastTriggeredAt: patch.lastTriggeredAt ? new Date(patch.lastTriggeredAt) : null }
            : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(portfolioAlertRules.id, ruleId),
            eq(portfolioAlertRules.portfolioId, portfolioId),
          ),
        )
        .returning();
      return updated ? this.mapPortfolioAlertRule(updated) : null;
    } catch (error) {
      mapPgError(error, 'Failed to update portfolio alert rule.');
    }
  }

  async deletePortfolioAlertRule(ruleId: string, portfolioId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(portfolioAlertRules)
      .where(
        and(
          eq(portfolioAlertRules.id, ruleId),
          eq(portfolioAlertRules.portfolioId, portfolioId),
        ),
      )
      .returning({ id: portfolioAlertRules.id });
    return deleted.length > 0;
  }

  async listPortfolioAlertEvents(
    portfolioId: string,
    limit: number,
  ): Promise<PortfolioAlertEventEntity[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = await this.db
      .select()
      .from(portfolioAlertEvents)
      .where(eq(portfolioAlertEvents.portfolioId, portfolioId))
      .orderBy(desc(portfolioAlertEvents.triggeredAt))
      .limit(safeLimit);
    return rows.map((row) => this.mapPortfolioAlertEvent(row));
  }

  async createPortfolioAlertEventIfNew(input: {
    ruleId: string;
    portfolioId: string;
    userId: string;
    alertType: PortfolioAlertType;
    dedupeKey: string;
    severity: 'INFO' | 'WARNING';
    title: string;
    message: string;
    observedValue: number | null;
    thresholdValue: number;
    dataFreshness: string;
  }): Promise<{ created: boolean; event: PortfolioAlertEventEntity }> {
    const [existing] = await this.db
      .select()
      .from(portfolioAlertEvents)
      .where(
        and(
          eq(portfolioAlertEvents.ruleId, input.ruleId),
          eq(portfolioAlertEvents.dedupeKey, input.dedupeKey),
        ),
      )
      .limit(1);
    if (existing) {
      return { created: false, event: this.mapPortfolioAlertEvent(existing) };
    }
    try {
      const [created] = await this.db
        .insert(portfolioAlertEvents)
        .values({
          ruleId: input.ruleId,
          portfolioId: input.portfolioId,
          userId: input.userId,
          alertType: input.alertType,
          dedupeKey: input.dedupeKey,
          severity: input.severity,
          title: input.title,
          message: input.message,
          observedValue: input.observedValue !== null ? input.observedValue.toFixed(4) : null,
          thresholdValue: input.thresholdValue.toFixed(4),
          dataFreshness: input.dataFreshness,
        })
        .returning();
      return { created: true, event: this.mapPortfolioAlertEvent(created) };
    } catch (error) {
      const pgCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : null;
      if (pgCode === '23505') {
        const [dup] = await this.db
          .select()
          .from(portfolioAlertEvents)
          .where(
            and(
              eq(portfolioAlertEvents.ruleId, input.ruleId),
              eq(portfolioAlertEvents.dedupeKey, input.dedupeKey),
            ),
          )
          .limit(1);
        if (dup) return { created: false, event: this.mapPortfolioAlertEvent(dup) };
      }
      mapPgError(error, 'Failed to create portfolio alert event.');
    }
  }

  async upsertPortfolioPerformanceSnapshot(input: {
    portfolioId: string;
    userId: string;
    snapshotDate: string;
    investedCapitalInr: string;
    estimatedMarketValueInr: string | null;
    unrealizedPnlInr: string | null;
    realizedPnlInr: string;
    dividendIncomeInr: string;
    valuationComplete: boolean;
    dataFreshness: string;
    metadata: Record<string, unknown>;
  }): Promise<PortfolioPerformanceSnapshotEntity> {
    try {
      const [row] = await this.db
        .insert(portfolioPerformanceSnapshots)
        .values({
          portfolioId: input.portfolioId,
          userId: input.userId,
          snapshotDate: input.snapshotDate,
          investedCapitalInr: input.investedCapitalInr,
          estimatedMarketValueInr: input.estimatedMarketValueInr,
          unrealizedPnlInr: input.unrealizedPnlInr,
          realizedPnlInr: input.realizedPnlInr,
          dividendIncomeInr: input.dividendIncomeInr,
          valuationComplete: input.valuationComplete,
          dataFreshness: input.dataFreshness,
          metadata: input.metadata,
        })
        .onConflictDoUpdate({
          target: [
            portfolioPerformanceSnapshots.portfolioId,
            portfolioPerformanceSnapshots.snapshotDate,
          ],
          set: {
            investedCapitalInr: input.investedCapitalInr,
            estimatedMarketValueInr: input.estimatedMarketValueInr,
            unrealizedPnlInr: input.unrealizedPnlInr,
            realizedPnlInr: input.realizedPnlInr,
            dividendIncomeInr: input.dividendIncomeInr,
            valuationComplete: input.valuationComplete,
            dataFreshness: input.dataFreshness,
            metadata: input.metadata,
          },
        })
        .returning();
      return this.mapPortfolioPerformanceSnapshot(row);
    } catch (error) {
      mapPgError(error, 'Failed to store portfolio performance snapshot.');
    }
  }

  async listPortfolioPerformanceSnapshots(
    portfolioId: string,
    limit: number,
  ): Promise<PortfolioPerformanceSnapshotEntity[]> {
    const safeLimit = Math.max(1, Math.min(365, Math.floor(limit)));
    const rows = await this.db
      .select()
      .from(portfolioPerformanceSnapshots)
      .where(eq(portfolioPerformanceSnapshots.portfolioId, portfolioId))
      .orderBy(desc(portfolioPerformanceSnapshots.snapshotDate))
      .limit(safeLimit);
    return rows.map((row) => this.mapPortfolioPerformanceSnapshot(row));
  }

  private mapSavedScreener(row: typeof savedScreeners.$inferSelect): SavedScreenerEntity {
    return {
      id: row.id,
      userId: row.userId,
      name: row.name,
      description: row.description,
      exchangeScope: row.exchangeScope,
      logic: row.logic,
      filters: Array.isArray(row.filters) ? row.filters : [],
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  async countUserSavedScreeners(userId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(savedScreeners)
      .where(eq(savedScreeners.userId, userId));
    return Number(res?.total ?? 0);
  }

  async listUserSavedScreeners(userId: string): Promise<SavedScreenerEntity[]> {
    const rows = await this.db
      .select()
      .from(savedScreeners)
      .where(eq(savedScreeners.userId, userId))
      .orderBy(desc(savedScreeners.updatedAt));
    return rows.map((row) => this.mapSavedScreener(row));
  }

  async getSavedScreenerById(screenerId: string): Promise<SavedScreenerEntity | null> {
    try {
      const [row] = await this.db
        .select()
        .from(savedScreeners)
        .where(eq(savedScreeners.id, screenerId))
        .limit(1);
      return row ? this.mapSavedScreener(row) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to fetch saved screener.');
    }
  }

  async createSavedScreener(input: {
    userId: string;
    name: string;
    description: string;
    exchangeScope: ScreenerExchangeScope;
    logic: ScreenerLogicalOperator;
    filters: SavedScreenerFilterRule[];
  }): Promise<SavedScreenerEntity> {
    try {
      const [created] = await this.db
        .insert(savedScreeners)
        .values({
          userId: input.userId,
          name: input.name,
          description: input.description,
          exchangeScope: input.exchangeScope,
          logic: input.logic,
          filters: input.filters,
        })
        .returning();
      return this.mapSavedScreener(created);
    } catch (error) {
      mapPgError(error, 'Failed to create saved screener.');
    }
  }

  async updateSavedScreener(
    screenerId: string,
    userId: string,
    patch: {
      name?: string;
      description?: string;
      exchangeScope?: ScreenerExchangeScope;
      logic?: ScreenerLogicalOperator;
      filters?: SavedScreenerFilterRule[];
    },
  ): Promise<SavedScreenerEntity | null> {
    try {
      const [updated] = await this.db
        .update(savedScreeners)
        .set({
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.exchangeScope !== undefined ? { exchangeScope: patch.exchangeScope } : {}),
          ...(patch.logic !== undefined ? { logic: patch.logic } : {}),
          ...(patch.filters !== undefined ? { filters: patch.filters } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(savedScreeners.id, screenerId), eq(savedScreeners.userId, userId)))
        .returning();
      return updated ? this.mapSavedScreener(updated) : null;
    } catch (error) {
      mapPgError(error, 'Failed to update saved screener.');
    }
  }

  async deleteSavedScreener(screenerId: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(savedScreeners)
      .where(and(eq(savedScreeners.id, screenerId), eq(savedScreeners.userId, userId)))
      .returning({ id: savedScreeners.id });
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

  private mapAiResearchHistory(
    row: typeof aiResearchHistory.$inferSelect,
  ): AiResearchHistoryEntity {
    return {
      id: row.id,
      userId: row.userId,
      instrumentId: row.instrumentId,
      exchange: row.exchange,
      symbol: row.symbol,
      researchType: row.researchType,
      structuredResult: row.structuredResult,
      providerId: row.providerId,
      modelId: row.modelId,
      evidenceMetadata: row.evidenceMetadata,
      createdAt: toRequiredIso(row.createdAt),
    };
  }

  private mapAiUsageLog(row: typeof aiUsageLogs.$inferSelect): AiUsageLogEntity {
    return {
      id: row.id,
      userId: row.userId,
      subscriptionTier: row.subscriptionTier,
      requestType: row.requestType,
      providerId: row.providerId,
      modelId: row.modelId,
      promptTokens: row.promptTokens,
      completionTokens: row.completionTokens,
      totalTokens: row.totalTokens,
      executionTimeMs: row.executionTimeMs,
      status: row.status,
      createdAt: toRequiredIso(row.createdAt),
    };
  }

  private mapAiMarketSummary(
    row: typeof aiMarketSummaries.$inferSelect,
  ): AiMarketSummaryEntity {
    return {
      id: row.id,
      cacheKey: row.cacheKey,
      summaryType: row.summaryType,
      exchangeScope: row.exchangeScope,
      dataFingerprint: row.dataFingerprint,
      structuredResult: row.structuredResult,
      evidenceMetadata: row.evidenceMetadata,
      providerId: row.providerId,
      modelId: row.modelId,
      expiresAt: toRequiredIso(row.expiresAt),
      createdAt: toRequiredIso(row.createdAt),
    };
  }

  async createAiResearchHistory(input: {
    userId: string;
    instrumentId: string;
    exchange: 'NSE' | 'BSE';
    symbol: string;
    researchType: AiResearchType;
    structuredResult: Record<string, unknown>;
    providerId: string;
    modelId: string;
    evidenceMetadata: Record<string, unknown>;
  }): Promise<AiResearchHistoryEntity> {
    try {
      const [created] = await this.db
        .insert(aiResearchHistory)
        .values({
          userId: input.userId,
          instrumentId: input.instrumentId,
          exchange: input.exchange,
          symbol: input.symbol,
          researchType: input.researchType,
          structuredResult: input.structuredResult,
          providerId: input.providerId,
          modelId: input.modelId,
          evidenceMetadata: input.evidenceMetadata,
        })
        .returning();
      return this.mapAiResearchHistory(created);
    } catch (error) {
      mapPgError(error, 'Failed to store AI research history.');
    }
  }

  async listUserAiResearchHistory(
    userId: string,
    limit: number,
  ): Promise<AiResearchHistoryEntity[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = await this.db
      .select()
      .from(aiResearchHistory)
      .where(eq(aiResearchHistory.userId, userId))
      .orderBy(desc(aiResearchHistory.createdAt))
      .limit(safeLimit);
    return rows.map((r) => this.mapAiResearchHistory(r));
  }

  async getAiResearchHistoryById(id: string): Promise<AiResearchHistoryEntity | null> {
    try {
      const [row] = await this.db
        .select()
        .from(aiResearchHistory)
        .where(eq(aiResearchHistory.id, id))
        .limit(1);
      return row ? this.mapAiResearchHistory(row) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to fetch AI research history record.');
    }
  }

  async deleteAiResearchHistory(id: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(aiResearchHistory)
      .where(and(eq(aiResearchHistory.id, id), eq(aiResearchHistory.userId, userId)))
      .returning({ id: aiResearchHistory.id });
    return deleted.length > 0;
  }

  async createAiUsageLog(input: {
    userId: string | null;
    subscriptionTier: SubscriptionTier;
    requestType: AiResearchType;
    providerId: string;
    modelId: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    executionTimeMs: number;
    status: AiUsageStatus;
  }): Promise<AiUsageLogEntity> {
    try {
      const [created] = await this.db
        .insert(aiUsageLogs)
        .values({
          userId: input.userId,
          subscriptionTier: input.subscriptionTier,
          requestType: input.requestType,
          providerId: input.providerId,
          modelId: input.modelId,
          promptTokens: Math.max(0, Math.round(input.promptTokens)),
          completionTokens: Math.max(0, Math.round(input.completionTokens)),
          totalTokens: Math.max(0, Math.round(input.totalTokens)),
          executionTimeMs: Math.max(0, Math.round(input.executionTimeMs)),
          status: input.status,
        })
        .returning();
      return this.mapAiUsageLog(created);
    } catch (error) {
      mapPgError(error, 'Failed to record AI usage log.');
    }
  }

  async countUserDailyAiRequests(userId: string, sinceIso: string): Promise<number> {
    const sinceDate = new Date(sinceIso);
    const [res] = await this.db
      .select({ total: count() })
      .from(aiUsageLogs)
      .where(
        and(
          eq(aiUsageLogs.userId, userId),
          eq(aiUsageLogs.status, 'SUCCESS'),
          gte(aiUsageLogs.createdAt, sinceDate),
        ),
      );
    return Number(res?.total ?? 0);
  }

  async getUserAiUsageSummary(
    userId: string,
    sinceIso: string,
  ): Promise<{
    dailyCount: number;
    totalRequests: number;
    totalTokensToday: number;
    recentLogs: AiUsageLogEntity[];
  }> {
    const sinceDate = new Date(sinceIso);
    const [allCountRow] = await this.db
      .select({ total: count() })
      .from(aiUsageLogs)
      .where(eq(aiUsageLogs.userId, userId));

    const todayLogs = await this.db
      .select()
      .from(aiUsageLogs)
      .where(and(eq(aiUsageLogs.userId, userId), gte(aiUsageLogs.createdAt, sinceDate)))
      .orderBy(desc(aiUsageLogs.createdAt))
      .limit(200);

    const recentRows = await this.db
      .select()
      .from(aiUsageLogs)
      .where(eq(aiUsageLogs.userId, userId))
      .orderBy(desc(aiUsageLogs.createdAt))
      .limit(20);

    const dailyCount = todayLogs.filter((l) => l.status === 'SUCCESS').length;
    const totalTokensToday = todayLogs.reduce((acc, l) => acc + l.totalTokens, 0);

    return {
      dailyCount,
      totalRequests: Number(allCountRow?.total ?? 0),
      totalTokensToday,
      recentLogs: recentRows.map((r) => this.mapAiUsageLog(r)),
    };
  }

  async getCachedAiMarketSummary(cacheKey: string): Promise<AiMarketSummaryEntity | null> {
    const [row] = await this.db
      .select()
      .from(aiMarketSummaries)
      .where(eq(aiMarketSummaries.cacheKey, cacheKey))
      .limit(1);
    return row ? this.mapAiMarketSummary(row) : null;
  }

  async upsertCachedAiMarketSummary(input: {
    cacheKey: string;
    summaryType: 'DAILY_MARKET_SUMMARY' | 'MARKET_TREND_ANALYSIS';
    exchangeScope: ScreenerExchangeScope;
    dataFingerprint: string;
    structuredResult: Record<string, unknown>;
    evidenceMetadata: Record<string, unknown>;
    providerId: string;
    modelId: string;
    expiresAt: string;
  }): Promise<AiMarketSummaryEntity> {
    const now = new Date();
    const expiresDate = new Date(input.expiresAt);
    const [row] = await this.db
      .insert(aiMarketSummaries)
      .values({
        cacheKey: input.cacheKey,
        summaryType: input.summaryType,
        exchangeScope: input.exchangeScope,
        dataFingerprint: input.dataFingerprint,
        structuredResult: input.structuredResult,
        evidenceMetadata: input.evidenceMetadata,
        providerId: input.providerId,
        modelId: input.modelId,
        expiresAt: expiresDate,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: aiMarketSummaries.cacheKey,
        set: {
          dataFingerprint: input.dataFingerprint,
          structuredResult: input.structuredResult,
          evidenceMetadata: input.evidenceMetadata,
          providerId: input.providerId,
          modelId: input.modelId,
          expiresAt: expiresDate,
          createdAt: now,
        },
      })
      .returning();
    return this.mapAiMarketSummary(row);
  }

  private mapRiskReportHistory(
    row: typeof riskReportHistory.$inferSelect,
  ): RiskReportHistoryEntity {
    return {
      id: row.id,
      userId: row.userId,
      reportType: row.reportType,
      title: row.title,
      subjectKey: row.subjectKey,
      portfolioId: row.portfolioId,
      summaryMetrics: row.summaryMetrics,
      fullReport: row.fullReport,
      calculationMetadata: row.calculationMetadata,
      createdAt: toRequiredIso(row.createdAt),
    };
  }

  async createRiskReportHistory(input: {
    userId: string;
    reportType: RiskReportType;
    title: string;
    subjectKey: string;
    portfolioId: string | null;
    summaryMetrics: Record<string, unknown>;
    fullReport: Record<string, unknown>;
    calculationMetadata: Record<string, unknown>;
  }): Promise<RiskReportHistoryEntity> {
    try {
      const [created] = await this.db
        .insert(riskReportHistory)
        .values({
          userId: input.userId,
          reportType: input.reportType,
          title: input.title,
          subjectKey: input.subjectKey,
          portfolioId: input.portfolioId,
          summaryMetrics: input.summaryMetrics,
          fullReport: input.fullReport,
          calculationMetadata: input.calculationMetadata,
        })
        .returning();
      return this.mapRiskReportHistory(created);
    } catch (error) {
      mapPgError(error, 'Failed to store risk report history.');
    }
  }

  async listUserRiskReportHistory(
    userId: string,
    limit: number,
  ): Promise<RiskReportHistoryEntity[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = await this.db
      .select()
      .from(riskReportHistory)
      .where(eq(riskReportHistory.userId, userId))
      .orderBy(desc(riskReportHistory.createdAt))
      .limit(safeLimit);
    return rows.map((r) => this.mapRiskReportHistory(r));
  }

  async getRiskReportHistoryById(id: string): Promise<RiskReportHistoryEntity | null> {
    try {
      const [row] = await this.db
        .select()
        .from(riskReportHistory)
        .where(eq(riskReportHistory.id, id))
        .limit(1);
      return row ? this.mapRiskReportHistory(row) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to fetch risk report history record.');
    }
  }

  async deleteRiskReportHistory(id: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(riskReportHistory)
      .where(and(eq(riskReportHistory.id, id), eq(riskReportHistory.userId, userId)))
      .returning({ id: riskReportHistory.id });
    return deleted.length > 0;
  }

  private mapMarketReport(row: typeof marketReports.$inferSelect): MarketReportEntity {
    return {
      id: row.id,
      reportType: row.reportType,
      reportDateIst: row.reportDateIst,
      scheduleKey: row.scheduleKey,
      status: row.status,
      generationMode: row.generationMode,
      sessionStatus: row.sessionStatus,
      dataFreshness: row.dataFreshness,
      providerId: row.providerId,
      feedMode: row.feedMode,
      dataTimestamp: toIso(row.dataTimestamp),
      expiresAt: toRequiredIso(row.expiresAt),
      summaryHeadline: row.summaryHeadline,
      reportPayload: row.reportPayload ?? {},
      aiMetadata: row.aiMetadata ?? {},
      createdByUserId: row.createdByUserId,
      createdAt: toRequiredIso(row.createdAt),
    };
  }

  private mapScheduledReportJob(
    row: typeof scheduledReportJobs.$inferSelect,
  ): ScheduledReportJobEntity {
    return {
      id: row.id,
      jobKey: row.jobKey,
      reportType: row.reportType,
      scheduledForIst: row.scheduledForIst,
      istDate: row.istDate,
      status: row.status,
      attemptCount: row.attemptCount,
      maxAttempts: row.maxAttempts,
      nextRetryAt: toIso(row.nextRetryAt),
      startedAt: toIso(row.startedAt),
      completedAt: toIso(row.completedAt),
      reportId: row.reportId,
      lastErrorCode: row.lastErrorCode,
      lastErrorMessage: row.lastErrorMessage,
      metadata: row.metadata ?? {},
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapNotificationPreferences(
    row: typeof notificationPreferences.$inferSelect,
  ): NotificationPreferencesEntity {
    return {
      id: row.id,
      userId: row.userId,
      inAppEnabled: row.inAppEnabled,
      whatsappEnabled: row.whatsappEnabled,
      dailyMarketReports: row.dailyMarketReports,
      preMarketReports: row.preMarketReports,
      postMarketReports: row.postMarketReports,
      weeklyReports: row.weeklyReports,
      watchlistAlerts: row.watchlistAlerts,
      portfolioAlerts: row.portfolioAlerts,
      riskNotifications: row.riskNotifications,
      systemNotifications: row.systemNotifications,
      quietHoursIst: row.quietHoursIst,
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapWhatsAppConsent(row: typeof whatsappConsents.$inferSelect): WhatsAppConsentEntity {
    return {
      id: row.id,
      userId: row.userId,
      phoneHash: row.phoneHash,
      phoneEncrypted: row.phoneEncrypted,
      phoneMasked: row.phoneMasked,
      phoneVerified: row.phoneVerified,
      verificationCodeHash: row.verificationCodeHash,
      verificationExpiresAt: toIso(row.verificationExpiresAt),
      verificationAttempts: row.verificationAttempts,
      phoneVerifiedAt: toIso(row.phoneVerifiedAt),
      consentStatus: row.consentStatus,
      consentGiven: row.consentGiven,
      consentTimestamp: toIso(row.consentTimestamp),
      consentSource: row.consentSource,
      consentVersion: row.consentVersion,
      selectedCategories: Array.isArray(row.selectedCategories)
        ? (row.selectedCategories as NotificationCategory[])
        : [],
      optOutStatus: row.optOutStatus,
      revokedAt: toIso(row.revokedAt),
      auditHistory: Array.isArray(row.auditHistory)
        ? (row.auditHistory as unknown as ConsentAuditEntry[])
        : [],
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapWhatsAppTemplate(
    row: typeof whatsappTemplateRegistry.$inferSelect,
  ): WhatsAppTemplateRegistryEntity {
    return {
      id: row.id,
      templateId: row.templateId,
      templateName: row.templateName,
      language: row.language,
      category: row.category,
      approvalStatus: row.approvalStatus,
      templateVersion: row.templateVersion,
      variableSchema: row.variableSchema ?? {},
      bodyPreview: row.bodyPreview,
      providerTemplateRef: row.providerTemplateRef,
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapNotificationDelivery(
    row: typeof notificationDeliveries.$inferSelect,
  ): NotificationDeliveryEntity {
    return {
      id: row.id,
      userId: row.userId,
      channel: row.channel,
      category: row.category,
      title: row.title,
      message: row.message,
      templateId: row.templateId,
      destinationRef: row.destinationRef,
      idempotencyKey: row.idempotencyKey,
      payloadMetadata: row.payloadMetadata ?? {},
      deliveryStatus: row.deliveryStatus,
      providerMessageId: row.providerMessageId,
      attemptCount: row.attemptCount,
      maxAttempts: row.maxAttempts,
      nextRetryAt: toIso(row.nextRetryAt),
      expiresAt: toIso(row.expiresAt),
      readAt: toIso(row.readAt),
      sentAt: toIso(row.sentAt),
      deliveredAt: toIso(row.deliveredAt),
      failedAt: toIso(row.failedAt),
      lastErrorCategory: row.lastErrorCategory,
      lastErrorMessage: row.lastErrorMessage,
      createdAt: toRequiredIso(row.createdAt),
      updatedAt: toRequiredIso(row.updatedAt),
    };
  }

  private mapWebhookEvent(
    row: typeof notificationWebhookEvents.$inferSelect,
  ): NotificationWebhookEventEntity {
    return {
      id: row.id,
      providerId: row.providerId,
      eventId: row.eventId,
      providerMessageId: row.providerMessageId,
      eventType: row.eventType,
      signatureValid: row.signatureValid,
      eventTimestamp: toRequiredIso(row.eventTimestamp),
      processingStatus: row.processingStatus as NotificationWebhookEventEntity['processingStatus'],
      payloadSanitized: row.payloadSanitized ?? {},
      receivedAt: toRequiredIso(row.receivedAt),
    };
  }

  async createOrGetMarketReportByScheduleKey(input: {
    reportType: MarketReportType;
    reportDateIst: string;
    scheduleKey: string;
    status: MarketReportStatus;
    generationMode: ReportGenerationMode;
    sessionStatus: string;
    dataFreshness: string;
    providerId: string;
    feedMode: string;
    dataTimestamp: string | null;
    expiresAt: string;
    summaryHeadline: string;
    reportPayload: Record<string, unknown>;
    aiMetadata: Record<string, unknown>;
    createdByUserId: string | null;
  }): Promise<{ created: boolean; report: MarketReportEntity }> {
    const [existing] = await this.db
      .select()
      .from(marketReports)
      .where(eq(marketReports.scheduleKey, input.scheduleKey))
      .limit(1);
    if (existing) {
      return { created: false, report: this.mapMarketReport(existing) };
    }
    try {
      const [created] = await this.db
        .insert(marketReports)
        .values({
          reportType: input.reportType,
          reportDateIst: input.reportDateIst,
          scheduleKey: input.scheduleKey,
          status: input.status,
          generationMode: input.generationMode,
          sessionStatus: input.sessionStatus,
          dataFreshness: input.dataFreshness,
          providerId: input.providerId,
          feedMode: input.feedMode,
          dataTimestamp: input.dataTimestamp ? new Date(input.dataTimestamp) : null,
          expiresAt: new Date(input.expiresAt),
          summaryHeadline: input.summaryHeadline,
          reportPayload: input.reportPayload,
          aiMetadata: input.aiMetadata,
          createdByUserId: input.createdByUserId,
        })
        .returning();
      return { created: true, report: this.mapMarketReport(created) };
    } catch (error) {
      const pgCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : null;
      if (pgCode === '23505') {
        const [dup] = await this.db
          .select()
          .from(marketReports)
          .where(eq(marketReports.scheduleKey, input.scheduleKey))
          .limit(1);
        if (dup) return { created: false, report: this.mapMarketReport(dup) };
      }
      mapPgError(error, 'Failed to store market report.');
    }
  }

  async upsertMarketReport(input: {
    reportType: MarketReportType;
    reportDateIst: string;
    scheduleKey: string;
    status: MarketReportStatus;
    generationMode: ReportGenerationMode;
    sessionStatus: string;
    dataFreshness: string;
    providerId: string;
    feedMode: string;
    dataTimestamp: string | null;
    expiresAt: string;
    summaryHeadline: string;
    reportPayload: Record<string, unknown>;
    aiMetadata: Record<string, unknown>;
    createdByUserId: string | null;
  }): Promise<MarketReportEntity> {
    try {
      const [row] = await this.db
        .insert(marketReports)
        .values({
          reportType: input.reportType,
          reportDateIst: input.reportDateIst,
          scheduleKey: input.scheduleKey,
          status: input.status,
          generationMode: input.generationMode,
          sessionStatus: input.sessionStatus,
          dataFreshness: input.dataFreshness,
          providerId: input.providerId,
          feedMode: input.feedMode,
          dataTimestamp: input.dataTimestamp ? new Date(input.dataTimestamp) : null,
          expiresAt: new Date(input.expiresAt),
          summaryHeadline: input.summaryHeadline,
          reportPayload: input.reportPayload,
          aiMetadata: input.aiMetadata,
          createdByUserId: input.createdByUserId,
        })
        .onConflictDoUpdate({
          target: marketReports.scheduleKey,
          set: {
            status: input.status,
            generationMode: input.generationMode,
            sessionStatus: input.sessionStatus,
            dataFreshness: input.dataFreshness,
            providerId: input.providerId,
            feedMode: input.feedMode,
            dataTimestamp: input.dataTimestamp ? new Date(input.dataTimestamp) : null,
            expiresAt: new Date(input.expiresAt),
            summaryHeadline: input.summaryHeadline,
            reportPayload: input.reportPayload,
            aiMetadata: input.aiMetadata,
          },
        })
        .returning();
      return this.mapMarketReport(row);
    } catch (error) {
      mapPgError(error, 'Failed to upsert market report.');
    }
  }

  async listMarketReports(options?: {
    reportType?: MarketReportType;
    limit?: number;
    offset?: number;
  }): Promise<MarketReportEntity[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(options?.limit ?? 20)));
    const safeOffset = Math.max(0, Math.floor(options?.offset ?? 0));
    const rows = await this.db
      .select()
      .from(marketReports)
      .where(options?.reportType ? eq(marketReports.reportType, options.reportType) : undefined)
      .orderBy(desc(marketReports.createdAt))
      .limit(safeLimit)
      .offset(safeOffset);
    return rows.map((row) => this.mapMarketReport(row));
  }

  async getMarketReportById(reportId: string): Promise<MarketReportEntity | null> {
    try {
      const [row] = await this.db
        .select()
        .from(marketReports)
        .where(eq(marketReports.id, reportId))
        .limit(1);
      return row ? this.mapMarketReport(row) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to fetch market report.');
    }
  }

  async getLatestMarketReport(reportType?: MarketReportType): Promise<MarketReportEntity | null> {
    const [row] = await this.db
      .select()
      .from(marketReports)
      .where(reportType ? eq(marketReports.reportType, reportType) : undefined)
      .orderBy(desc(marketReports.createdAt))
      .limit(1);
    return row ? this.mapMarketReport(row) : null;
  }

  async createOrAcquireScheduledReportJob(input: {
    jobKey: string;
    reportType: MarketReportType;
    scheduledForIst: string;
    istDate: string;
    maxAttempts: number;
    metadata?: Record<string, unknown>;
  }): Promise<{ acquired: boolean; job: ScheduledReportJobEntity }> {
    const [existing] = await this.db
      .select()
      .from(scheduledReportJobs)
      .where(eq(scheduledReportJobs.jobKey, input.jobKey))
      .limit(1);
    if (existing) {
      return { acquired: false, job: this.mapScheduledReportJob(existing) };
    }
    try {
      const [created] = await this.db
        .insert(scheduledReportJobs)
        .values({
          jobKey: input.jobKey,
          reportType: input.reportType,
          scheduledForIst: input.scheduledForIst,
          istDate: input.istDate,
          status: 'RUNNING',
          attemptCount: 1,
          maxAttempts: Math.max(1, Math.floor(input.maxAttempts)),
          startedAt: new Date(),
          metadata: input.metadata ?? {},
        })
        .returning();
      return { acquired: true, job: this.mapScheduledReportJob(created) };
    } catch (error) {
      const pgCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : null;
      if (pgCode === '23505') {
        const [dup] = await this.db
          .select()
          .from(scheduledReportJobs)
          .where(eq(scheduledReportJobs.jobKey, input.jobKey))
          .limit(1);
        if (dup) return { acquired: false, job: this.mapScheduledReportJob(dup) };
      }
      mapPgError(error, 'Failed to acquire scheduled report job.');
    }
  }

  async updateScheduledReportJob(
    jobId: string,
    patch: {
      status?: ScheduledJobStatus;
      attemptCount?: number;
      nextRetryAt?: string | null;
      startedAt?: string | null;
      completedAt?: string | null;
      reportId?: string | null;
      lastErrorCode?: string | null;
      lastErrorMessage?: string | null;
      metadata?: Record<string, unknown>;
    },
  ): Promise<ScheduledReportJobEntity | null> {
    const [updated] = await this.db
      .update(scheduledReportJobs)
      .set({
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.attemptCount !== undefined ? { attemptCount: patch.attemptCount } : {}),
        ...(patch.nextRetryAt !== undefined
          ? { nextRetryAt: patch.nextRetryAt ? new Date(patch.nextRetryAt) : null }
          : {}),
        ...(patch.startedAt !== undefined
          ? { startedAt: patch.startedAt ? new Date(patch.startedAt) : null }
          : {}),
        ...(patch.completedAt !== undefined
          ? { completedAt: patch.completedAt ? new Date(patch.completedAt) : null }
          : {}),
        ...(patch.reportId !== undefined ? { reportId: patch.reportId } : {}),
        ...(patch.lastErrorCode !== undefined ? { lastErrorCode: patch.lastErrorCode } : {}),
        ...(patch.lastErrorMessage !== undefined
          ? { lastErrorMessage: patch.lastErrorMessage }
          : {}),
        ...(patch.metadata !== undefined ? { metadata: patch.metadata } : {}),
        updatedAt: new Date(),
      })
      .where(eq(scheduledReportJobs.id, jobId))
      .returning();
    return updated ? this.mapScheduledReportJob(updated) : null;
  }

  async listScheduledReportJobs(limit: number): Promise<ScheduledReportJobEntity[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = await this.db
      .select()
      .from(scheduledReportJobs)
      .orderBy(desc(scheduledReportJobs.createdAt))
      .limit(safeLimit);
    return rows.map((row) => this.mapScheduledReportJob(row));
  }

  async getScheduledReportJobByKey(jobKey: string): Promise<ScheduledReportJobEntity | null> {
    const [row] = await this.db
      .select()
      .from(scheduledReportJobs)
      .where(eq(scheduledReportJobs.jobKey, jobKey))
      .limit(1);
    return row ? this.mapScheduledReportJob(row) : null;
  }

  async getNotificationPreferences(userId: string): Promise<NotificationPreferencesEntity | null> {
    const [row] = await this.db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId))
      .limit(1);
    return row ? this.mapNotificationPreferences(row) : null;
  }

  async upsertNotificationPreferences(
    userId: string,
    patch: Partial<{
      inAppEnabled: boolean;
      whatsappEnabled: boolean;
      dailyMarketReports: boolean;
      preMarketReports: boolean;
      postMarketReports: boolean;
      weeklyReports: boolean;
      watchlistAlerts: boolean;
      portfolioAlerts: boolean;
      riskNotifications: boolean;
      systemNotifications: boolean;
      quietHoursIst: string | null;
    }>,
  ): Promise<NotificationPreferencesEntity> {
    const now = new Date();
    const [row] = await this.db
      .insert(notificationPreferences)
      .values({
        userId,
        inAppEnabled: patch.inAppEnabled ?? true,
        whatsappEnabled: patch.whatsappEnabled ?? false,
        dailyMarketReports: patch.dailyMarketReports ?? true,
        preMarketReports: patch.preMarketReports ?? false,
        postMarketReports: patch.postMarketReports ?? true,
        weeklyReports: patch.weeklyReports ?? true,
        watchlistAlerts: patch.watchlistAlerts ?? true,
        portfolioAlerts: patch.portfolioAlerts ?? true,
        riskNotifications: patch.riskNotifications ?? true,
        systemNotifications: patch.systemNotifications ?? true,
        quietHoursIst: patch.quietHoursIst ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: notificationPreferences.userId,
        set: {
          ...(patch.inAppEnabled !== undefined ? { inAppEnabled: patch.inAppEnabled } : {}),
          ...(patch.whatsappEnabled !== undefined
            ? { whatsappEnabled: patch.whatsappEnabled }
            : {}),
          ...(patch.dailyMarketReports !== undefined
            ? { dailyMarketReports: patch.dailyMarketReports }
            : {}),
          ...(patch.preMarketReports !== undefined
            ? { preMarketReports: patch.preMarketReports }
            : {}),
          ...(patch.postMarketReports !== undefined
            ? { postMarketReports: patch.postMarketReports }
            : {}),
          ...(patch.weeklyReports !== undefined ? { weeklyReports: patch.weeklyReports } : {}),
          ...(patch.watchlistAlerts !== undefined
            ? { watchlistAlerts: patch.watchlistAlerts }
            : {}),
          ...(patch.portfolioAlerts !== undefined
            ? { portfolioAlerts: patch.portfolioAlerts }
            : {}),
          ...(patch.riskNotifications !== undefined
            ? { riskNotifications: patch.riskNotifications }
            : {}),
          ...(patch.systemNotifications !== undefined
            ? { systemNotifications: patch.systemNotifications }
            : {}),
          ...(patch.quietHoursIst !== undefined ? { quietHoursIst: patch.quietHoursIst } : {}),
          updatedAt: now,
        },
      })
      .returning();
    return this.mapNotificationPreferences(row);
  }

  async getWhatsAppConsentByUserId(userId: string): Promise<WhatsAppConsentEntity | null> {
    const [row] = await this.db
      .select()
      .from(whatsappConsents)
      .where(eq(whatsappConsents.userId, userId))
      .limit(1);
    return row ? this.mapWhatsAppConsent(row) : null;
  }

  async findWhatsAppConsentsByPhoneHash(phoneHash: string): Promise<WhatsAppConsentEntity[]> {
    const rows = await this.db
      .select()
      .from(whatsappConsents)
      .where(eq(whatsappConsents.phoneHash, phoneHash));
    return rows.map((row) => this.mapWhatsAppConsent(row));
  }

  async upsertWhatsAppConsent(input: {
    userId: string;
    phoneHash: string;
    phoneEncrypted: string;
    phoneMasked: string;
    phoneVerified: boolean;
    verificationCodeHash: string | null;
    verificationExpiresAt: string | null;
    verificationAttempts: number;
    phoneVerifiedAt: string | null;
    consentStatus: ConsentStatus;
    consentGiven: boolean;
    consentTimestamp: string | null;
    consentSource: string | null;
    consentVersion: string;
    selectedCategories: NotificationCategory[];
    optOutStatus: boolean;
    revokedAt: string | null;
    auditHistory: ConsentAuditEntry[];
  }): Promise<WhatsAppConsentEntity> {
    const now = new Date();
    const [row] = await this.db
      .insert(whatsappConsents)
      .values({
        userId: input.userId,
        phoneHash: input.phoneHash,
        phoneEncrypted: input.phoneEncrypted,
        phoneMasked: input.phoneMasked,
        phoneVerified: input.phoneVerified,
        verificationCodeHash: input.verificationCodeHash,
        verificationExpiresAt: input.verificationExpiresAt
          ? new Date(input.verificationExpiresAt)
          : null,
        verificationAttempts: input.verificationAttempts,
        phoneVerifiedAt: input.phoneVerifiedAt ? new Date(input.phoneVerifiedAt) : null,
        consentStatus: input.consentStatus,
        consentGiven: input.consentGiven,
        consentTimestamp: input.consentTimestamp ? new Date(input.consentTimestamp) : null,
        consentSource: input.consentSource,
        consentVersion: input.consentVersion,
        selectedCategories: input.selectedCategories,
        optOutStatus: input.optOutStatus,
        revokedAt: input.revokedAt ? new Date(input.revokedAt) : null,
        auditHistory: input.auditHistory as unknown as Array<Record<string, unknown>>,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: whatsappConsents.userId,
        set: {
          phoneHash: input.phoneHash,
          phoneEncrypted: input.phoneEncrypted,
          phoneMasked: input.phoneMasked,
          phoneVerified: input.phoneVerified,
          verificationCodeHash: input.verificationCodeHash,
          verificationExpiresAt: input.verificationExpiresAt
            ? new Date(input.verificationExpiresAt)
            : null,
          verificationAttempts: input.verificationAttempts,
          phoneVerifiedAt: input.phoneVerifiedAt ? new Date(input.phoneVerifiedAt) : null,
          consentStatus: input.consentStatus,
          consentGiven: input.consentGiven,
          consentTimestamp: input.consentTimestamp ? new Date(input.consentTimestamp) : null,
          consentSource: input.consentSource,
          consentVersion: input.consentVersion,
          selectedCategories: input.selectedCategories,
          optOutStatus: input.optOutStatus,
          revokedAt: input.revokedAt ? new Date(input.revokedAt) : null,
          auditHistory: input.auditHistory as unknown as Array<Record<string, unknown>>,
          updatedAt: now,
        },
      })
      .returning();
    return this.mapWhatsAppConsent(row);
  }

  async deleteWhatsAppConsent(userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(whatsappConsents)
      .where(eq(whatsappConsents.userId, userId))
      .returning({ id: whatsappConsents.id });
    return deleted.length > 0;
  }

  async listWhatsAppTemplates(): Promise<WhatsAppTemplateRegistryEntity[]> {
    const rows = await this.db
      .select()
      .from(whatsappTemplateRegistry)
      .orderBy(asc(whatsappTemplateRegistry.templateName));
    return rows.map((row) => this.mapWhatsAppTemplate(row));
  }

  async getWhatsAppTemplate(
    templateId: string,
    language = 'en',
  ): Promise<WhatsAppTemplateRegistryEntity | null> {
    const [row] = await this.db
      .select()
      .from(whatsappTemplateRegistry)
      .where(
        and(
          eq(whatsappTemplateRegistry.templateId, templateId),
          eq(whatsappTemplateRegistry.language, language),
        ),
      )
      .orderBy(desc(whatsappTemplateRegistry.updatedAt))
      .limit(1);
    return row ? this.mapWhatsAppTemplate(row) : null;
  }

  async upsertWhatsAppTemplate(input: {
    templateId: string;
    templateName: string;
    language: string;
    category: string;
    approvalStatus: TemplateApprovalStatus;
    templateVersion: string;
    variableSchema: Record<string, unknown>;
    bodyPreview: string;
    providerTemplateRef: string | null;
  }): Promise<WhatsAppTemplateRegistryEntity> {
    const now = new Date();
    const [row] = await this.db
      .insert(whatsappTemplateRegistry)
      .values({
        templateId: input.templateId,
        templateName: input.templateName,
        language: input.language,
        category: input.category,
        approvalStatus: input.approvalStatus,
        templateVersion: input.templateVersion,
        variableSchema: input.variableSchema,
        bodyPreview: input.bodyPreview,
        providerTemplateRef: input.providerTemplateRef,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          whatsappTemplateRegistry.templateId,
          whatsappTemplateRegistry.language,
          whatsappTemplateRegistry.templateVersion,
        ],
        set: {
          templateName: input.templateName,
          category: input.category,
          approvalStatus: input.approvalStatus,
          variableSchema: input.variableSchema,
          bodyPreview: input.bodyPreview,
          providerTemplateRef: input.providerTemplateRef,
          updatedAt: now,
        },
      })
      .returning();
    return this.mapWhatsAppTemplate(row);
  }

  async createNotificationDeliveryIdempotent(input: {
    userId: string;
    channel: NotificationChannel;
    category: NotificationCategory;
    title: string;
    message: string;
    templateId: string | null;
    destinationRef: string | null;
    idempotencyKey: string;
    payloadMetadata: Record<string, unknown>;
    deliveryStatus: DeliveryStatus;
    maxAttempts: number;
    expiresAt: string | null;
  }): Promise<{ created: boolean; delivery: NotificationDeliveryEntity }> {
    const [existing] = await this.db
      .select()
      .from(notificationDeliveries)
      .where(
        and(
          eq(notificationDeliveries.userId, input.userId),
          eq(notificationDeliveries.channel, input.channel),
          eq(notificationDeliveries.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);
    if (existing) {
      return { created: false, delivery: this.mapNotificationDelivery(existing) };
    }
    try {
      const [created] = await this.db
        .insert(notificationDeliveries)
        .values({
          userId: input.userId,
          channel: input.channel,
          category: input.category,
          title: input.title,
          message: input.message,
          templateId: input.templateId,
          destinationRef: input.destinationRef,
          idempotencyKey: input.idempotencyKey,
          payloadMetadata: input.payloadMetadata,
          deliveryStatus: input.deliveryStatus,
          maxAttempts: Math.max(1, Math.floor(input.maxAttempts)),
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        })
        .returning();
      return { created: true, delivery: this.mapNotificationDelivery(created) };
    } catch (error) {
      const pgCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : null;
      if (pgCode === '23505') {
        const [dup] = await this.db
          .select()
          .from(notificationDeliveries)
          .where(
            and(
              eq(notificationDeliveries.userId, input.userId),
              eq(notificationDeliveries.channel, input.channel),
              eq(notificationDeliveries.idempotencyKey, input.idempotencyKey),
            ),
          )
          .limit(1);
        if (dup) return { created: false, delivery: this.mapNotificationDelivery(dup) };
      }
      mapPgError(error, 'Failed to enqueue notification delivery.');
    }
  }

  async updateNotificationDelivery(
    deliveryId: string,
    patch: Partial<{
      deliveryStatus: DeliveryStatus;
      providerMessageId: string | null;
      attemptCount: number;
      nextRetryAt: string | null;
      readAt: string | null;
      sentAt: string | null;
      deliveredAt: string | null;
      failedAt: string | null;
      lastErrorCategory: string | null;
      lastErrorMessage: string | null;
    }>,
  ): Promise<NotificationDeliveryEntity | null> {
    const [updated] = await this.db
      .update(notificationDeliveries)
      .set({
        ...(patch.deliveryStatus !== undefined ? { deliveryStatus: patch.deliveryStatus } : {}),
        ...(patch.providerMessageId !== undefined
          ? { providerMessageId: patch.providerMessageId }
          : {}),
        ...(patch.attemptCount !== undefined ? { attemptCount: patch.attemptCount } : {}),
        ...(patch.nextRetryAt !== undefined
          ? { nextRetryAt: patch.nextRetryAt ? new Date(patch.nextRetryAt) : null }
          : {}),
        ...(patch.readAt !== undefined ? { readAt: patch.readAt ? new Date(patch.readAt) : null } : {}),
        ...(patch.sentAt !== undefined ? { sentAt: patch.sentAt ? new Date(patch.sentAt) : null } : {}),
        ...(patch.deliveredAt !== undefined
          ? { deliveredAt: patch.deliveredAt ? new Date(patch.deliveredAt) : null }
          : {}),
        ...(patch.failedAt !== undefined
          ? { failedAt: patch.failedAt ? new Date(patch.failedAt) : null }
          : {}),
        ...(patch.lastErrorCategory !== undefined
          ? { lastErrorCategory: patch.lastErrorCategory }
          : {}),
        ...(patch.lastErrorMessage !== undefined
          ? { lastErrorMessage: patch.lastErrorMessage }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(notificationDeliveries.id, deliveryId))
      .returning();
    return updated ? this.mapNotificationDelivery(updated) : null;
  }

  async getNotificationDeliveryById(
    deliveryId: string,
  ): Promise<NotificationDeliveryEntity | null> {
    try {
      const [row] = await this.db
        .select()
        .from(notificationDeliveries)
        .where(eq(notificationDeliveries.id, deliveryId))
        .limit(1);
      return row ? this.mapNotificationDelivery(row) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to fetch notification delivery.');
    }
  }

  async getNotificationDeliveryByProviderMessageId(
    providerMessageId: string,
  ): Promise<NotificationDeliveryEntity | null> {
    const [row] = await this.db
      .select()
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.providerMessageId, providerMessageId))
      .limit(1);
    return row ? this.mapNotificationDelivery(row) : null;
  }

  async listUserNotificationDeliveries(
    userId: string,
    options?: {
      channel?: NotificationChannel;
      category?: NotificationCategory;
      unreadOnly?: boolean;
      limit?: number;
      offset?: number;
    },
  ): Promise<NotificationDeliveryEntity[]> {
    const conditions = [eq(notificationDeliveries.userId, userId)];
    if (options?.channel) {
      conditions.push(eq(notificationDeliveries.channel, options.channel));
    }
    if (options?.category) {
      conditions.push(eq(notificationDeliveries.category, options.category));
    }
    if (options?.unreadOnly) {
      conditions.push(isNull(notificationDeliveries.readAt));
    }
    const safeLimit = Math.max(1, Math.min(100, Math.floor(options?.limit ?? 30)));
    const safeOffset = Math.max(0, Math.floor(options?.offset ?? 0));
    const rows = await this.db
      .select()
      .from(notificationDeliveries)
      .where(and(...conditions))
      .orderBy(desc(notificationDeliveries.createdAt))
      .limit(safeLimit)
      .offset(safeOffset);
    return rows.map((row) => this.mapNotificationDelivery(row));
  }

  async markNotificationRead(
    notificationId: string,
    userId: string,
    readAt: string,
  ): Promise<NotificationDeliveryEntity | null> {
    try {
      const ts = new Date(readAt);
      const [updated] = await this.db
        .update(notificationDeliveries)
        .set({
          readAt: ts,
          deliveryStatus: 'READ',
          updatedAt: ts,
        })
        .where(
          and(
            eq(notificationDeliveries.id, notificationId),
            eq(notificationDeliveries.userId, userId),
          ),
        )
        .returning();
      return updated ? this.mapNotificationDelivery(updated) : null;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        String((error as { code?: unknown }).code) === '22P02'
      ) {
        return null;
      }
      mapPgError(error, 'Failed to mark notification read.');
    }
  }

  async listPendingRetryDeliveries(
    referenceIso: string,
    limit: number,
  ): Promise<NotificationDeliveryEntity[]> {
    const refDate = new Date(referenceIso);
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = await this.db
      .select()
      .from(notificationDeliveries)
      .where(
        and(
          inArray(notificationDeliveries.deliveryStatus, ['QUEUED', 'FAILED']),
          or(
            isNull(notificationDeliveries.nextRetryAt),
            lte(notificationDeliveries.nextRetryAt, refDate),
          ),
        ),
      )
      .orderBy(asc(notificationDeliveries.createdAt))
      .limit(safeLimit);
    return rows.map((row) => this.mapNotificationDelivery(row));
  }

  async recordWebhookEventIfNew(input: {
    providerId: string;
    eventId: string;
    providerMessageId: string | null;
    eventType: string;
    signatureValid: boolean;
    eventTimestamp: string;
    processingStatus: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'UNMATCHED' | 'REJECTED';
    payloadSanitized: Record<string, unknown>;
  }): Promise<{ created: boolean; event: NotificationWebhookEventEntity }> {
    const [existing] = await this.db
      .select()
      .from(notificationWebhookEvents)
      .where(
        and(
          eq(notificationWebhookEvents.providerId, input.providerId),
          eq(notificationWebhookEvents.eventId, input.eventId),
        ),
      )
      .limit(1);
    if (existing) {
      return { created: false, event: this.mapWebhookEvent(existing) };
    }
    try {
      const [created] = await this.db
        .insert(notificationWebhookEvents)
        .values({
          providerId: input.providerId,
          eventId: input.eventId,
          providerMessageId: input.providerMessageId,
          eventType: input.eventType,
          signatureValid: input.signatureValid,
          eventTimestamp: new Date(input.eventTimestamp),
          processingStatus: input.processingStatus,
          payloadSanitized: input.payloadSanitized,
        })
        .returning();
      return { created: true, event: this.mapWebhookEvent(created) };
    } catch (error) {
      const pgCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : null;
      if (pgCode === '23505') {
        const [dup] = await this.db
          .select()
          .from(notificationWebhookEvents)
          .where(
            and(
              eq(notificationWebhookEvents.providerId, input.providerId),
              eq(notificationWebhookEvents.eventId, input.eventId),
            ),
          )
          .limit(1);
        if (dup) return { created: false, event: this.mapWebhookEvent(dup) };
      }
      mapPgError(error, 'Failed to store webhook event.');
    }
  }
}
