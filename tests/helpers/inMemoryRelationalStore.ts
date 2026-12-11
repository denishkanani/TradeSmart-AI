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
} from '../../backend/models/entities';

interface RelationalSnapshot {
  users: Map<string, Omit<UserEntity, 'tier'>>;
  subscriptions: Map<string, UserSubscriptionEntity>;
  refreshSessions: Map<string, RefreshSessionEntity>;
  actionTokens: Map<string, AuthActionTokenEntity>;
  watchlists: Map<string, WatchlistEntity>;
  watchlistItems: Map<string, WatchlistItemEntity>;
  portfolios: Map<string, PortfolioTrackerEntity>;
  holdings: Map<string, TrackedHoldingEntity>;
  auditLogs: AuditLogEntity[];
}

function cloneSnapshot(src: RelationalSnapshot): RelationalSnapshot {
  return {
    users: new Map([...src.users.entries()].map(([k, v]) => [k, { ...v }])),
    subscriptions: new Map([...src.subscriptions.entries()].map(([k, v]) => [k, { ...v }])),
    refreshSessions: new Map([...src.refreshSessions.entries()].map(([k, v]) => [k, { ...v }])),
    actionTokens: new Map([...src.actionTokens.entries()].map(([k, v]) => [k, { ...v }])),
    watchlists: new Map([...src.watchlists.entries()].map(([k, v]) => [k, { ...v }])),
    watchlistItems: new Map([...src.watchlistItems.entries()].map(([k, v]) => [k, { ...v }])),
    portfolios: new Map([...src.portfolios.entries()].map(([k, v]) => [k, { ...v }])),
    holdings: new Map([...src.holdings.entries()].map(([k, v]) => [k, { ...v }])),
    auditLogs: src.auditLogs.map((l) => ({ ...l, metadata: { ...l.metadata } })),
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
    portfolios: new Map(),
    holdings: new Map(),
    auditLogs: [],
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
    item: { exchange: 'NSE' | 'BSE'; symbol: string },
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
      createdAt: new Date().toISOString(),
    };
    this.state.watchlistItems.set(created.id, created);
    return { ...created };
  }

  async removeWatchlistItem(watchlistId: string, itemId: string): Promise<boolean> {
    const existing = this.state.watchlistItems.get(itemId);
    if (!existing || existing.watchlistId !== watchlistId) return false;
    this.state.watchlistItems.delete(itemId);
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

  async createPortfolio(userId: string, name: string): Promise<PortfolioTrackerEntity> {
    if (!this.state.users.has(userId)) {
      throw new RepositoryError('FOREIGN_KEY_VIOLATION', 'User does not exist.');
    }
    const nowIso = new Date().toISOString();
    const portfolio: PortfolioTrackerEntity = {
      id: crypto.randomUUID(),
      userId,
      name,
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
  ): Promise<PortfolioTrackerEntity | null> {
    const p = this.state.portfolios.get(portfolioId);
    if (!p || p.userId !== userId) return null;
    p.name = name;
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
    return true;
  }

  async countPortfolioHoldings(portfolioId: string): Promise<number> {
    return [...this.state.holdings.values()].filter((h) => h.portfolioId === portfolioId).length;
  }

  async listPortfolioHoldings(portfolioId: string): Promise<TrackedHoldingEntity[]> {
    return [...this.state.holdings.values()]
      .filter((h) => h.portfolioId === portfolioId)
      .map((h) => ({ ...h }));
  }

  async getHoldingById(holdingId: string): Promise<TrackedHoldingEntity | null> {
    const h = this.state.holdings.get(holdingId);
    return h ? { ...h } : null;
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
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state.holdings.set(holding.id, holding);
    return { ...holding };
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
    const h = this.state.holdings.get(holdingId);
    if (!h || h.portfolioId !== portfolioId) return null;
    if (patch.quantity !== undefined) h.quantity = patch.quantity;
    if (patch.averagePurchasePriceInr !== undefined) {
      h.averagePurchasePriceInr = Number(patch.averagePurchasePriceInr).toFixed(2);
    }
    if (patch.purchaseDate !== undefined) h.purchaseDate = patch.purchaseDate;
    if (patch.sector !== undefined) h.sector = patch.sector;
    if (patch.notes !== undefined) h.notes = patch.notes;
    h.updatedAt = new Date().toISOString();
    return { ...h };
  }

  async deleteTrackedHolding(holdingId: string, portfolioId: string): Promise<boolean> {
    const h = this.state.holdings.get(holdingId);
    if (!h || h.portfolioId !== portfolioId) return false;
    this.state.holdings.delete(holdingId);
    return true;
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
}
