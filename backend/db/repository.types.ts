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
// Phase 14: Private per-user Angel One connection persistence.
// Ciphertext is returned only to trusted backend services.
// Never send this record directly in an API response.

export type AngelOneConnectionStatus =
  | 'DISCONNECTED'
  | 'PENDING'
  | 'CONNECTED'
  | 'REAUTH_REQUIRED'
  | 'ERROR';

export interface AngelOneConnectionRecord {
  id: string;
  userId: string;
  apiKeyCiphertext: string;
  clientCodeCiphertext: string;
  encryptionVersion: string;
  connectionStatus: AngelOneConnectionStatus;
  consentVersion: string;
  consentGrantedAt: string;
  consentRevokedAt: string | null;
  connectedAt: string | null;
  lastConnectedAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersistenceRepository {
  readonly isConfigured: boolean;

  withTransaction<T>(fn: (txRepo: PersistenceRepository) => Promise<T>): Promise<T>;


    // Phase 14: Per-user private Angel One SmartAPI connections.
  // Every method is scoped by authenticated userId.

  getAngelOneConnectionByUserId(
    userId: string,
  ): Promise<AngelOneConnectionRecord | null>;

  upsertAngelOneConnection(input: {
    userId: string;
    apiKeyCiphertext: string;
    clientCodeCiphertext: string;
    encryptionVersion: string;
    connectionStatus: AngelOneConnectionStatus;
    consentVersion: string;
    consentGrantedAt: string;
  }): Promise<AngelOneConnectionRecord>;

  updateAngelOneConnection(
    userId: string,
    patch: Partial<{
      connectionStatus: AngelOneConnectionStatus;
      consentRevokedAt: string | null;
      connectedAt: string | null;
      lastConnectedAt: string | null;
      lastErrorCode: string | null;
    }>,
  ): Promise<AngelOneConnectionRecord | null>;

  deleteAngelOneConnectionByUserId(
    userId: string,
  ): Promise<boolean>;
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
  listUsers(
    limit: number,
    offset: number,
  ): Promise<Array<{ id: string; subscriptionTier: SubscriptionTier }>>;

  // Refresh Sessions
  createRefreshSession(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: string;
    deviceLabel: string | null;
  }): Promise<RefreshSessionEntity>;
  findRefreshSessionByTokenHash(tokenHash: string): Promise<RefreshSessionEntity | null>;
  findRefreshSessionById(sessionId: string): Promise<RefreshSessionEntity | null>;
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
      autoRenew?: boolean;
      gatewayProvider?: string;
      gatewaySubscriptionRef?: string | null;
      cancelledAt?: string | null;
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

  // Phase 11: Daily Market Reports & IST Scheduling
  createOrGetMarketReportByScheduleKey(input: {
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
  }): Promise<{ created: boolean; report: MarketReportEntity }>;
  upsertMarketReport(input: {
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
  }): Promise<MarketReportEntity>;
  listMarketReports(options?: {
    reportType?: MarketReportType;
    limit?: number;
    offset?: number;
  }): Promise<MarketReportEntity[]>;
  getMarketReportById(reportId: string): Promise<MarketReportEntity | null>;
  getLatestMarketReport(reportType?: MarketReportType): Promise<MarketReportEntity | null>;

  createOrAcquireScheduledReportJob(input: {
    jobKey: string;
    reportType: MarketReportType;
    scheduledForIst: string;
    istDate: string;
    maxAttempts: number;
    metadata?: Record<string, unknown>;
  }): Promise<{ acquired: boolean; job: ScheduledReportJobEntity }>;
  updateScheduledReportJob(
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
  ): Promise<ScheduledReportJobEntity | null>;
  listScheduledReportJobs(limit: number): Promise<ScheduledReportJobEntity[]>;
  getScheduledReportJobByKey(jobKey: string): Promise<ScheduledReportJobEntity | null>;

  // Phase 11: Notification Preferences, Explicit WhatsApp Consent, Templates & Delivery Tracking
  getNotificationPreferences(userId: string): Promise<NotificationPreferencesEntity | null>;
  upsertNotificationPreferences(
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
  ): Promise<NotificationPreferencesEntity>;

  getWhatsAppConsentByUserId(userId: string): Promise<WhatsAppConsentEntity | null>;
  findWhatsAppConsentsByPhoneHash(phoneHash: string): Promise<WhatsAppConsentEntity[]>;
  upsertWhatsAppConsent(input: {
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
  }): Promise<WhatsAppConsentEntity>;
  deleteWhatsAppConsent(userId: string): Promise<boolean>;

  listWhatsAppTemplates(): Promise<WhatsAppTemplateRegistryEntity[]>;
  getWhatsAppTemplate(
    templateId: string,
    language?: string,
  ): Promise<WhatsAppTemplateRegistryEntity | null>;
  upsertWhatsAppTemplate(input: {
    templateId: string;
    templateName: string;
    language: string;
    category: string;
    approvalStatus: TemplateApprovalStatus;
    templateVersion: string;
    variableSchema: Record<string, unknown>;
    bodyPreview: string;
    providerTemplateRef: string | null;
  }): Promise<WhatsAppTemplateRegistryEntity>;

