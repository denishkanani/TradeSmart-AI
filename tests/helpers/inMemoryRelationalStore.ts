/**
 * @fileoverview Test-only relational persistence repository mirroring PostgreSQL schema constraints,
 * foreign keys, unique indexes, check constraints, cascade deletes, and atomic transaction rollbacks.
 * NEVER imported into production runtime (`server.ts` / `backend/app.ts`).
 */

import crypto from 'node:crypto';
import {
  RepositoryError,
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
  PortfolioAlertEventEntity,
  PortfolioAlertRuleEntity,
  PortfolioAlertType,
  PortfolioPerformanceSnapshotEntity,
  PortfolioTrackerEntity,
  PortfolioTransactionEntity,
  PortfolioTransactionType,
  RefreshSessionEntity,
  RiskReportHistoryEntity,
  RiskReportType,
  SavedScreenerEntity,
  SavedScreenerFilterRule,
  ScreenerExchangeScope,
  ScreenerLogicalOperator,
  SubscriptionStatus,
  SubscriptionTier,
  TrackedHoldingEntity,
  UserEntity,
  UserRole,
  UserSubscriptionEntity,
  WatchlistEntity,
  WatchlistItemEntity,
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
      cancelledAt: null,
      autoRenew: false,
      gatewayProvider: 'unconfigured',
      gatewaySubscriptionRef: null,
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
}
