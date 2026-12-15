/**
 * @fileoverview Test-only relational persistence repository mirroring PostgreSQL schema constraints,
 * foreign keys, unique indexes, check constraints, cascade deletes, and atomic transaction rollbacks.
 * NEVER imported into production runtime (`server.ts` / `backend/app.ts`).
 */

import crypto from 'node:crypto';
import {
  RepositoryError,
  type AngelOneConnectionRecord,
  type AngelOneConnectionStatus,
  type PersistenceRepository,
  type WatchlistWithItems,
} from '../../backend/db/repository.types';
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
  PaymentRefundEntity,
  PaymentStatus,
  PaymentWebhookEventEntity,
  PortfolioAlertEventEntity,
  PortfolioAlertRuleEntity,
  PortfolioAlertType,
  PortfolioPerformanceSnapshotEntity,
  PortfolioTrackerEntity,
  PortfolioTransactionEntity,
  PortfolioTransactionType,
  PrivacyConsentEntity,
  PrivacyConsentType,
  RefreshSessionEntity,
  RefundStatus,
  ReportGenerationMode,
  RiskReportHistoryEntity,
  RiskReportType,
  SavedScreenerEntity,
  SavedScreenerFilterRule,
  ScheduledJobStatus,
  ScheduledReportJobEntity,
  ScreenerExchangeScope,
  ScreenerLogicalOperator,
  SubscriptionInvoiceEntity,
  SubscriptionPaymentEntity,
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
} from '../../backend/models/entities';

interface RelationalSnapshot {
  users: Map<string, Omit<UserEntity, 'tier'>>;
  subscriptions: Map<string, UserSubscriptionEntity>;
  refreshSessions: Map<string, RefreshSessionEntity>;
  actionTokens: Map<string, AuthActionTokenEntity>;
  watchlists: Map<string, WatchlistEntity>;
  watchlistItems: Map<string, WatchlistItemEntity>;
  savedScreeners: Map<string, SavedScreenerEntity>;
  portfolios: Map<string, PortfolioTrackerEntity>;
  holdings: Map<string, TrackedHoldingEntity>;
  portfolioTransactions: Map<string, PortfolioTransactionEntity>;
  portfolioAlertRules: Map<string, PortfolioAlertRuleEntity>;
  portfolioAlertEvents: Map<string, PortfolioAlertEventEntity>;
  portfolioPerformanceSnapshots: Map<string, PortfolioPerformanceSnapshotEntity>;
  auditLogs: AuditLogEntity[];
  aiResearchHistory: Map<string, AiResearchHistoryEntity>;
  aiUsageLogs: AiUsageLogEntity[];
  aiMarketSummaries: Map<string, AiMarketSummaryEntity>;
  riskReportHistory: Map<string, RiskReportHistoryEntity>;
  marketReports: Map<string, MarketReportEntity>;
  scheduledReportJobs: Map<string, ScheduledReportJobEntity>;
  notificationPreferences: Map<string, NotificationPreferencesEntity>;
  whatsappConsents: Map<string, WhatsAppConsentEntity>;
  whatsappTemplates: Map<string, WhatsAppTemplateRegistryEntity>;
  notificationDeliveries: Map<string, NotificationDeliveryEntity>;
  webhookEvents: Map<string, NotificationWebhookEventEntity>;
  subscriptionPayments: Map<string, SubscriptionPaymentEntity>;
  subscriptionInvoices: Map<string, SubscriptionInvoiceEntity>;
  paymentWebhookEvents: Map<string, PaymentWebhookEventEntity>;
  paymentRefunds: Map<string, PaymentRefundEntity>;
  privacyConsents: Map<string, PrivacyConsentEntity>;
  angelOneConnections: Map<string, AngelOneConnectionRecord>;
}