  createNotificationDeliveryIdempotent(input: {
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
  }): Promise<{ created: boolean; delivery: NotificationDeliveryEntity }>;
  updateNotificationDelivery(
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
  ): Promise<NotificationDeliveryEntity | null>;
  getNotificationDeliveryById(deliveryId: string): Promise<NotificationDeliveryEntity | null>;
  getNotificationDeliveryByProviderMessageId(
    providerMessageId: string,
  ): Promise<NotificationDeliveryEntity | null>;
  listUserNotificationDeliveries(
    userId: string,
    options?: {
      channel?: NotificationChannel;
      category?: NotificationCategory;
      unreadOnly?: boolean;
      limit?: number;
      offset?: number;
    },
  ): Promise<NotificationDeliveryEntity[]>;
  markNotificationRead(
    notificationId: string,
    userId: string,
    readAt: string,
  ): Promise<NotificationDeliveryEntity | null>;
  listPendingRetryDeliveries(referenceIso: string, limit: number): Promise<NotificationDeliveryEntity[]>;

  recordWebhookEventIfNew(input: {
    providerId: string;
    eventId: string;
    providerMessageId: string | null;
    eventType: string;
    signatureValid: boolean;
    eventTimestamp: string;
    processingStatus: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'UNMATCHED' | 'REJECTED';
    payloadSanitized: Record<string, unknown>;
  }): Promise<{ created: boolean; event: NotificationWebhookEventEntity }>;

  // Phase 12: Subscription Payments, Invoices, Payment Webhooks, Refunds, Privacy Consents & Admin Monitoring
  createSubscriptionPayment(input: {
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
  }): Promise<SubscriptionPaymentEntity>;
  updateSubscriptionPayment(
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
  ): Promise<SubscriptionPaymentEntity | null>;
  getSubscriptionPaymentById(paymentId: string): Promise<SubscriptionPaymentEntity | null>;
  findSubscriptionPaymentByGatewayOrderId(
    provider: string,
    gatewayOrderId: string,
  ): Promise<SubscriptionPaymentEntity | null>;
  findSubscriptionPaymentByGatewayPaymentId(
    provider: string,
    gatewayPaymentId: string,
  ): Promise<SubscriptionPaymentEntity | null>;
  findSubscriptionPaymentByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
  ): Promise<SubscriptionPaymentEntity | null>;
  listUserSubscriptionPayments(userId: string, limit: number): Promise<SubscriptionPaymentEntity[]>;
  listAllSubscriptionPayments(options?: {
    status?: PaymentStatus;
    limit?: number;
    offset?: number;
  }): Promise<SubscriptionPaymentEntity[]>;

  createSubscriptionInvoiceIfNew(input: {
    invoiceNumber: string;
    paymentId: string;
    userId: string;
    planCode: string;
    billingCycle: 'MONTHLY' | 'ANNUAL';
    subtotalInr: string;
    taxInr: string;
    totalInr: string;
    status?: 'ISSUED' | 'VOID' | 'REFUNDED';
  }): Promise<SubscriptionInvoiceEntity>;
  listUserSubscriptionInvoices(userId: string, limit: number): Promise<SubscriptionInvoiceEntity[]>;
  updateSubscriptionInvoiceStatus(
    paymentId: string,
    status: 'ISSUED' | 'VOID' | 'REFUNDED',
  ): Promise<SubscriptionInvoiceEntity | null>;

  recordPaymentWebhookEventIfNew(input: {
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
  }): Promise<{ created: boolean; event: PaymentWebhookEventEntity }>;
  updatePaymentWebhookEventStatus(
    eventRowId: string,
    patch: {
      processingStatus: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'FAILED' | 'REJECTED';
      errorMessage?: string | null;
      processedAt?: string | null;
    },
  ): Promise<PaymentWebhookEventEntity | null>;
  listPaymentWebhookEvents(options?: {
    status?: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'FAILED' | 'REJECTED';
    limit?: number;
  }): Promise<PaymentWebhookEventEntity[]>;

  createPaymentRefund(input: {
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
  }): Promise<PaymentRefundEntity>;
  updatePaymentRefund(
    refundId: string,
    patch: Partial<{
      gatewayRefundId: string | null;
      status: RefundStatus;
      processedAt: string | null;
    }>,
  ): Promise<PaymentRefundEntity | null>;
  listPaymentRefunds(options?: { userId?: string; limit?: number }): Promise<PaymentRefundEntity[]>;

  listUserPrivacyConsents(userId: string): Promise<PrivacyConsentEntity[]>;
  upsertPrivacyConsent(input: {
    userId: string;
    consentType: PrivacyConsentType;
    consentVersion: string;
    granted: boolean;
    source: string;
    ipAddress: string;
  }): Promise<PrivacyConsentEntity>;

  listAuditLogs(limit: number, actionPrefix?: string): Promise<AuditLogEntity[]>;
  listAllUserSubscriptions(limit: number): Promise<UserSubscriptionEntity[]>;
  deleteUserAccountData(userId: string): Promise<boolean>;
}
