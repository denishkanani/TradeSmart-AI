/**
 * @fileoverview Persistence repository interface decoupling business services from concrete PostgreSQL driver
 * while enforcing strict relational, transactional, and ownership contracts.
 */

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
    item: { exchange: 'NSE' | 'BSE'; symbol: string; notes?: string },
  ): Promise<WatchlistItemEntity>;
  updateWatchlistItemNotes(
    watchlistId: string,
    itemId: string,
    notes: string,
  ): Promise<WatchlistItemEntity | null>;
  removeWatchlistItem(watchlistId: string, itemId: string): Promise<boolean>;

  // Saved Screeners (Phase 7)
  countUserSavedScreeners(userId: string): Promise<number>;
  listUserSavedScreeners(userId: string): Promise<SavedScreenerEntity[]>;
  getSavedScreenerById(screenerId: string): Promise<SavedScreenerEntity | null>;
  createSavedScreener(input: {
    userId: string;
    name: string;
    description: string;
    exchangeScope: ScreenerExchangeScope;
    logic: ScreenerLogicalOperator;
    filters: SavedScreenerFilterRule[];
  }): Promise<SavedScreenerEntity>;
  updateSavedScreener(
    screenerId: string,
    userId: string,
    patch: {
      name?: string;
      description?: string;
      exchangeScope?: ScreenerExchangeScope;
      logic?: ScreenerLogicalOperator;
      filters?: SavedScreenerFilterRule[];
    },
  ): Promise<SavedScreenerEntity | null>;
  deleteSavedScreener(screenerId: string, userId: string): Promise<boolean>;

  // Portfolios & Holdings
  countUserPortfolios(userId: string): Promise<number>;
  listUserPortfolios(userId: string): Promise<PortfolioTrackerEntity[]>;
  createPortfolio(
    userId: string,
    name: string,
    description?: string,
  ): Promise<PortfolioTrackerEntity>;
  getPortfolioById(portfolioId: string): Promise<PortfolioTrackerEntity | null>;
  renamePortfolio(
    portfolioId: string,
    userId: string,
    name: string,
    description?: string,
  ): Promise<PortfolioTrackerEntity | null>;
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
    tags?: string[];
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
      tags?: string[];
    },
  ): Promise<TrackedHoldingEntity | null>;
  deleteTrackedHolding(holdingId: string, portfolioId: string): Promise<boolean>;

  // Phase 10: Historical Non-Executable Transaction Ledger
  countPortfolioTransactions(portfolioId: string): Promise<number>;
  listPortfolioTransactions(
    portfolioId: string,
    options?: { limit?: number; offset?: number; symbol?: string; entryType?: PortfolioTransactionType },
  ): Promise<PortfolioTransactionEntity[]>;
  getPortfolioTransactionById(transactionId: string): Promise<PortfolioTransactionEntity | null>;
  createPortfolioTransaction(input: {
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
  }): Promise<PortfolioTransactionEntity>;
  updatePortfolioTransaction(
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
  ): Promise<PortfolioTransactionEntity | null>;
  deletePortfolioTransaction(transactionId: string, portfolioId: string): Promise<boolean>;

  // Phase 10: Informational Portfolio Alert Rules & Events
  countPortfolioAlertRules(portfolioId: string): Promise<number>;
  listPortfolioAlertRules(portfolioId: string): Promise<PortfolioAlertRuleEntity[]>;
  getPortfolioAlertRuleById(ruleId: string): Promise<PortfolioAlertRuleEntity | null>;
  createPortfolioAlertRule(input: {
    portfolioId: string;
    userId: string;
    alertType: PortfolioAlertType;
    exchange: 'NSE' | 'BSE' | null;
    symbol: string | null;
    thresholdValue: number;
    cooldownMinutes: number;
    isActive: boolean;
    notes: string;
  }): Promise<PortfolioAlertRuleEntity>;
  updatePortfolioAlertRule(
    ruleId: string,
    portfolioId: string,
    patch: {
      thresholdValue?: number;
      cooldownMinutes?: number;
      isActive?: boolean;
      notes?: string;
      lastTriggeredAt?: string | null;
    },
  ): Promise<PortfolioAlertRuleEntity | null>;
  deletePortfolioAlertRule(ruleId: string, portfolioId: string): Promise<boolean>;
  listPortfolioAlertEvents(portfolioId: string, limit: number): Promise<PortfolioAlertEventEntity[]>;
  createPortfolioAlertEventIfNew(input: {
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
  }): Promise<{ created: boolean; event: PortfolioAlertEventEntity }>;

  // Phase 10: Performance Snapshots
  upsertPortfolioPerformanceSnapshot(input: {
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
  }): Promise<PortfolioPerformanceSnapshotEntity>;
  listPortfolioPerformanceSnapshots(
    portfolioId: string,
    limit: number,
  ): Promise<PortfolioPerformanceSnapshotEntity[]>;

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

  // AI Research History, Usage & Cached Market Summaries (Phase 8)
  createAiResearchHistory(input: {
    userId: string;
    instrumentId: string;
    exchange: 'NSE' | 'BSE';
    symbol: string;
    researchType: AiResearchType;
    structuredResult: Record<string, unknown>;
    providerId: string;
    modelId: string;
    evidenceMetadata: Record<string, unknown>;
  }): Promise<AiResearchHistoryEntity>;
  listUserAiResearchHistory(userId: string, limit: number): Promise<AiResearchHistoryEntity[]>;
  getAiResearchHistoryById(id: string): Promise<AiResearchHistoryEntity | null>;
  deleteAiResearchHistory(id: string, userId: string): Promise<boolean>;

  createAiUsageLog(input: {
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
  }): Promise<AiUsageLogEntity>;
  countUserDailyAiRequests(userId: string, sinceIso: string): Promise<number>;
  getUserAiUsageSummary(
    userId: string,
    sinceIso: string,
  ): Promise<{
    dailyCount: number;
    totalRequests: number;
    totalTokensToday: number;
    recentLogs: AiUsageLogEntity[];
  }>;

  getCachedAiMarketSummary(cacheKey: string): Promise<AiMarketSummaryEntity | null>;
  upsertCachedAiMarketSummary(input: {
    cacheKey: string;
    summaryType: 'DAILY_MARKET_SUMMARY' | 'MARKET_TREND_ANALYSIS';
    exchangeScope: ScreenerExchangeScope;
    dataFingerprint: string;
    structuredResult: Record<string, unknown>;
    evidenceMetadata: Record<string, unknown>;
    providerId: string;
    modelId: string;
    expiresAt: string;
  }): Promise<AiMarketSummaryEntity>;

  // Risk Report History (Phase 9)
  createRiskReportHistory(input: {
    userId: string;
    reportType: RiskReportType;
    title: string;
    subjectKey: string;
    portfolioId: string | null;
    summaryMetrics: Record<string, unknown>;
    fullReport: Record<string, unknown>;
    calculationMetadata: Record<string, unknown>;
  }): Promise<RiskReportHistoryEntity>;
  listUserRiskReportHistory(userId: string, limit: number): Promise<RiskReportHistoryEntity[]>;
  getRiskReportHistoryById(id: string): Promise<RiskReportHistoryEntity | null>;
  deleteRiskReportHistory(id: string, userId: string): Promise<boolean>;
}
