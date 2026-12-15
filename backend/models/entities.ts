/**
 * @fileoverview Relational domain entity definitions mirroring the PostgreSQL schema.
 * TradeSmart AI is a non-custodial research and portfolio tracking platform (NOT a broker, bank, or wallet).
 * Monetary fields for manual cost-basis tracking and subscription billing use fixed-precision INR strings.
 */

export type UserRole = 'USER' | 'ADMIN' | 'SUPPORT';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION' | 'DEACTIVATED';
export type SubscriptionTier = 'FREE' | 'PAID';
export type AccountTier = SubscriptionTier;

export type BillingCycle = 'MONTHLY' | 'ANNUAL';
export type SubscriptionStatus = 'ACTIVE' | 'TRIALING' | 'PAST_DUE' | 'CANCELLED' | 'EXPIRED';
export type PaymentStatus = 'PENDING' | 'AUTHORIZED' | 'CAPTURED' | 'SUCCEEDED' | 'FAILED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';
export type RefundStatus = 'PENDING' | 'PROCESSED' | 'FAILED';

export interface UserEntity {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  tier: SubscriptionTier;
  accountStatus: AccountStatus;
  passwordHash: string;
  isActive: boolean;
  termsAcceptedAt: string;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SafeUserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  tier: SubscriptionTier;
  accountStatus: AccountStatus;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RefreshSessionEntity {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  replacedBySessionId: string | null;
  deviceLabel: string | null;
  createdAt: string;
  lastUsedAt: string;
}

export interface AuthActionTokenEntity {
  id: string;
  userId: string;
  purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET';
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

/**
 * Subscription lifecycle record — strictly for platform software access, NEVER investment custody.
 */
export interface UserSubscriptionEntity {
  id: string;
  userId: string;
  tier: SubscriptionTier;
  planCode: string;
  status: SubscriptionStatus;
  billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL';
  startedAt: string;
  expiresAt: string | null;
  cancelledAt: string | null;
  autoRenew: boolean;
  gatewayProvider: string;
  gatewaySubscriptionRef: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SubscriptionPaymentEntity {
  id: string;
  subscriptionId: string | null;
  userId: string;
  purpose: 'PLATFORM_SUBSCRIPTION_FEE';
  planCode: string;
  billingCycle: 'MONTHLY' | 'ANNUAL';
  amountInr: string;
  amountPaise: number;
  currency: 'INR';
  status: PaymentStatus;
  gatewayProvider: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  gatewaySubscriptionRef: string | null;
  idempotencyKey: string | null;
  failureReason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
}

export interface SubscriptionInvoiceEntity {
  id: string;
  invoiceNumber: string;
  paymentId: string;
  userId: string;
  planCode: string;
  billingCycle: 'MONTHLY' | 'ANNUAL';
  subtotalInr: string;
  taxInr: string;
  totalInr: string;
  currency: 'INR';
  issuedAt: string;
  status: 'ISSUED' | 'VOID' | 'REFUNDED';
}

export interface PaymentWebhookEventEntity {
  id: string;
  providerId: string;
  eventId: string;
  eventType: string;
  gatewayPaymentId: string | null;
  gatewayOrderId: string | null;
  signatureValid: boolean;
  processingStatus: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'FAILED' | 'REJECTED';
  errorMessage: string | null;
  payloadSanitized: Record<string, unknown>;
  receivedAt: string;
  processedAt: string | null;
}

export interface PaymentRefundEntity {
  id: string;
  paymentId: string;
  userId: string;
  gatewayProvider: string;
  gatewayRefundId: string | null;
  amountInr: string;
  amountPaise: number;
  currency: 'INR';
  reason: string;
  status: RefundStatus;
  initiatedByUserId: string | null;
  createdAt: string;
  processedAt: string | null;
}

export type PrivacyConsentType =
  | 'TERMS_OF_SERVICE'
  | 'PRIVACY_POLICY'
  | 'SUBSCRIPTION_BILLING_TERMS'
  | 'MARKET_INTELLIGENCE_DISCLAIMER'
  | 'WHATSAPP_ALERTS';

export interface PrivacyConsentEntity {
  id: string;
  userId: string;
  consentType: PrivacyConsentType;
  consentVersion: string;
  granted: boolean;
  source: string;
  ipAddress: string;
  grantedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Manual portfolio tracking container (no wallet, no cash deposits, no order execution).
 */
export interface PortfolioTrackerEntity {
  id: string;
  userId: string;
  name: string;
  description?: string;
  currency: 'INR';
  trackingMode: 'MANUAL_HOLDINGS_ONLY';
  createdAt: string;
  updatedAt: string;
}

export interface TrackedHoldingEntity {
  id: string;
  portfolioId: string;
  exchange: 'NSE' | 'BSE';
  symbol: string;
  quantity: number;
  averagePurchasePriceInr: string;
  purchaseDate: string; // ISO date YYYY-MM-DD
  sector: string;
  notes: string;
  tags?: string[];
  createdAt?: string;
  updatedAt: string;
}

export interface WatchlistEntity {
  id: string;
  userId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface WatchlistItemEntity {
  id: string;
  watchlistId: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
  notes: string;
  createdAt: string;
}

export type ScreenerExchangeScope = 'ALL' | 'NSE' | 'BSE';
export type ScreenerLogicalOperator = 'AND' | 'OR';

export interface SavedScreenerFilterRule {
  field: string;
  operator: string;
  value?: number | string | boolean;
  valueTo?: number;
}

export interface SavedScreenerEntity {
  id: string;
  userId: string;
  name: string;
  description: string;
  exchangeScope: ScreenerExchangeScope;
  logic: ScreenerLogicalOperator;
  filters: SavedScreenerFilterRule[];
  createdAt: string;
  updatedAt: string;
}

export interface AlertRuleEntity {
  id: string;
  userId: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
  condition: 'ABOVE_PRICE' | 'BELOW_PRICE' | 'PCT_CHANGE';
  thresholdValue: number;
  isActive: boolean;
  createdAt: string;
}

export interface AuditLogEntity {
  id: string;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type AiResearchType =
  | 'STOCK_RESEARCH_BASIC'
  | 'STOCK_RESEARCH_DETAILED'
  | 'MARKET_SUMMARY'
  | 'MARKET_TRENDS'
  | 'NEWS_DIGEST'
  | 'RISK_EXPLANATION'
  | 'PORTFOLIO_EXPLANATION';

export type AiUsageStatus =
  | 'SUCCESS'
  | 'CACHED'
  | 'UNCONFIGURED'
  | 'VALIDATION_FAILED'
  | 'TIMEOUT'
  | 'ERROR';

export interface AiResearchHistoryEntity {
  id: string;
  userId: string;
  instrumentId: string;
  exchange: 'NSE' | 'BSE';
  symbol: string;
  researchType: AiResearchType;
  structuredResult: Record<string, unknown>;
  providerId: string;
  modelId: string;
  evidenceMetadata: Record<string, unknown>;
  createdAt: string;
}

export interface AiUsageLogEntity {
  id: string;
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
  createdAt: string;
}

export interface AiMarketSummaryEntity {
  id: string;
  cacheKey: string;
  summaryType: 'DAILY_MARKET_SUMMARY' | 'MARKET_TREND_ANALYSIS';
  exchangeScope: ScreenerExchangeScope;
  dataFingerprint: string;
  structuredResult: Record<string, unknown>;
  evidenceMetadata: Record<string, unknown>;
  providerId: string;
  modelId: string;
  expiresAt: string;
  createdAt: string;
}

export type RiskReportType =
  | 'STOCK_RISK'
  | 'PORTFOLIO_RISK'
  | 'CORRELATION_ANALYSIS'
  | 'SCENARIO_STRESS';

export interface RiskReportHistoryEntity {
  id: string;
  userId: string;
  reportType: RiskReportType;
  title: string;
  subjectKey: string;
  portfolioId: string | null;
  summaryMetrics: Record<string, unknown>;
  fullReport: Record<string, unknown>;
  calculationMetadata: Record<string, unknown>;
  createdAt: string;
}

// Phase 10: Historical Non-Executable Transaction Ledger, Informational Alerts & Snapshots
export type PortfolioTransactionType =
  | 'MANUAL_BUY_RECORD'
  | 'MANUAL_SELL_RECORD'
  | 'DIVIDEND_RECORD'
  | 'BONUS_RECORD'
  | 'SPLIT_ADJUSTMENT'
  | 'OTHER_ADJUSTMENT';

export interface PortfolioTransactionEntity {
  id: string;
  portfolioId: string;
  userId: string;
  entryType: PortfolioTransactionType;
  entryDate: string; // ISO YYYY-MM-DD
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
  createdAt: string;
  updatedAt: string;
}

export type PortfolioAlertType =
  | 'HOLDING_PCT_MOVE'
  | 'HOLDING_PRICE_ABOVE'
  | 'HOLDING_PRICE_BELOW'
  | 'PORTFOLIO_VALUE_CHANGE_PCT'
  | 'CONCENTRATION_THRESHOLD'
  | 'DATA_STALE_OR_UNAVAILABLE';

export interface PortfolioAlertRuleEntity {
  id: string;
  portfolioId: string;
  userId: string;
  alertType: PortfolioAlertType;
  exchange: 'NSE' | 'BSE' | null;
  symbol: string | null;
  thresholdValue: number;
  cooldownMinutes: number;
  isActive: boolean;
  notes: string;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioAlertEventEntity {
  id: string;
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
  acknowledgedAt: string | null;
  triggeredAt: string;
}

export interface PortfolioPerformanceSnapshotEntity {
  id: string;
  portfolioId: string;
  userId: string;
  snapshotDate: string; // YYYY-MM-DD
  investedCapitalInr: string;
  estimatedMarketValueInr: string | null;
  unrealizedPnlInr: string | null;
  realizedPnlInr: string;
  dividendIncomeInr: string;
  valuationComplete: boolean;
  dataFreshness: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

// Phase 11: Daily Market Reports, Scheduling, Notifications & Explicit WhatsApp Consent
export type MarketReportType = 'PRE_MARKET' | 'POST_MARKET' | 'WEEKLY_SUMMARY';
export type MarketReportStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'STALE';
export type ReportGenerationMode = 'AI_ENHANCED' | 'DETERMINISTIC_FALLBACK' | 'UNAVAILABLE';

export interface MarketReportEntity {
  id: string;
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
  createdAt: string;
}

export type ScheduledJobStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'SKIPPED_HOLIDAY'
  | 'DEAD_LETTER';

export interface ScheduledReportJobEntity {
  id: string;
  jobKey: string;
  reportType: MarketReportType;
  scheduledForIst: string;
  istDate: string;
  status: ScheduledJobStatus;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  reportId: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export type NotificationChannel = 'IN_APP' | 'WHATSAPP';
export type NotificationCategory =
  | 'DAILY_MARKET_REPORT'
  | 'WATCHLIST_ALERT'
  | 'PORTFOLIO_ALERT'
  | 'RISK_NOTIFICATION'
  | 'SYSTEM_NOTIFICATION';

export type DeliveryStatus =
  | 'PENDING'
  | 'QUEUED'
  | 'SENT'
  | 'DELIVERED'
  | 'READ'
  | 'FAILED'
  | 'DEAD_LETTER'
  | 'CANCELLED';

export type ConsentStatus = 'PENDING_VERIFICATION' | 'OPTED_IN' | 'OPTED_OUT' | 'REVOKED';
export type TemplateApprovalStatus =
  | 'CONFIGURED'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'DISABLED';

export interface NotificationPreferencesEntity {
  id: string;
  userId: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface ConsentAuditEntry {
  action:
    | 'PHONE_SUBMITTED'
    | 'PHONE_VERIFIED'
    | 'CONSENT_GRANTED'
    | 'CATEGORIES_UPDATED'
    | 'CONSENT_REVOKED'
    | 'OPTED_OUT';
  timestamp: string;
  source: string;
  consentVersion: string;
  categories: NotificationCategory[];
  note: string;
}

export interface WhatsAppConsentEntity {
  id: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppTemplateRegistryEntity {
  id: string;
  templateId: string;
  templateName: string;
  language: string;
  category: string;
  approvalStatus: TemplateApprovalStatus;
  templateVersion: string;
  variableSchema: Record<string, unknown>;
  bodyPreview: string;
  providerTemplateRef: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDeliveryEntity {
  id: string;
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
  providerMessageId: string | null;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  expiresAt: string | null;
  readAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  lastErrorCategory: string | null;
  lastErrorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationWebhookEventEntity {
  id: string;
  providerId: string;
  eventId: string;
  providerMessageId: string | null;
  eventType: string;
  signatureValid: boolean;
  eventTimestamp: string;
  processingStatus: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'UNMATCHED' | 'REJECTED';
  payloadSanitized: Record<string, unknown>;
  receivedAt: string;
}