function cloneSnapshot(src: RelationalSnapshot): RelationalSnapshot {
  return {
    users: new Map([...src.users.entries()].map(([k, v]) => [k, { ...v }])),
    subscriptions: new Map([...src.subscriptions.entries()].map(([k, v]) => [k, { ...v }])),
    refreshSessions: new Map([...src.refreshSessions.entries()].map(([k, v]) => [k, { ...v }])),
    actionTokens: new Map([...src.actionTokens.entries()].map(([k, v]) => [k, { ...v }])),
    watchlists: new Map([...src.watchlists.entries()].map(([k, v]) => [k, { ...v }])),
    watchlistItems: new Map([...src.watchlistItems.entries()].map(([k, v]) => [k, { ...v }])),
    savedScreeners: new Map(
      [...src.savedScreeners.entries()].map(([k, v]) => [
        k,
        { ...v, filters: v.filters.map((f) => ({ ...f })) },
      ]),
    ),
    portfolios: new Map([...src.portfolios.entries()].map(([k, v]) => [k, { ...v }])),
    holdings: new Map(
      [...src.holdings.entries()].map(([k, v]) => [k, { ...v, tags: [...(v.tags ?? [])] }]),
    ),
    portfolioTransactions: new Map(
      [...src.portfolioTransactions.entries()].map(([k, v]) => [
        k,
        { ...v, metadata: structuredClone(v.metadata) },
      ]),
    ),
    portfolioAlertRules: new Map(
      [...src.portfolioAlertRules.entries()].map(([k, v]) => [k, { ...v }]),
    ),
    portfolioAlertEvents: new Map(
      [...src.portfolioAlertEvents.entries()].map(([k, v]) => [k, { ...v }]),
    ),
    portfolioPerformanceSnapshots: new Map(
      [...src.portfolioPerformanceSnapshots.entries()].map(([k, v]) => [
        k,
        { ...v, metadata: structuredClone(v.metadata) },
      ]),
    ),
    auditLogs: src.auditLogs.map((l) => ({ ...l, metadata: { ...l.metadata } })),
    aiResearchHistory: new Map(
      [...src.aiResearchHistory.entries()].map(([k, v]) => [
        k,
        {
          ...v,
          structuredResult: structuredClone(v.structuredResult),
          evidenceMetadata: structuredClone(v.evidenceMetadata),
        },
      ]),
    ),
    aiUsageLogs: src.aiUsageLogs.map((l) => ({ ...l })),
    aiMarketSummaries: new Map(
      [...src.aiMarketSummaries.entries()].map(([k, v]) => [
        k,
        {
          ...v,
          structuredResult: structuredClone(v.structuredResult),
          evidenceMetadata: structuredClone(v.evidenceMetadata),
        },
      ]),
    ),
    riskReportHistory: new Map(
      [...src.riskReportHistory.entries()].map(([k, v]) => [
        k,
        {
          ...v,
          summaryMetrics: structuredClone(v.summaryMetrics),
          fullReport: structuredClone(v.fullReport),
          calculationMetadata: structuredClone(v.calculationMetadata),
        },
      ]),
    ),
    marketReports: new Map(
      [...src.marketReports.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    scheduledReportJobs: new Map(
      [...src.scheduledReportJobs.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    notificationPreferences: new Map(
      [...src.notificationPreferences.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    whatsappConsents: new Map(
      [...src.whatsappConsents.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    whatsappTemplates: new Map(
      [...src.whatsappTemplates.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    notificationDeliveries: new Map(
      [...src.notificationDeliveries.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    webhookEvents: new Map(
      [...src.webhookEvents.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    subscriptionPayments: new Map(
      [...src.subscriptionPayments.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    subscriptionInvoices: new Map(
      [...src.subscriptionInvoices.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    paymentWebhookEvents: new Map(
      [...src.paymentWebhookEvents.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    paymentRefunds: new Map(
      [...src.paymentRefunds.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
    privacyConsents: new Map(
      [...src.privacyConsents.entries()].map(([k, v]) => [k, structuredClone(v)]),
    ),
        angelOneConnections: new Map(
      [...src.angelOneConnections.entries()].map(([k, v]) => [
        k,
        structuredClone(v),
      ]),
    ),
  };
}

export class InMemoryRelationalStore implements PersistenceRepository {
  readonly isConfigured = true;
  private state: RelationalSnapshot = {
    users: new Map(),
    subscriptions: new Map(),
    refreshSessions: new Map(),
    actionTokens: new Map(),
    watchlists: new Map(),
    watchlistItems: new Map(),
    savedScreeners: new Map(),
    portfolios: new Map(),
    holdings: new Map(),
    portfolioTransactions: new Map(),
    portfolioAlertRules: new Map(),
    portfolioAlertEvents: new Map(),
    portfolioPerformanceSnapshots: new Map(),
    auditLogs: [],
    aiResearchHistory: new Map(),
    aiUsageLogs: [],
    aiMarketSummaries: new Map(),
    riskReportHistory: new Map(),
    marketReports: new Map(),
    scheduledReportJobs: new Map(),
    notificationPreferences: new Map(),
    whatsappConsents: new Map(),
    whatsappTemplates: new Map(),
    notificationDeliveries: new Map(),
    webhookEvents: new Map(),
    subscriptionPayments: new Map(),
    subscriptionInvoices: new Map(),
    paymentWebhookEvents: new Map(),
    paymentRefunds: new Map(),
    privacyConsents: new Map(),
    angelOneConnections: new Map(),
  };

  getAuditLogs(): AuditLogEntity[] {
    return [...this.state.auditLogs];
  }

  private resolveTier(userId: string): SubscriptionTier {
    const sub = [...this.state.subscriptions.values()].find((s) => s.userId === userId);
    if (!sub) return 'FREE';
    if (sub.status === 'ACTIVE' || sub.status === 'TRIALING') {
      if (sub.expiresAt && Date.parse(sub.expiresAt) <= Date.now()) return 'FREE';
      return sub.tier;
    }
    return 'FREE';
  }

  private hydrateUser(base: Omit<UserEntity, 'tier'>): UserEntity {
    return {
      ...base,
      tier: this.resolveTier(base.id),
    };
  }

  async withTransaction<T>(fn: (txRepo: PersistenceRepository) => Promise<T>): Promise<T> {
    const snapshot = cloneSnapshot(this.state);
    try {
      return await fn(this);
    } catch (error) {
      this.state = snapshot;
      throw error;
    }
  }

  async createUser(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    role: UserRole;
    accountStatus: AccountStatus;
    termsAcceptedAt: string;
  }): Promise<UserEntity> {
    const normalizedEmail = input.email.toLowerCase();
    for (const existing of this.state.users.values()) {
      if (existing.email === normalizedEmail) {
        throw new RepositoryError('CONFLICT', 'Email already exists.');
      }
    }
    const nowIso = new Date().toISOString();
    const user: Omit<UserEntity, 'tier'> = {
      id: crypto.randomUUID(),
      fullName: input.fullName,
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      role: input.role,
      accountStatus: input.accountStatus,
      isActive: input.accountStatus === 'ACTIVE',
      termsAcceptedAt: input.termsAcceptedAt,
      emailVerifiedAt: null,
      lastLoginAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.users.set(user.id, user);
    return this.hydrateUser(user);
  }

  async findUserByEmail(email: string): Promise<UserEntity | null> {
    const target = email.toLowerCase();
    for (const u of this.state.users.values()) {
      if (u.email === target) return this.hydrateUser(u);
    }
    return null;
  }

  async findUserById(userId: string): Promise<UserEntity | null> {
    const u = this.state.users.get(userId);
    return u ? this.hydrateUser(u) : null;
  }

  async updateUserProfile(userId: string, patch: { fullName?: string }): Promise<UserEntity | null> {
    const u = this.state.users.get(userId);
    if (!u) return null;
    if (patch.fullName !== undefined) u.fullName = patch.fullName;
    u.updatedAt = new Date().toISOString();
    return this.hydrateUser(u);
  }

  async updateUserLoginTimestamp(userId: string, timestamp: string): Promise<void> {
    const u = this.state.users.get(userId);
    if (u) {
      u.lastLoginAt = timestamp;
      u.updatedAt = timestamp;
    }
  }

  async updateUserPassword(userId: string, passwordHash: string): Promise<void> {
    const u = this.state.users.get(userId);
    if (u) {
      u.passwordHash = passwordHash;
      u.updatedAt = new Date().toISOString();
    }
  }

  async markUserEmailVerified(userId: string, verifiedAt: string): Promise<void> {
    const u = this.state.users.get(userId);
    if (u) {
      u.emailVerifiedAt = verifiedAt;
      u.updatedAt = verifiedAt;
    }
  }

  async updateUserRole(userId: string, role: UserRole): Promise<UserEntity | null> {
    const u = this.state.users.get(userId);
    if (!u) return null;
    u.role = role;
    u.updatedAt = new Date().toISOString();
    return this.hydrateUser(u);
  }

  async listUsers(
    limit: number,
    offset: number,
  ): Promise<Array<{ id: string; subscriptionTier: SubscriptionTier }>> {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const safeOffset = Math.max(0, Math.floor(offset));
    return [...this.state.users.values()]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(safeOffset, safeOffset + safeLimit)
      .map((u) => ({
        id: u.id,
        subscriptionTier: this.hydrateUser(u).tier,
      }));
  }

  async createRefreshSession(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: string;
    deviceLabel: string | null;
  }): Promise<RefreshSessionEntity> {
    if (!this.state.users.has(input.userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    for (const s of this.state.refreshSessions.values()) {
      if (s.tokenHash === input.tokenHash) {
        throw new RepositoryError('CONFLICT', 'Duplicate refresh token hash.');
      }
    }
    const nowIso = new Date().toISOString();
    const session: RefreshSessionEntity = {
      id: crypto.randomUUID(),
      userId: input.userId,
      familyId: input.familyId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedBySessionId: null,
      deviceLabel: input.deviceLabel,
      createdAt: nowIso,
      lastUsedAt: nowIso,
    };
    this.state.refreshSessions.set(session.id, session);
    return { ...session };
  }

  async findRefreshSessionById(sessionId: string): Promise<RefreshSessionEntity | null> {
  const session = this.state.refreshSessions.get(sessionId);
  return session ? { ...session } : null;
}
  
  async findRefreshSessionByTokenHash(tokenHash: string): Promise<RefreshSessionEntity | null> {
    for (const s of this.state.refreshSessions.values()) {
      if (s.tokenHash === tokenHash) return { ...s };
    }
    return null;
  }

  async listUserRefreshSessions(userId: string): Promise<RefreshSessionEntity[]> {
    return [...this.state.refreshSessions.values()]
      .filter((s) => s.userId === userId && s.revokedAt === null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({ ...s }));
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
    const oldSession = this.state.refreshSessions.get(oldSessionId);
    if (!oldSession) {
      throw new RepositoryError('NOT_FOUND', 'Old refresh session not found.');
    }
    const created = await this.createRefreshSession(replacement);
    oldSession.revokedAt = revokedAt;
    oldSession.lastUsedAt = revokedAt;
    oldSession.replacedBySessionId = created.id;
    return created;
  }

  async revokeRefreshSessionById(sessionId: string, userId: string, revokedAt: string): Promise<boolean> {
    const s = this.state.refreshSessions.get(sessionId);
    if (!s || s.userId !== userId || s.revokedAt !== null) return false;
    s.revokedAt = revokedAt;
    return true;
  }

  async revokeRefreshFamily(familyId: string, revokedAt: string): Promise<void> {
    for (const s of this.state.refreshSessions.values()) {
      if (s.familyId === familyId && s.revokedAt === null) {
        s.revokedAt = revokedAt;
      }
    }
  }

  async revokeAllUserRefreshSessions(userId: string, revokedAt: string): Promise<number> {
    let count = 0;
    for (const s of this.state.refreshSessions.values()) {
      if (s.userId === userId && s.revokedAt === null) {
        s.revokedAt = revokedAt;
        count += 1;
      }
    }
    return count;
  }

  async createAuthActionToken(input: {
    userId: string;
    purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET';
    tokenHash: string;
    expiresAt: string;
  }): Promise<AuthActionTokenEntity> {
    if (!this.state.users.has(input.userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    const token: AuthActionTokenEntity = {
      id: crypto.randomUUID(),
      userId: input.userId,
      purpose: input.purpose,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      usedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.state.actionTokens.set(token.id, token);
    return { ...token };
  }

  async findAuthActionTokenByHash(
    purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET',
    tokenHash: string,
  ): Promise<AuthActionTokenEntity | null> {
    for (const t of this.state.actionTokens.values()) {
      if (t.purpose === purpose && t.tokenHash === tokenHash) return { ...t };
    }
    return null;
  }

  async consumeAuthActionToken(tokenId: string, usedAt: string): Promise<boolean> {
    const t = this.state.actionTokens.get(tokenId);
    if (!t || t.usedAt !== null) return false;
    t.usedAt = usedAt;
    return true;
  }

  async createDefaultSubscription(userId: string): Promise<UserSubscriptionEntity> {
    if (!this.state.users.has(userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    for (const existing of this.state.subscriptions.values()) {
      if (existing.userId === userId) {
        throw new RepositoryError('CONFLICT', 'User subscription already exists.');
      }
    }
    const nowIso = new Date().toISOString();
    const sub: UserSubscriptionEntity = {
      id: crypto.randomUUID(),
      userId,
      tier: 'FREE',
      planCode: 'tradesmart-free',
      status: 'ACTIVE',
      billingCycle: 'NONE',
      startedAt: nowIso,
      expiresAt: null,
      cancelledAt: null,
      autoRenew: false,
      gatewayProvider: 'unconfigured',
      gatewaySubscriptionRef: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.subscriptions.set(sub.id, sub);
    return { ...sub };
  }

  async getSubscriptionByUserId(userId: string): Promise<UserSubscriptionEntity | null> {
    for (const sub of this.state.subscriptions.values()) {
      if (sub.userId === userId) return { ...sub };
    }
    return null;
  }

  async upsertUserSubscription(
    userId: string,
    input: {
      tier: SubscriptionTier;
      planCode: string;
      status: SubscriptionStatus;
      billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL';
      expiresAt: string | null;
      autoRenew?: boolean;
      gatewayProvider?: string;
      gatewaySubscriptionRef?: string | null;
      cancelledAt?: string | null;
    },
  ): Promise<UserSubscriptionEntity> {
    const nowIso = new Date().toISOString();
    const existing = await this.getSubscriptionByUserId(userId);
    if (existing) {
      const stored = this.state.subscriptions.get(existing.id)!;
      stored.tier = input.tier;
      stored.planCode = input.planCode;
      stored.status = input.status;
      stored.billingCycle = input.billingCycle;
      stored.expiresAt = input.expiresAt;
      if (input.autoRenew !== undefined) stored.autoRenew = input.autoRenew;
      if (input.gatewayProvider !== undefined) stored.gatewayProvider = input.gatewayProvider;
      if (input.gatewaySubscriptionRef !== undefined) {
        stored.gatewaySubscriptionRef = input.gatewaySubscriptionRef;
      }
      if (input.cancelledAt !== undefined) stored.cancelledAt = input.cancelledAt;
      stored.updatedAt = nowIso;
      return { ...stored };
    }
    const created: UserSubscriptionEntity = {
      id: crypto.randomUUID(),
      userId,
      tier: input.tier,
      planCode: input.planCode,
      status: input.status,
      billingCycle: input.billingCycle,
      startedAt: nowIso,
      expiresAt: input.expiresAt,
      cancelledAt: input.cancelledAt ?? null,
      autoRenew: input.autoRenew ?? false,
      gatewayProvider: input.gatewayProvider ?? 'unconfigured',
      gatewaySubscriptionRef: input.gatewaySubscriptionRef ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.subscriptions.set(created.id, created);
    return { ...created };
  }

  async countUserWatchlists(userId: string): Promise<number> {
    return [...this.state.watchlists.values()].filter((w) => w.userId === userId).length;
  }

  async listUserWatchlists(userId: string): Promise<WatchlistWithItems[]> {
    return [...this.state.watchlists.values()]
      .filter((w) => w.userId === userId)
      .map((w) => ({
        ...w,
        items: [...this.state.watchlistItems.values()]
          .filter((i) => i.watchlistId === w.id)
          .map((i) => ({ ...i })),
      }));
  }

  async createWatchlist(userId: string, name: string): Promise<WatchlistWithItems> {
    if (!this.state.users.has(userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    const nowIso = new Date().toISOString();
    const wl: WatchlistEntity = {
      id: crypto.randomUUID(),
      userId,
      name,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.watchlists.set(wl.id, wl);
    return { ...wl, items: [] };
  }

  async getWatchlistById(watchlistId: string): Promise<WatchlistWithItems | null> {
    const wl = this.state.watchlists.get(watchlistId);
    if (!wl) return null;
    return {
      ...wl,
      items: [...this.state.watchlistItems.values()]
        .filter((i) => i.watchlistId === wl.id)
        .map((i) => ({ ...i })),
    };
  }

  async renameWatchlist(
    watchlistId: string,
    userId: string,
    name: string,
  ): Promise<WatchlistWithItems | null> {
    const wl = this.state.watchlists.get(watchlistId);
    if (!wl || wl.userId !== userId) return null;
    wl.name = name;
    wl.updatedAt = new Date().toISOString();
    return this.getWatchlistById(watchlistId);
  }

  async deleteWatchlist(watchlistId: string, userId: string): Promise<boolean> {
    const wl = this.state.watchlists.get(watchlistId);
    if (!wl || wl.userId !== userId) return false;
    this.state.watchlists.delete(watchlistId);
    for (const [id, item] of this.state.watchlistItems.entries()) {
      if (item.watchlistId === watchlistId) this.state.watchlistItems.delete(id);
    }
    return true;
  }

  async countWatchlistItems(watchlistId: string): Promise<number> {
    return [...this.state.watchlistItems.values()].filter((i) => i.watchlistId === watchlistId).length;
  }

  async addWatchlistItem(
    watchlistId: string,
    item: { exchange: 'NSE' | 'BSE'; symbol: string; notes?: string },
  ): Promise<WatchlistItemEntity> {
    if (!this.state.watchlists.has(watchlistId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'Watchlist does not exist.');
    }
    const upperSymbol = item.symbol.toUpperCase();
    for (const existing of this.state.watchlistItems.values()) {
      if (
        existing.watchlistId === watchlistId &&
        existing.symbol === upperSymbol &&
        existing.exchange === item.exchange
      ) {
        throw new RepositoryError('CONFLICT', 'Symbol already exists in this watchlist.');
      }
    }
    const created: WatchlistItemEntity = {
      id: crypto.randomUUID(),
      watchlistId,
      exchange: item.exchange,
      symbol: upperSymbol,
      notes: item.notes ?? '',
      createdAt: new Date().toISOString(),
    };
    this.state.watchlistItems.set(created.id, created);
    return { ...created };
  }

  async updateWatchlistItemNotes(
    watchlistId: string,
    itemId: string,
    notes: string,
  ): Promise<WatchlistItemEntity | null> {
    const existing = this.state.watchlistItems.get(itemId);
    if (!existing || existing.watchlistId !== watchlistId) return null;
    existing.notes = notes;
    return { ...existing };
  }

  async removeWatchlistItem(watchlistId: string, itemId: string): Promise<boolean> {
    const existing = this.state.watchlistItems.get(itemId);
    if (!existing || existing.watchlistId !== watchlistId) return false;
    this.state.watchlistItems.delete(itemId);
    return true;
  }

  async countUserSavedScreeners(userId: string): Promise<number> {
    return [...this.state.savedScreeners.values()].filter((s) => s.userId === userId).length;
  }

  async listUserSavedScreeners(userId: string): Promise<SavedScreenerEntity[]> {
    return [...this.state.savedScreeners.values()]
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => ({ ...s, filters: s.filters.map((f) => ({ ...f })) }));
  }

  async getSavedScreenerById(screenerId: string): Promise<SavedScreenerEntity | null> {
    const found = this.state.savedScreeners.get(screenerId);
    return found ? { ...found, filters: found.filters.map((f) => ({ ...f })) } : null;
  }

  async createSavedScreener(input: {
    userId: string;
    name: string;
    description: string;
    exchangeScope: ScreenerExchangeScope;
    logic: ScreenerLogicalOperator;
    filters: SavedScreenerFilterRule[];
  }): Promise<SavedScreenerEntity> {
    if (!this.state.users.has(input.userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    const nowIso = new Date().toISOString();
    const record: SavedScreenerEntity = {
      id: crypto.randomUUID(),
      userId: input.userId,
      name: input.name,
      description: input.description,
      exchangeScope: input.exchangeScope,
      logic: input.logic,
      filters: input.filters.map((f) => ({ ...f })),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.savedScreeners.set(record.id, record);
    return { ...record, filters: record.filters.map((f) => ({ ...f })) };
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
    const existing = this.state.savedScreeners.get(screenerId);
    if (!existing || existing.userId !== userId) return null;
    if (patch.name !== undefined) existing.name = patch.name;
    if (patch.description !== undefined) existing.description = patch.description;
    if (patch.exchangeScope !== undefined) existing.exchangeScope = patch.exchangeScope;
    if (patch.logic !== undefined) existing.logic = patch.logic;
    if (patch.filters !== undefined) existing.filters = patch.filters.map((f) => ({ ...f }));
    existing.updatedAt = new Date().toISOString();
    return { ...existing, filters: existing.filters.map((f) => ({ ...f })) };
  }

  async deleteSavedScreener(screenerId: string, userId: string): Promise<boolean> {
    const existing = this.state.savedScreeners.get(screenerId);
    if (!existing || existing.userId !== userId) return false;
    this.state.savedScreeners.delete(screenerId);
    return true;
  }

  async countUserPortfolios(userId: string): Promise<number> {
    return [...this.state.portfolios.values()].filter((p) => p.userId === userId).length;
  }

  async listUserPortfolios(userId: string): Promise<PortfolioTrackerEntity[]> {
    return [...this.state.portfolios.values()]
      .filter((p) => p.userId === userId)
      .map((p) => ({ ...p }));
  }

  async createPortfolio(
    userId: string,
    name: string,
    description = '',
  ): Promise<PortfolioTrackerEntity> {
    if (!this.state.users.has(userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    const nowIso = new Date().toISOString();
    const portfolio: PortfolioTrackerEntity = {
      id: crypto.randomUUID(),
      userId,
      name,
      description,
      currency: 'INR',
      trackingMode: 'MANUAL_HOLDINGS_ONLY',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.portfolios.set(portfolio.id, portfolio);
    return { ...portfolio };
  }

  async getPortfolioById(portfolioId: string): Promise<PortfolioTrackerEntity | null> {
    const p = this.state.portfolios.get(portfolioId);
    return p ? { ...p } : null;
  }

  async renamePortfolio(
    portfolioId: string,
    userId: string,
    name: string,
    description?: string,
  ): Promise<PortfolioTrackerEntity | null> {
    const p = this.state.portfolios.get(portfolioId);
    if (!p || p.userId !== userId) return null;
    p.name = name;
    if (description !== undefined) p.description = description;
    p.updatedAt = new Date().toISOString();
    return { ...p };
  }

  async deletePortfolio(portfolioId: string, userId: string): Promise<boolean> {
    const p = this.state.portfolios.get(portfolioId);
    if (!p || p.userId !== userId) return false;
    this.state.portfolios.delete(portfolioId);
    for (const [id, h] of this.state.holdings.entries()) {
      if (h.portfolioId === portfolioId) this.state.holdings.delete(id);
    }
    for (const [id, tx] of this.state.portfolioTransactions.entries()) {
      if (tx.portfolioId === portfolioId) this.state.portfolioTransactions.delete(id);
    }
    for (const [id, r] of this.state.portfolioAlertRules.entries()) {
      if (r.portfolioId === portfolioId) this.state.portfolioAlertRules.delete(id);
    }
    for (const [id, ev] of this.state.portfolioAlertEvents.entries()) {
      if (ev.portfolioId === portfolioId) this.state.portfolioAlertEvents.delete(id);
    }
    for (const [id, snap] of this.state.portfolioPerformanceSnapshots.entries()) {
      if (snap.portfolioId === portfolioId) this.state.portfolioPerformanceSnapshots.delete(id);
    }
    return true;
  }

  async countPortfolioHoldings(portfolioId: string): Promise<number> {
    return [...this.state.holdings.values()].filter((h) => h.portfolioId === portfolioId).length;
  }

  async listPortfolioHoldings(portfolioId: string): Promise<TrackedHoldingEntity[]> {
    return [...this.state.holdings.values()]
      .filter((h) => h.portfolioId === portfolioId)
      .map((h) => ({ ...h, tags: [...(h.tags ?? [])] }));
  }

  async getHoldingById(holdingId: string): Promise<TrackedHoldingEntity | null> {
    const h = this.state.holdings.get(holdingId);
    return h ? { ...h, tags: [...(h.tags ?? [])] } : null;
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
    if (!this.state.portfolios.has(input.portfolioId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'Portfolio does not exist.');
    }
    const priceNum = Number(input.averagePurchasePriceInr);
    if (input.quantity <= 0 || !Number.isFinite(priceNum) || priceNum <= 0) {
      throw new RepositoryError('CONSTRAINT_VIOLATION', 'Quantity and price must be positive.');
    }
    const nowIso = new Date().toISOString();
    const holding: TrackedHoldingEntity = {
      id: crypto.randomUUID(),
      portfolioId: input.portfolioId,
      exchange: input.exchange,
      symbol: input.symbol.toUpperCase(),
      quantity: input.quantity,
      averagePurchasePriceInr: priceNum.toFixed(2),
      purchaseDate: input.purchaseDate,
      sector: input.sector,
      notes: input.notes,
      tags: [...(input.tags ?? [])],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.holdings.set(holding.id, holding);
    return { ...holding, tags: [...(holding.tags ?? [])] };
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
    const h = this.state.holdings.get(holdingId);
    if (!h || h.portfolioId !== portfolioId) return null;
    if (patch.quantity !== undefined) h.quantity = patch.quantity;
    if (patch.averagePurchasePriceInr !== undefined) {
      h.averagePurchasePriceInr = Number(patch.averagePurchasePriceInr).toFixed(2);
    }
    if (patch.purchaseDate !== undefined) h.purchaseDate = patch.purchaseDate;
    if (patch.sector !== undefined) h.sector = patch.sector;
    if (patch.notes !== undefined) h.notes = patch.notes;
    if (patch.tags !== undefined) h.tags = [...patch.tags];
    h.updatedAt = new Date().toISOString();
    return { ...h, tags: [...(h.tags ?? [])] };
  }

  async deleteTrackedHolding(holdingId: string, portfolioId: string): Promise<boolean> {
    const h = this.state.holdings.get(holdingId);
    if (!h || h.portfolioId !== portfolioId) return false;
    this.state.holdings.delete(holdingId);
    return true;
  }

  async countPortfolioTransactions(portfolioId: string): Promise<number> {
    return [...this.state.portfolioTransactions.values()].filter(
      (t) => t.portfolioId === portfolioId,
    ).length;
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
    const upperSymbol = options?.symbol?.toUpperCase();
    const filtered = [...this.state.portfolioTransactions.values()]
      .filter((t) => {
        if (t.portfolioId !== portfolioId) return false;
        if (upperSymbol && t.symbol !== upperSymbol) return false;
        if (options?.entryType && t.entryType !== options.entryType) return false;
        return true;
      })
      .sort((a, b) => {
        const d = a.entryDate.localeCompare(b.entryDate);
        return d !== 0 ? d : a.createdAt.localeCompare(b.createdAt);
      });
    const offset = Math.max(0, Math.floor(options?.offset ?? 0));
    const limit = Math.max(1, Math.min(500, Math.floor(options?.limit ?? 200)));
    return filtered.slice(offset, offset + limit).map((t) => structuredClone(t));
  }

  async getPortfolioTransactionById(
    transactionId: string,
  ): Promise<PortfolioTransactionEntity | null> {
    const found = this.state.portfolioTransactions.get(transactionId);
    return found ? structuredClone(found) : null;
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
    if (!this.state.portfolios.has(input.portfolioId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'Portfolio does not exist.');
    }
    if (input.referenceKey) {
      for (const existing of this.state.portfolioTransactions.values()) {
        if (
          existing.portfolioId === input.portfolioId &&
          existing.referenceKey === input.referenceKey
        ) {
          throw new RepositoryError(
            'CONFLICT',
            'A transaction with the same referenceKey already exists in this portfolio.',
          );
        }
      }
    }
    if (input.quantity < 0 || Number(input.recordedPriceInr) < 0 || Number(input.chargesInr) < 0) {
      throw new RepositoryError(
        'CONSTRAINT_VIOLATION',
        'Transaction quantity, price, and charges must be non-negative.',
      );
    }
    const nowIso = new Date().toISOString();
    const record: PortfolioTransactionEntity = {
      id: crypto.randomUUID(),
      portfolioId: input.portfolioId,
      userId: input.userId,
      entryType: input.entryType,
      entryDate: input.entryDate,
      exchange: input.exchange,
      symbol: input.symbol.toUpperCase(),
      quantity: input.quantity,
      recordedPriceInr: Number(input.recordedPriceInr).toFixed(2),
      chargesInr: Number(input.chargesInr).toFixed(2),
      cashAmountInr: input.cashAmountInr !== null ? Number(input.cashAmountInr).toFixed(2) : null,
      splitRatio: input.splitRatio,
      notes: input.notes,
      referenceKey: input.referenceKey,
      metadata: structuredClone(input.metadata),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.portfolioTransactions.set(record.id, record);
    return structuredClone(record);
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
    const existing = this.state.portfolioTransactions.get(transactionId);
    if (!existing || existing.portfolioId !== portfolioId) return null;
    if (patch.entryType !== undefined) existing.entryType = patch.entryType;
    if (patch.entryDate !== undefined) existing.entryDate = patch.entryDate;
    if (patch.quantity !== undefined) existing.quantity = patch.quantity;
    if (patch.recordedPriceInr !== undefined) {
      existing.recordedPriceInr = Number(patch.recordedPriceInr).toFixed(2);
    }
    if (patch.chargesInr !== undefined) {
      existing.chargesInr = Number(patch.chargesInr).toFixed(2);
    }
    if (patch.cashAmountInr !== undefined) {
      existing.cashAmountInr =
        patch.cashAmountInr !== null ? Number(patch.cashAmountInr).toFixed(2) : null;
    }
    if (patch.splitRatio !== undefined) existing.splitRatio = patch.splitRatio;
    if (patch.notes !== undefined) existing.notes = patch.notes;
    if (patch.metadata !== undefined) existing.metadata = structuredClone(patch.metadata);
    existing.updatedAt = new Date().toISOString();
    return structuredClone(existing);
  }

  async deletePortfolioTransaction(transactionId: string, portfolioId: string): Promise<boolean> {
    const existing = this.state.portfolioTransactions.get(transactionId);
    if (!existing || existing.portfolioId !== portfolioId) return false;
    this.state.portfolioTransactions.delete(transactionId);
    return true;
  }

  async countPortfolioAlertRules(portfolioId: string): Promise<number> {
    return [...this.state.portfolioAlertRules.values()].filter(
      (r) => r.portfolioId === portfolioId,
    ).length;
  }

  async listPortfolioAlertRules(portfolioId: string): Promise<PortfolioAlertRuleEntity[]> {
    return [...this.state.portfolioAlertRules.values()]
      .filter((r) => r.portfolioId === portfolioId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => ({ ...r }));
  }

  async getPortfolioAlertRuleById(ruleId: string): Promise<PortfolioAlertRuleEntity | null> {
    const found = this.state.portfolioAlertRules.get(ruleId);
    return found ? { ...found } : null;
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
    if (!this.state.portfolios.has(input.portfolioId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'Portfolio does not exist.');
    }
    const nowIso = new Date().toISOString();
    const rule: PortfolioAlertRuleEntity = {
      id: crypto.randomUUID(),
      portfolioId: input.portfolioId,
      userId: input.userId,
      alertType: input.alertType,
      exchange: input.exchange,
      symbol: input.symbol ? input.symbol.toUpperCase() : null,
      thresholdValue: input.thresholdValue,
      cooldownMinutes: Math.max(1, Math.floor(input.cooldownMinutes)),
      isActive: input.isActive,
      notes: input.notes,
      lastTriggeredAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.portfolioAlertRules.set(rule.id, rule);
    return { ...rule };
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
    const existing = this.state.portfolioAlertRules.get(ruleId);
    if (!existing || existing.portfolioId !== portfolioId) return null;
    if (patch.thresholdValue !== undefined) existing.thresholdValue = patch.thresholdValue;
    if (patch.cooldownMinutes !== undefined) {
      existing.cooldownMinutes = Math.max(1, Math.floor(patch.cooldownMinutes));
    }
    if (patch.isActive !== undefined) existing.isActive = patch.isActive;
    if (patch.notes !== undefined) existing.notes = patch.notes;
    if (patch.lastTriggeredAt !== undefined) existing.lastTriggeredAt = patch.lastTriggeredAt;
    existing.updatedAt = new Date().toISOString();
    return { ...existing };
  }

  async deletePortfolioAlertRule(ruleId: string, portfolioId: string): Promise<boolean> {
    const existing = this.state.portfolioAlertRules.get(ruleId);
    if (!existing || existing.portfolioId !== portfolioId) return false;
    this.state.portfolioAlertRules.delete(ruleId);
    for (const [id, ev] of this.state.portfolioAlertEvents.entries()) {
      if (ev.ruleId === ruleId) this.state.portfolioAlertEvents.delete(id);
    }
    return true;
  }

  async listPortfolioAlertEvents(
    portfolioId: string,
    limit: number,
  ): Promise<PortfolioAlertEventEntity[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    return [...this.state.portfolioAlertEvents.values()]
      .filter((e) => e.portfolioId === portfolioId)
      .sort((a, b) => Date.parse(b.triggeredAt) - Date.parse(a.triggeredAt))
      .slice(0, safeLimit)
      .map((e) => ({ ...e }));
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
    for (const existing of this.state.portfolioAlertEvents.values()) {
      if (existing.ruleId === input.ruleId && existing.dedupeKey === input.dedupeKey) {
        return { created: false, event: { ...existing } };
      }
    }
    const event: PortfolioAlertEventEntity = {
      id: crypto.randomUUID(),
      ruleId: input.ruleId,
      portfolioId: input.portfolioId,
      userId: input.userId,
      alertType: input.alertType,
      dedupeKey: input.dedupeKey,
      severity: input.severity,
      title: input.title,
      message: input.message,
      observedValue: input.observedValue,
      thresholdValue: input.thresholdValue,
      dataFreshness: input.dataFreshness,
      acknowledgedAt: null,
      triggeredAt: new Date().toISOString(),
    };
    this.state.portfolioAlertEvents.set(event.id, event);
    return { created: true, event: { ...event } };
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
    let existing: PortfolioPerformanceSnapshotEntity | undefined;
    for (const snap of this.state.portfolioPerformanceSnapshots.values()) {
      if (snap.portfolioId === input.portfolioId && snap.snapshotDate === input.snapshotDate) {
        existing = snap;
        break;
      }
    }
    if (existing) {
      existing.investedCapitalInr = Number(input.investedCapitalInr).toFixed(2);
      existing.estimatedMarketValueInr =
        input.estimatedMarketValueInr !== null
          ? Number(input.estimatedMarketValueInr).toFixed(2)
          : null;
      existing.unrealizedPnlInr =
        input.unrealizedPnlInr !== null ? Number(input.unrealizedPnlInr).toFixed(2) : null;
      existing.realizedPnlInr = Number(input.realizedPnlInr).toFixed(2);
      existing.dividendIncomeInr = Number(input.dividendIncomeInr).toFixed(2);
      existing.valuationComplete = input.valuationComplete;
      existing.dataFreshness = input.dataFreshness;
      existing.metadata = structuredClone(input.metadata);
      return structuredClone(existing);
    }
    const created: PortfolioPerformanceSnapshotEntity = {
      id: crypto.randomUUID(),
      portfolioId: input.portfolioId,
      userId: input.userId,
      snapshotDate: input.snapshotDate,
      investedCapitalInr: Number(input.investedCapitalInr).toFixed(2),
      estimatedMarketValueInr:
        input.estimatedMarketValueInr !== null
          ? Number(input.estimatedMarketValueInr).toFixed(2)
          : null,
      unrealizedPnlInr:
        input.unrealizedPnlInr !== null ? Number(input.unrealizedPnlInr).toFixed(2) : null,
      realizedPnlInr: Number(input.realizedPnlInr).toFixed(2),
      dividendIncomeInr: Number(input.dividendIncomeInr).toFixed(2),
      valuationComplete: input.valuationComplete,
      dataFreshness: input.dataFreshness,
      metadata: structuredClone(input.metadata),
      createdAt: new Date().toISOString(),
    };
    this.state.portfolioPerformanceSnapshots.set(created.id, created);
    return structuredClone(created);
  }

  async listPortfolioPerformanceSnapshots(
    portfolioId: string,
    limit: number,
  ): Promise<PortfolioPerformanceSnapshotEntity[]> {
    const safeLimit = Math.max(1, Math.min(365, Math.floor(limit)));
    return [...this.state.portfolioPerformanceSnapshots.values()]
      .filter((s) => s.portfolioId === portfolioId)
      .sort((a, b) => b.snapshotDate.localeCompare(a.snapshotDate))
      .slice(0, safeLimit)
      .map((s) => structuredClone(s));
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
    const log: AuditLogEntity = {
      id: crypto.randomUUID(),
      actorUserId: event.actorUserId,
      action: event.action,
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      ipAddress: event.ipAddress,
      outcome: event.outcome,
      metadata: event.metadata,
      createdAt: new Date().toISOString(),
    };
    this.state.auditLogs.push(log);
    return { ...log };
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
    if (!this.state.users.has(input.userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    const entity: AiResearchHistoryEntity = {
      id: crypto.randomUUID(),
      userId: input.userId,
      instrumentId: input.instrumentId,
      exchange: input.exchange,
      symbol: input.symbol,
      researchType: input.researchType,
      structuredResult: structuredClone(input.structuredResult),
      providerId: input.providerId,
      modelId: input.modelId,
      evidenceMetadata: structuredClone(input.evidenceMetadata),
      createdAt: new Date().toISOString(),
    };
    this.state.aiResearchHistory.set(entity.id, entity);
    return structuredClone(entity);
  }

  async listUserAiResearchHistory(
    userId: string,
    limit: number,
  ): Promise<AiResearchHistoryEntity[]> {
    return [...this.state.aiResearchHistory.values()]
      .filter((r) => r.userId === userId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, Math.max(1, Math.min(200, Math.floor(limit))))
      .map((r) => structuredClone(r));
  }

  async getAiResearchHistoryById(id: string): Promise<AiResearchHistoryEntity | null> {
    const found = this.state.aiResearchHistory.get(id);
    return found ? structuredClone(found) : null;
  }

  async deleteAiResearchHistory(id: string, userId: string): Promise<boolean> {
    const found = this.state.aiResearchHistory.get(id);
    if (!found || found.userId !== userId) return false;
    this.state.aiResearchHistory.delete(id);
    return true;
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
    const log: AiUsageLogEntity = {
      id: crypto.randomUUID(),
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
      createdAt: new Date().toISOString(),
    };
    this.state.aiUsageLogs.push(log);
    return { ...log };
  }

  async countUserDailyAiRequests(userId: string, sinceIso: string): Promise<number> {
    const sinceMs = Date.parse(sinceIso);
    return this.state.aiUsageLogs.filter(
      (l) => l.userId === userId && l.status === 'SUCCESS' && Date.parse(l.createdAt) >= sinceMs,
    ).length;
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
    const sinceMs = Date.parse(sinceIso);
    const userLogs = this.state.aiUsageLogs.filter((l) => l.userId === userId);
    const todayLogs = userLogs.filter((l) => Date.parse(l.createdAt) >= sinceMs);
    const recentLogs = [...userLogs]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 20)
      .map((l) => ({ ...l }));

    return {
      dailyCount: todayLogs.filter((l) => l.status === 'SUCCESS').length,
      totalRequests: userLogs.length,
      totalTokensToday: todayLogs.reduce((acc, l) => acc + l.totalTokens, 0),
      recentLogs,
    };
  }

  async getCachedAiMarketSummary(cacheKey: string): Promise<AiMarketSummaryEntity | null> {
    const found = this.state.aiMarketSummaries.get(cacheKey);
    return found ? structuredClone(found) : null;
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
    const existing = this.state.aiMarketSummaries.get(input.cacheKey);
    const entity: AiMarketSummaryEntity = {
      id: existing?.id ?? crypto.randomUUID(),
      cacheKey: input.cacheKey,
      summaryType: input.summaryType,
      exchangeScope: input.exchangeScope,
      dataFingerprint: input.dataFingerprint,
      structuredResult: structuredClone(input.structuredResult),
      evidenceMetadata: structuredClone(input.evidenceMetadata),
      providerId: input.providerId,
      modelId: input.modelId,
      expiresAt: input.expiresAt,
      createdAt: new Date().toISOString(),
    };
    this.state.aiMarketSummaries.set(input.cacheKey, entity);
    return structuredClone(entity);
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
    if (!this.state.users.has(input.userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    const entity: RiskReportHistoryEntity = {
      id: crypto.randomUUID(),
      userId: input.userId,
      reportType: input.reportType,
      title: input.title,
      subjectKey: input.subjectKey,
      portfolioId: input.portfolioId,
      summaryMetrics: structuredClone(input.summaryMetrics),
      fullReport: structuredClone(input.fullReport),
      calculationMetadata: structuredClone(input.calculationMetadata),
      createdAt: new Date().toISOString(),
    };
    this.state.riskReportHistory.set(entity.id, entity);
    return structuredClone(entity);
  }

  async listUserRiskReportHistory(
    userId: string,
    limit: number,
  ): Promise<RiskReportHistoryEntity[]> {
    return [...this.state.riskReportHistory.values()]
      .filter((r) => r.userId === userId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, Math.max(1, Math.min(200, Math.floor(limit))))
      .map((r) => structuredClone(r));
  }

  async getRiskReportHistoryById(id: string): Promise<RiskReportHistoryEntity | null> {
    const found = this.state.riskReportHistory.get(id);
    return found ? structuredClone(found) : null;
  }

  async deleteRiskReportHistory(id: string, userId: string): Promise<boolean> {
    const found = this.state.riskReportHistory.get(id);
    if (!found || found.userId !== userId) return false;
    this.state.riskReportHistory.delete(id);
    return true;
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
    for (const existing of this.state.marketReports.values()) {
      if (existing.scheduleKey === input.scheduleKey) {
        return { created: false, report: structuredClone(existing) };
      }
    }
    const report: MarketReportEntity = {
      id: crypto.randomUUID(),
      reportType: input.reportType,
      reportDateIst: input.reportDateIst,
      scheduleKey: input.scheduleKey,
      status: input.status,
      generationMode: input.generationMode,
      sessionStatus: input.sessionStatus,
      dataFreshness: input.dataFreshness,
      providerId: input.providerId,
      feedMode: input.feedMode,
      dataTimestamp: input.dataTimestamp,
      expiresAt: input.expiresAt,
      summaryHeadline: input.summaryHeadline,
      reportPayload: structuredClone(input.reportPayload),
      aiMetadata: structuredClone(input.aiMetadata),
      createdByUserId: input.createdByUserId,
      createdAt: new Date().toISOString(),
    };
    this.state.marketReports.set(report.id, report);
    return { created: true, report: structuredClone(report) };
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
    for (const existing of this.state.marketReports.values()) {
      if (existing.scheduleKey === input.scheduleKey) {
        existing.status = input.status;
        existing.generationMode = input.generationMode;
        existing.sessionStatus = input.sessionStatus;
        existing.dataFreshness = input.dataFreshness;
        existing.providerId = input.providerId;
        existing.feedMode = input.feedMode;
        existing.dataTimestamp = input.dataTimestamp;
        existing.expiresAt = input.expiresAt;
        existing.summaryHeadline = input.summaryHeadline;
        existing.reportPayload = structuredClone(input.reportPayload);
        existing.aiMetadata = structuredClone(input.aiMetadata);
        return structuredClone(existing);
      }
    }
    const created = await this.createOrGetMarketReportByScheduleKey(input);
    return created.report;
  }

  async listMarketReports(options?: {
    reportType?: MarketReportType;
    limit?: number;
    offset?: number;
  }): Promise<MarketReportEntity[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(options?.limit ?? 20)));
    const safeOffset = Math.max(0, Math.floor(options?.offset ?? 0));
    return [...this.state.marketReports.values()]
      .filter((r) => !options?.reportType || r.reportType === options.reportType)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(safeOffset, safeOffset + safeLimit)
      .map((r) => structuredClone(r));
  }

  async getMarketReportById(reportId: string): Promise<MarketReportEntity | null> {
    const found = this.state.marketReports.get(reportId);
    return found ? structuredClone(found) : null;
  }

  async getLatestMarketReport(reportType?: MarketReportType): Promise<MarketReportEntity | null> {
    const list = await this.listMarketReports({ reportType, limit: 1 });
    return list[0] ?? null;
  }

  async createOrAcquireScheduledReportJob(input: {
    jobKey: string;
    reportType: MarketReportType;
    scheduledForIst: string;
    istDate: string;
    maxAttempts: number;
    metadata?: Record<string, unknown>;
  }): Promise<{ acquired: boolean; job: ScheduledReportJobEntity }> {
    for (const existing of this.state.scheduledReportJobs.values()) {
      if (existing.jobKey === input.jobKey) {
        return { acquired: false, job: structuredClone(existing) };
      }
    }
    const nowIso = new Date().toISOString();
    const job: ScheduledReportJobEntity = {
      id: crypto.randomUUID(),
      jobKey: input.jobKey,
      reportType: input.reportType,
      scheduledForIst: input.scheduledForIst,
      istDate: input.istDate,
      status: 'RUNNING',
      attemptCount: 1,
      maxAttempts: Math.max(1, Math.floor(input.maxAttempts)),
      nextRetryAt: null,
      startedAt: nowIso,
      completedAt: null,
      reportId: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      metadata: structuredClone(input.metadata ?? {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.scheduledReportJobs.set(job.id, job);
    return { acquired: true, job: structuredClone(job) };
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
    const existing = this.state.scheduledReportJobs.get(jobId);
    if (!existing) return null;
    if (patch.status !== undefined) existing.status = patch.status;
    if (patch.attemptCount !== undefined) existing.attemptCount = patch.attemptCount;
    if (patch.nextRetryAt !== undefined) existing.nextRetryAt = patch.nextRetryAt;
    if (patch.startedAt !== undefined) existing.startedAt = patch.startedAt;
    if (patch.completedAt !== undefined) existing.completedAt = patch.completedAt;
    if (patch.reportId !== undefined) existing.reportId = patch.reportId;
    if (patch.lastErrorCode !== undefined) existing.lastErrorCode = patch.lastErrorCode;
    if (patch.lastErrorMessage !== undefined) existing.lastErrorMessage = patch.lastErrorMessage;
    if (patch.metadata !== undefined) existing.metadata = structuredClone(patch.metadata);
    existing.updatedAt = new Date().toISOString();
    return structuredClone(existing);
  }

  async listScheduledReportJobs(limit: number): Promise<ScheduledReportJobEntity[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    return [...this.state.scheduledReportJobs.values()]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, safeLimit)
      .map((j) => structuredClone(j));
  }

  async getScheduledReportJobByKey(jobKey: string): Promise<ScheduledReportJobEntity | null> {
    for (const job of this.state.scheduledReportJobs.values()) {
      if (job.jobKey === jobKey) return structuredClone(job);
    }
    return null;
  }

  async getNotificationPreferences(userId: string): Promise<NotificationPreferencesEntity | null> {
    for (const pref of this.state.notificationPreferences.values()) {
      if (pref.userId === userId) return structuredClone(pref);
    }
    return null;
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
    if (!this.state.users.has(userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    const nowIso = new Date().toISOString();
    for (const existing of this.state.notificationPreferences.values()) {
      if (existing.userId === userId) {
        if (patch.inAppEnabled !== undefined) existing.inAppEnabled = patch.inAppEnabled;
        if (patch.whatsappEnabled !== undefined) existing.whatsappEnabled = patch.whatsappEnabled;
        if (patch.dailyMarketReports !== undefined) {
          existing.dailyMarketReports = patch.dailyMarketReports;
        }
        if (patch.preMarketReports !== undefined) {
          existing.preMarketReports = patch.preMarketReports;
        }
        if (patch.postMarketReports !== undefined) {
          existing.postMarketReports = patch.postMarketReports;
        }
        if (patch.weeklyReports !== undefined) existing.weeklyReports = patch.weeklyReports;
        if (patch.watchlistAlerts !== undefined) existing.watchlistAlerts = patch.watchlistAlerts;
        if (patch.portfolioAlerts !== undefined) existing.portfolioAlerts = patch.portfolioAlerts;
        if (patch.riskNotifications !== undefined) {
          existing.riskNotifications = patch.riskNotifications;
        }
        if (patch.systemNotifications !== undefined) {
          existing.systemNotifications = patch.systemNotifications;
        }
        if (patch.quietHoursIst !== undefined) existing.quietHoursIst = patch.quietHoursIst;
        existing.updatedAt = nowIso;
        return structuredClone(existing);
      }
    }
    const created: NotificationPreferencesEntity = {
      id: crypto.randomUUID(),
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
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.notificationPreferences.set(created.id, created);
    return structuredClone(created);
  }

  async getWhatsAppConsentByUserId(userId: string): Promise<WhatsAppConsentEntity | null> {
    for (const consent of this.state.whatsappConsents.values()) {
      if (consent.userId === userId) return structuredClone(consent);
    }
    return null;
  }

  async findWhatsAppConsentsByPhoneHash(phoneHash: string): Promise<WhatsAppConsentEntity[]> {
    return [...this.state.whatsappConsents.values()]
      .filter((c) => c.phoneHash === phoneHash)
      .map((c) => structuredClone(c));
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
    if (!this.state.users.has(input.userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    const nowIso = new Date().toISOString();
    for (const existing of this.state.whatsappConsents.values()) {
      if (existing.userId === input.userId) {
        existing.phoneHash = input.phoneHash;
        existing.phoneEncrypted = input.phoneEncrypted;
        existing.phoneMasked = input.phoneMasked;
        existing.phoneVerified = input.phoneVerified;
        existing.verificationCodeHash = input.verificationCodeHash;
        existing.verificationExpiresAt = input.verificationExpiresAt;
        existing.verificationAttempts = input.verificationAttempts;
        existing.phoneVerifiedAt = input.phoneVerifiedAt;
        existing.consentStatus = input.consentStatus;
        existing.consentGiven = input.consentGiven;
        existing.consentTimestamp = input.consentTimestamp;
        existing.consentSource = input.consentSource;
        existing.consentVersion = input.consentVersion;
        existing.selectedCategories = [...input.selectedCategories];
        existing.optOutStatus = input.optOutStatus;
        existing.revokedAt = input.revokedAt;
        existing.auditHistory = structuredClone(input.auditHistory);
        existing.updatedAt = nowIso;
        return structuredClone(existing);
      }
    }
    const created: WhatsAppConsentEntity = {
      id: crypto.randomUUID(),
      userId: input.userId,
      phoneHash: input.phoneHash,
      phoneEncrypted: input.phoneEncrypted,
      phoneMasked: input.phoneMasked,
      phoneVerified: input.phoneVerified,
      verificationCodeHash: input.verificationCodeHash,
      verificationExpiresAt: input.verificationExpiresAt,
      verificationAttempts: input.verificationAttempts,
      phoneVerifiedAt: input.phoneVerifiedAt,
      consentStatus: input.consentStatus,
      consentGiven: input.consentGiven,
      consentTimestamp: input.consentTimestamp,
      consentSource: input.consentSource,
      consentVersion: input.consentVersion,
      selectedCategories: [...input.selectedCategories],
      optOutStatus: input.optOutStatus,
      revokedAt: input.revokedAt,
      auditHistory: structuredClone(input.auditHistory),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.whatsappConsents.set(created.id, created);
    return structuredClone(created);
  }

  async deleteWhatsAppConsent(userId: string): Promise<boolean> {
    for (const [id, existing] of this.state.whatsappConsents.entries()) {
      if (existing.userId === userId) {
        this.state.whatsappConsents.delete(id);
        return true;
      }
    }
    return false;
  }

  async listWhatsAppTemplates(): Promise<WhatsAppTemplateRegistryEntity[]> {
    return [...this.state.whatsappTemplates.values()]
      .sort((a, b) => a.templateName.localeCompare(b.templateName))
      .map((t) => structuredClone(t));
  }

  async getWhatsAppTemplate(
    templateId: string,
    language = 'en',
  ): Promise<WhatsAppTemplateRegistryEntity | null> {
    const matches = [...this.state.whatsappTemplates.values()]
      .filter((t) => t.templateId === templateId && t.language === language)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return matches[0] ? structuredClone(matches[0]) : null;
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
    const nowIso = new Date().toISOString();
    for (const existing of this.state.whatsappTemplates.values()) {
      if (
        existing.templateId === input.templateId &&
        existing.language === input.language &&
        existing.templateVersion === input.templateVersion
      ) {
        existing.templateName = input.templateName;
        existing.category = input.category;
        existing.approvalStatus = input.approvalStatus;
        existing.variableSchema = structuredClone(input.variableSchema);
        existing.bodyPreview = input.bodyPreview;
        existing.providerTemplateRef = input.providerTemplateRef;
        existing.updatedAt = nowIso;
        return structuredClone(existing);
      }
    }
    const created: WhatsAppTemplateRegistryEntity = {
      id: crypto.randomUUID(),
      templateId: input.templateId,
      templateName: input.templateName,
      language: input.language,
      category: input.category,
      approvalStatus: input.approvalStatus,
      templateVersion: input.templateVersion,
      variableSchema: structuredClone(input.variableSchema),
      bodyPreview: input.bodyPreview,
      providerTemplateRef: input.providerTemplateRef,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.whatsappTemplates.set(created.id, created);
    return structuredClone(created);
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
    if (!this.state.users.has(input.userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    for (const existing of this.state.notificationDeliveries.values()) {
      if (
        existing.userId === input.userId &&
        existing.channel === input.channel &&
        existing.idempotencyKey === input.idempotencyKey
      ) {
        return { created: false, delivery: structuredClone(existing) };
      }
    }
    const nowIso = new Date().toISOString();
    const delivery: NotificationDeliveryEntity = {
      id: crypto.randomUUID(),
      userId: input.userId,
      channel: input.channel,
      category: input.category,
      title: input.title,
      message: input.message,
      templateId: input.templateId,
      destinationRef: input.destinationRef,
      idempotencyKey: input.idempotencyKey,
      payloadMetadata: structuredClone(input.payloadMetadata),
      deliveryStatus: input.deliveryStatus,
      providerMessageId: null,
      attemptCount: 0,
      maxAttempts: Math.max(1, Math.floor(input.maxAttempts)),
      nextRetryAt: null,
      expiresAt: input.expiresAt,
      readAt: null,
      sentAt: null,
      deliveredAt: null,
      failedAt: null,
      lastErrorCategory: null,
      lastErrorMessage: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.notificationDeliveries.set(delivery.id, delivery);
    return { created: true, delivery: structuredClone(delivery) };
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
    const existing = this.state.notificationDeliveries.get(deliveryId);
    if (!existing) return null;
    if (patch.deliveryStatus !== undefined) existing.deliveryStatus = patch.deliveryStatus;
    if (patch.providerMessageId !== undefined) {
      existing.providerMessageId = patch.providerMessageId;
    }
    if (patch.attemptCount !== undefined) existing.attemptCount = patch.attemptCount;
    if (patch.nextRetryAt !== undefined) existing.nextRetryAt = patch.nextRetryAt;
    if (patch.readAt !== undefined) existing.readAt = patch.readAt;
    if (patch.sentAt !== undefined) existing.sentAt = patch.sentAt;
    if (patch.deliveredAt !== undefined) existing.deliveredAt = patch.deliveredAt;
    if (patch.failedAt !== undefined) existing.failedAt = patch.failedAt;
    if (patch.lastErrorCategory !== undefined) {
      existing.lastErrorCategory = patch.lastErrorCategory;
    }
    if (patch.lastErrorMessage !== undefined) {
      existing.lastErrorMessage = patch.lastErrorMessage;
    }
    existing.updatedAt = new Date().toISOString();
    return structuredClone(existing);
  }

  async getNotificationDeliveryById(
    deliveryId: string,
  ): Promise<NotificationDeliveryEntity | null> {
    const found = this.state.notificationDeliveries.get(deliveryId);
    return found ? structuredClone(found) : null;
  }

  async getNotificationDeliveryByProviderMessageId(
    providerMessageId: string,
  ): Promise<NotificationDeliveryEntity | null> {
    for (const row of this.state.notificationDeliveries.values()) {
      if (row.providerMessageId === providerMessageId) return structuredClone(row);
    }
    return null;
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
    const safeLimit = Math.max(1, Math.min(100, Math.floor(options?.limit ?? 30)));
    const safeOffset = Math.max(0, Math.floor(options?.offset ?? 0));
    return [...this.state.notificationDeliveries.values()]
      .filter((d) => {
        if (d.userId !== userId) return false;
        if (options?.channel && d.channel !== options.channel) return false;
        if (options?.category && d.category !== options.category) return false;
        if (options?.unreadOnly && d.readAt !== null) return false;
        return true;
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(safeOffset, safeOffset + safeLimit)
      .map((d) => structuredClone(d));
  }

  async markNotificationRead(
    notificationId: string,
    userId: string,
    readAt: string,
  ): Promise<NotificationDeliveryEntity | null> {
    const existing = this.state.notificationDeliveries.get(notificationId);
    if (!existing || existing.userId !== userId) return null;
    existing.readAt = readAt;
    existing.deliveryStatus = 'READ';
    existing.updatedAt = readAt;
    return structuredClone(existing);
  }

  async listPendingRetryDeliveries(
    referenceIso: string,
    limit: number,
  ): Promise<NotificationDeliveryEntity[]> {
    const refMs = Date.parse(referenceIso);
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    return [...this.state.notificationDeliveries.values()]
      .filter((d) => {
        if (d.deliveryStatus !== 'QUEUED' && d.deliveryStatus !== 'FAILED') return false;
        if (!d.nextRetryAt) return true;
        return Date.parse(d.nextRetryAt) <= refMs;
      })
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .slice(0, safeLimit)
      .map((d) => structuredClone(d));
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
    for (const existing of this.state.webhookEvents.values()) {
      if (existing.providerId === input.providerId && existing.eventId === input.eventId) {
        return { created: false, event: structuredClone(existing) };
      }
    }
    const created: NotificationWebhookEventEntity = {
      id: crypto.randomUUID(),
      providerId: input.providerId,
      eventId: input.eventId,
      providerMessageId: input.providerMessageId,
      eventType: input.eventType,
      signatureValid: input.signatureValid,
      eventTimestamp: input.eventTimestamp,
      processingStatus: input.processingStatus,
      payloadSanitized: structuredClone(input.payloadSanitized),
      receivedAt: new Date().toISOString(),
    };
    this.state.webhookEvents.set(created.id, created);
    return { created: true, event: structuredClone(created) };
  }

  async createSubscriptionPayment(input: {
    subscriptionId: string | null;
    userId: string;
    planCode: string;
    billingCycle: 'MONTHLY' | 'ANNUAL';
    amountInr: string;
    amountPaise: number;
    status: PaymentStatus;
    gatewayProvider: string;
    gatewayOrderId: string | null;
    gatewayPaymentId?: string | null;
    gatewaySubscriptionRef?: string | null;
    idempotencyKey?: string | null;
    metadata?: Record<string, unknown>;
    paidAt?: string | null;
  }): Promise<SubscriptionPaymentEntity> {
    if (input.amountPaise <= 0) {
      throw new RepositoryError('CONSTRAINT_VIOLATION', 'Payment amount must be strictly positive.');
    }
    if (input.gatewayOrderId) {
      for (const existing of this.state.subscriptionPayments.values()) {
        if (
          existing.gatewayProvider === input.gatewayProvider &&
          existing.gatewayOrderId === input.gatewayOrderId
        ) {
          throw new RepositoryError('CONFLICT', 'Duplicate gateway order ID.');
        }
      }
    }
    if (input.idempotencyKey) {
      for (const existing of this.state.subscriptionPayments.values()) {
        if (existing.userId === input.userId && existing.idempotencyKey === input.idempotencyKey) {
          throw new RepositoryError('CONFLICT', 'Duplicate idempotency key.');
        }
      }
    }
    const nowIso = new Date().toISOString();
    const entity: SubscriptionPaymentEntity = {
      id: crypto.randomUUID(),
      subscriptionId: input.subscriptionId,
      userId: input.userId,
      purpose: 'PLATFORM_SUBSCRIPTION_FEE',
      planCode: input.planCode,
      billingCycle: input.billingCycle,
      amountInr: Number(input.amountInr).toFixed(2),
      amountPaise: input.amountPaise,
      currency: 'INR',
      status: input.status,
      gatewayProvider: input.gatewayProvider,
      gatewayOrderId: input.gatewayOrderId,
      gatewayPaymentId: input.gatewayPaymentId ?? null,
      gatewaySubscriptionRef: input.gatewaySubscriptionRef ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      failureReason: null,
      metadata: structuredClone(input.metadata ?? {}),
      createdAt: nowIso,
      updatedAt: nowIso,
      paidAt: input.paidAt ?? null,
    };
    this.state.subscriptionPayments.set(entity.id, entity);
    return structuredClone(entity);
  }

  async updateSubscriptionPayment(
    paymentId: string,
    patch: Partial<{
      subscriptionId: string | null;
      status: PaymentStatus;
      gatewayOrderId: string | null;
      gatewayPaymentId: string | null;
      gatewaySubscriptionRef: string | null;
      failureReason: string | null;
      metadata: Record<string, unknown>;
      paidAt: string | null;
    }>,
  ): Promise<SubscriptionPaymentEntity | null> {
    const existing = this.state.subscriptionPayments.get(paymentId);
    if (!existing) return null;
    if (patch.subscriptionId !== undefined) existing.subscriptionId = patch.subscriptionId;
    if (patch.status !== undefined) existing.status = patch.status;
    if (patch.gatewayOrderId !== undefined) existing.gatewayOrderId = patch.gatewayOrderId;
    if (patch.gatewayPaymentId !== undefined) existing.gatewayPaymentId = patch.gatewayPaymentId;
    if (patch.gatewaySubscriptionRef !== undefined) {
      existing.gatewaySubscriptionRef = patch.gatewaySubscriptionRef;
    }
    if (patch.failureReason !== undefined) existing.failureReason = patch.failureReason;
    if (patch.metadata !== undefined) existing.metadata = structuredClone(patch.metadata);
    if (patch.paidAt !== undefined) existing.paidAt = patch.paidAt;
    existing.updatedAt = new Date().toISOString();
    return structuredClone(existing);
  }

  async getSubscriptionPaymentById(paymentId: string): Promise<SubscriptionPaymentEntity | null> {
    const found = this.state.subscriptionPayments.get(paymentId);
    return found ? structuredClone(found) : null;
  }

  async findSubscriptionPaymentByGatewayOrderId(
    provider: string,
    gatewayOrderId: string,
  ): Promise<SubscriptionPaymentEntity | null> {
    for (const p of this.state.subscriptionPayments.values()) {
      if (p.gatewayProvider === provider && p.gatewayOrderId === gatewayOrderId) {
        return structuredClone(p);
      }
    }
    return null;
  }

  async findSubscriptionPaymentByGatewayPaymentId(
    provider: string,
    gatewayPaymentId: string,
  ): Promise<SubscriptionPaymentEntity | null> {
    for (const p of this.state.subscriptionPayments.values()) {
      if (p.gatewayProvider === provider && p.gatewayPaymentId === gatewayPaymentId) {
        return structuredClone(p);
      }
    }
    return null;
  }

  async findSubscriptionPaymentByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<SubscriptionPaymentEntity | null> {
    for (const p of this.state.subscriptionPayments.values()) {
      if (p.userId === userId && p.idempotencyKey === idempotencyKey) {
        return structuredClone(p);
      }
    }
    return null;
  }

  async listUserSubscriptionPayments(
    userId: string,
    limit: number,
  ): Promise<SubscriptionPaymentEntity[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    return [...this.state.subscriptionPayments.values()]
      .filter((p) => p.userId === userId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, safeLimit)
      .map((p) => structuredClone(p));
  }

  async listAllSubscriptionPayments(options?: {
    status?: PaymentStatus;
    limit?: number;
    offset?: number;
  }): Promise<SubscriptionPaymentEntity[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(options?.limit ?? 50)));
    const safeOffset = Math.max(0, Math.floor(options?.offset ?? 0));
    return [...this.state.subscriptionPayments.values()]
      .filter((p) => (!options?.status ? true : p.status === options.status))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(safeOffset, safeOffset + safeLimit)
      .map((p) => structuredClone(p));
  }

  async createSubscriptionInvoiceIfNew(input: {
    invoiceNumber: string;
    paymentId: string;
    userId: string;
    planCode: string;
    billingCycle: 'MONTHLY' | 'ANNUAL';
    subtotalInr: string;
    taxInr: string;
    totalInr: string;
    status?: 'ISSUED' | 'VOID' | 'REFUNDED';
  }): Promise<SubscriptionInvoiceEntity> {
    for (const inv of this.state.subscriptionInvoices.values()) {
      if (inv.paymentId === input.paymentId) return structuredClone(inv);
    }
    const created: SubscriptionInvoiceEntity = {
      id: crypto.randomUUID(),
      invoiceNumber: input.invoiceNumber,
      paymentId: input.paymentId,
      userId: input.userId,
      planCode: input.planCode,
      billingCycle: input.billingCycle,
      subtotalInr: input.subtotalInr,
      taxInr: input.taxInr,
      totalInr: input.totalInr,
      currency: 'INR',
      issuedAt: new Date().toISOString(),
      status: input.status ?? 'ISSUED',
    };
    this.state.subscriptionInvoices.set(created.id, created);
    return structuredClone(created);
  }

  async listUserSubscriptionInvoices(
    userId: string,
    limit: number,
  ): Promise<SubscriptionInvoiceEntity[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    return [...this.state.subscriptionInvoices.values()]
      .filter((i) => i.userId === userId)
      .sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt))
      .slice(0, safeLimit)
      .map((i) => structuredClone(i));
  }

  async updateSubscriptionInvoiceStatus(
    paymentId: string,
    status: 'ISSUED' | 'VOID' | 'REFUNDED',
  ): Promise<SubscriptionInvoiceEntity | null> {
    for (const inv of this.state.subscriptionInvoices.values()) {
      if (inv.paymentId === paymentId) {
        inv.status = status;
        return structuredClone(inv);
      }
    }
    return null;
  }

  async recordPaymentWebhookEventIfNew(input: {
    providerId: string;
    eventId: string;
    eventType: string;
    gatewayPaymentId: string | null;
    gatewayOrderId: string | null;
    signatureValid: boolean;
    processingStatus: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'FAILED' | 'REJECTED';
    errorMessage?: string | null;
    payloadSanitized: Record<string, unknown>;
    processedAt?: string | null;
  }): Promise<{ created: boolean; event: PaymentWebhookEventEntity }> {
    for (const existing of this.state.paymentWebhookEvents.values()) {
      if (existing.providerId === input.providerId && existing.eventId === input.eventId) {
        return { created: false, event: structuredClone(existing) };
      }
    }
    const created: PaymentWebhookEventEntity = {
      id: crypto.randomUUID(),
      providerId: input.providerId,
      eventId: input.eventId,
      eventType: input.eventType,
      gatewayPaymentId: input.gatewayPaymentId,
      gatewayOrderId: input.gatewayOrderId,
      signatureValid: input.signatureValid,
      processingStatus: input.processingStatus,
      errorMessage: input.errorMessage ?? null,
      payloadSanitized: structuredClone(input.payloadSanitized),
      receivedAt: new Date().toISOString(),
      processedAt: input.processedAt ?? null,
    };
    this.state.paymentWebhookEvents.set(created.id, created);
    return { created: true, event: structuredClone(created) };
  }

  async updatePaymentWebhookEventStatus(
    eventRowId: string,
    patch: {
      processingStatus: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'FAILED' | 'REJECTED';
      errorMessage?: string | null;
      processedAt?: string | null;
    },
  ): Promise<PaymentWebhookEventEntity | null> {
    const existing = this.state.paymentWebhookEvents.get(eventRowId);
    if (!existing) return null;
    existing.processingStatus = patch.processingStatus;
    if (patch.errorMessage !== undefined) existing.errorMessage = patch.errorMessage;
    if (patch.processedAt !== undefined) existing.processedAt = patch.processedAt;
    return structuredClone(existing);
  }

  async listPaymentWebhookEvents(options?: {
    status?: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'FAILED' | 'REJECTED';
    limit?: number;
  }): Promise<PaymentWebhookEventEntity[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(options?.limit ?? 50)));
    return [...this.state.paymentWebhookEvents.values()]
      .filter((e) => (!options?.status ? true : e.processingStatus === options.status))
      .sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt))
      .slice(0, safeLimit)
      .map((e) => structuredClone(e));
  }

  async createPaymentRefund(input: {
    paymentId: string;
    userId: string;
    gatewayProvider: string;
    gatewayRefundId: string | null;
    amountInr: string;
    amountPaise: number;
    reason: string;
    status: RefundStatus;
    initiatedByUserId: string | null;
    processedAt?: string | null;
  }): Promise<PaymentRefundEntity> {
    const entity: PaymentRefundEntity = {
      id: crypto.randomUUID(),
      paymentId: input.paymentId,
      userId: input.userId,
      gatewayProvider: input.gatewayProvider,
      gatewayRefundId: input.gatewayRefundId,
      amountInr: Number(input.amountInr).toFixed(2),
      amountPaise: input.amountPaise,
      currency: 'INR',
      reason: input.reason,
      status: input.status,
      initiatedByUserId: input.initiatedByUserId,
      createdAt: new Date().toISOString(),
      processedAt: input.processedAt ?? null,
    };
    this.state.paymentRefunds.set(entity.id, entity);
    return structuredClone(entity);
  }

  async updatePaymentRefund(
    refundId: string,
    patch: Partial<{
      gatewayRefundId: string | null;
      status: RefundStatus;
      processedAt: string | null;
    }>,
  ): Promise<PaymentRefundEntity | null> {
    const existing = this.state.paymentRefunds.get(refundId);
    if (!existing) return null;
    if (patch.gatewayRefundId !== undefined) existing.gatewayRefundId = patch.gatewayRefundId;
    if (patch.status !== undefined) existing.status = patch.status;
    if (patch.processedAt !== undefined) existing.processedAt = patch.processedAt;
    return structuredClone(existing);
  }

  async listPaymentRefunds(options?: {
    userId?: string;
    limit?: number;
  }): Promise<PaymentRefundEntity[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(options?.limit ?? 50)));
    return [...this.state.paymentRefunds.values()]
      .filter((r) => (!options?.userId ? true : r.userId === options.userId))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, safeLimit)
      .map((r) => structuredClone(r));
  }

  async listUserPrivacyConsents(userId: string): Promise<PrivacyConsentEntity[]> {
    return [...this.state.privacyConsents.values()]
      .filter((c) => c.userId === userId)
      .sort((a, b) => a.consentType.localeCompare(b.consentType))
      .map((c) => structuredClone(c));
  }

  async upsertPrivacyConsent(input: {
    userId: string;
    consentType: PrivacyConsentType;
    consentVersion: string;
    granted: boolean;
    source: string;
    ipAddress: string;
  }): Promise<PrivacyConsentEntity> {
    const nowIso = new Date().toISOString();
    for (const existing of this.state.privacyConsents.values()) {
      if (existing.userId === input.userId && existing.consentType === input.consentType) {
        existing.consentVersion = input.consentVersion;
        existing.granted = input.granted;
        existing.source = input.source;
        existing.ipAddress = input.ipAddress;
        existing.grantedAt = input.granted ? nowIso : null;
        existing.revokedAt = input.granted ? null : nowIso;
        existing.updatedAt = nowIso;
        return structuredClone(existing);
      }
    }
    const created: PrivacyConsentEntity = {
      id: crypto.randomUUID(),
      userId: input.userId,
      consentType: input.consentType,
      consentVersion: input.consentVersion,
      granted: input.granted,
      source: input.source,
      ipAddress: input.ipAddress,
      grantedAt: input.granted ? nowIso : null,
      revokedAt: input.granted ? null : nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.privacyConsents.set(created.id, created);
    return structuredClone(created);
  }

    // Phase 14: Private per-user Angel One SmartAPI connections.
  // Only authenticated user-scoped repository operations are allowed.

  async getAngelOneConnectionByUserId(
    userId: string,
  ): Promise<AngelOneConnectionRecord | null> {
    const connection = this.state.angelOneConnections.get(userId);

    return connection ? structuredClone(connection) : null;
  }

  async upsertAngelOneConnection(input: {
    userId: string;
    apiKeyCiphertext: string;
    clientCodeCiphertext: string;
    encryptionVersion: string;
    connectionStatus: AngelOneConnectionStatus;
    consentVersion: string;
    consentGrantedAt: string;
  }): Promise<AngelOneConnectionRecord> {
    if (!this.state.users.has(input.userId)) {
      throw new RepositoryError(
        'FOREIGN_KEY_VIOLATION',
        'Angel One connection user does not exist.',
      );
    }

    const existing = this.state.angelOneConnections.get(input.userId);
    const now = new Date().toISOString();

    const connection: AngelOneConnectionRecord = {
      id: existing?.id ?? crypto.randomUUID(),
      userId: input.userId,

      apiKeyCiphertext: input.apiKeyCiphertext,
      clientCodeCiphertext: input.clientCodeCiphertext,

      encryptionVersion: input.encryptionVersion,
      connectionStatus: input.connectionStatus,

      consentVersion: input.consentVersion,
      consentGrantedAt: input.consentGrantedAt,

      consentRevokedAt: null,

      connectedAt: existing?.connectedAt ?? null,
      lastConnectedAt: existing?.lastConnectedAt ?? null,
      lastErrorCode: null,

      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.state.angelOneConnections.set(input.userId, connection);

    return structuredClone(connection);
  }

  async updateAngelOneConnection(
    userId: string,
    patch: Partial<{
      connectionStatus: AngelOneConnectionStatus;
      consentRevokedAt: string | null;
      connectedAt: string | null;
      lastConnectedAt: string | null;
      lastErrorCode: string | null;
    }>,
  ): Promise<AngelOneConnectionRecord | null> {
    const existing = this.state.angelOneConnections.get(userId);

    if (!existing) {
      return null;
    }

    const updated: AngelOneConnectionRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };

    this.state.angelOneConnections.set(userId, updated);

    return structuredClone(updated);
  }

  async deleteAngelOneConnectionByUserId(
    userId: string,
  ): Promise<boolean> {
    return this.state.angelOneConnections.delete(userId);
  }
  
  async listAuditLogs(limit: number, actionPrefix?: string): Promise<AuditLogEntity[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    return [...this.state.auditLogs]
      .filter((l) => (!actionPrefix ? true : l.action.startsWith(actionPrefix)))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, safeLimit)
      .map((l) => structuredClone(l));
  }

  async listAllUserSubscriptions(limit: number): Promise<UserSubscriptionEntity[]> {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    return [...this.state.subscriptions.values()]
      .sort((a, b) => Date.parse(b.updatedAt ?? b.startedAt) - Date.parse(a.updatedAt ?? a.startedAt))
      .slice(0, safeLimit)
      .map((s) => structuredClone(s));
  }

  async deleteUserAccountData(userId: string): Promise<boolean> {
    if (!this.state.users.has(userId)) return false;
    // Phase 14: Remove the user's private Angel One credentials.
    this.state.angelOneConnections.delete(userId);
    this.state.users.delete(userId);
    for (const [k, v] of this.state.subscriptions.entries()) {
      if (v.userId === userId) this.state.subscriptions.delete(k);
    }
    for (const [k, v] of this.state.refreshSessions.entries()) {
      if (v.userId === userId) this.state.refreshSessions.delete(k);
    }
    for (const [k, v] of this.state.actionTokens.entries()) {
      if (v.userId === userId) this.state.actionTokens.delete(k);
    }
    for (const [k, v] of this.state.watchlists.entries()) {
      if (v.userId === userId) {
        this.state.watchlists.delete(k);
        for (const [ik, iv] of this.state.watchlistItems.entries()) {
          if (iv.watchlistId === k) this.state.watchlistItems.delete(ik);
        }
      }
    }
    for (const [k, v] of this.state.savedScreeners.entries()) {
      if (v.userId === userId) this.state.savedScreeners.delete(k);
    }
    for (const [k, v] of this.state.portfolios.entries()) {
      if (v.userId === userId) {
        this.state.portfolios.delete(k);
        for (const [hk, hv] of this.state.holdings.entries()) {
          if (hv.portfolioId === k) this.state.holdings.delete(hk);
        }
      }
    }
    for (const [k, v] of this.state.privacyConsents.entries()) {
      if (v.userId === userId) this.state.privacyConsents.delete(k);
    }
    for (const [k, v] of this.state.whatsappConsents.entries()) {
      if (v.userId === userId) this.state.whatsappConsents.delete(k);
    }
    for (const [k, v] of this.state.notificationPreferences.entries()) {
      if (v.userId === userId) this.state.notificationPreferences.delete(k);
    }
    for (const [k, v] of this.state.notificationDeliveries.entries()) {
      if (v.userId === userId) this.state.notificationDeliveries.delete(k);
    }
    for (const [k, v] of this.state.subscriptionPayments.entries()) {
      if (v.userId === userId) this.state.subscriptionPayments.delete(k);
    }
    for (const [k, v] of this.state.subscriptionInvoices.entries()) {
      if (v.userId === userId) this.state.subscriptionInvoices.delete(k);
    }
    for (const [k, v] of this.state.paymentRefunds.entries()) {
      if (v.userId === userId) this.state.paymentRefunds.delete(k);
    }
    return true;
  }
}
