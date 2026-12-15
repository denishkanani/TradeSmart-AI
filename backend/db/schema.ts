/**
 * @fileoverview Drizzle ORM PostgreSQL schema for TradeSmart AI Phase 4.
 * Non-custodial intelligence & manual portfolio tracking schema: zero wallet/cash/order columns.
 */

import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', ['USER', 'ADMIN', 'SUPPORT']);
export const accountStatusEnum = pgEnum('account_status', [
  'ACTIVE',
  'SUSPENDED',
  'PENDING_VERIFICATION',
  'DEACTIVATED',
]);
export const exchangeEnum = pgEnum('exchange_code', ['NSE', 'BSE']);
export const subscriptionTierEnum = pgEnum('subscription_tier', ['FREE', 'PAID']);
export const subscriptionStatusEnum = pgEnum('subscription_status', [
  'ACTIVE',
  'TRIALING',
  'PAST_DUE',
  'CANCELLED',
  'EXPIRED',
]);
export const billingIntervalEnum = pgEnum('billing_interval', ['NONE', 'MONTHLY', 'ANNUAL']);
export const actionTokenPurposeEnum = pgEnum('auth_action_purpose', ['EMAIL_VERIFY', 'PASSWORD_RESET']);
export const screenerExchangeScopeEnum = pgEnum('screener_exchange_scope', ['ALL', 'NSE', 'BSE']);
export const screenerLogicEnum = pgEnum('screener_logic_operator', ['AND', 'OR']);
export const aiResearchTypeEnum = pgEnum('ai_research_type', [
  'STOCK_RESEARCH_BASIC',
  'STOCK_RESEARCH_DETAILED',
  'MARKET_SUMMARY',
  'MARKET_TRENDS',
  'NEWS_DIGEST',
  'RISK_EXPLANATION',
  'PORTFOLIO_EXPLANATION',
]);
export const aiUsageStatusEnum = pgEnum('ai_usage_status', [
  'SUCCESS',
  'CACHED',
  'UNCONFIGURED',
  'VALIDATION_FAILED',
  'TIMEOUT',
  'ERROR',
]);
export const aiMarketSummaryTypeEnum = pgEnum('ai_market_summary_type', [
  'DAILY_MARKET_SUMMARY',
  'MARKET_TREND_ANALYSIS',
]);
export const riskReportTypeEnum = pgEnum('risk_report_type', [
  'STOCK_RISK',
  'PORTFOLIO_RISK',
  'CORRELATION_ANALYSIS',
  'SCENARIO_STRESS',
]);
export const portfolioTransactionTypeEnum = pgEnum('portfolio_transaction_type', [
  'MANUAL_BUY_RECORD',
  'MANUAL_SELL_RECORD',
  'DIVIDEND_RECORD',
  'BONUS_RECORD',
  'SPLIT_ADJUSTMENT',
  'OTHER_ADJUSTMENT',
]);
export const portfolioAlertTypeEnum = pgEnum('portfolio_alert_type', [
  'HOLDING_PCT_MOVE',
  'HOLDING_PRICE_ABOVE',
  'HOLDING_PRICE_BELOW',
  'PORTFOLIO_VALUE_CHANGE_PCT',
  'CONCENTRATION_THRESHOLD',
  'DATA_STALE_OR_UNAVAILABLE',
]);

// Phase 11 Enums
export const marketReportTypeEnum = pgEnum('market_report_type', [
  'PRE_MARKET',
  'POST_MARKET',
  'WEEKLY_SUMMARY',
]);
export const marketReportStatusEnum = pgEnum('market_report_status', [
  'AVAILABLE',
  'UNAVAILABLE',
  'STALE',
]);
export const reportGenerationModeEnum = pgEnum('report_generation_mode', [
  'AI_ENHANCED',
  'DETERMINISTIC_FALLBACK',
  'UNAVAILABLE',
]);
export const scheduledJobStatusEnum = pgEnum('scheduled_job_status', [
  'PENDING',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'SKIPPED_HOLIDAY',
  'DEAD_LETTER',
]);
export const notificationChannelEnum = pgEnum('notification_channel', ['IN_APP', 'WHATSAPP']);
export const notificationCategoryEnum = pgEnum('notification_category', [
  'DAILY_MARKET_REPORT',
  'WATCHLIST_ALERT',
  'PORTFOLIO_ALERT',
  'RISK_NOTIFICATION',
  'SYSTEM_NOTIFICATION',
]);
export const deliveryStatusEnum = pgEnum('delivery_status', [
  'PENDING',
  'QUEUED',
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'DEAD_LETTER',
  'CANCELLED',
]);
export const consentStatusEnum = pgEnum('whatsapp_consent_status', [
  'PENDING_VERIFICATION',
  'OPTED_IN',
  'OPTED_OUT',
  'REVOKED',
]);
export const templateApprovalStatusEnum = pgEnum('whatsapp_template_approval_status', [
  'CONFIGURED',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'DISABLED',
]);

// Phase 12 Enums: Subscription Payments, Invoices, Refunds, Webhooks & DPDP Privacy Consents
export const paymentStatusEnum = pgEnum('payment_status', [
  'PENDING',
  'AUTHORIZED',
  'CAPTURED',
  'SUCCEEDED',
  'FAILED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
]);
export const refundStatusEnum = pgEnum('refund_status', ['PENDING', 'PROCESSED', 'FAILED']);
export const invoiceStatusEnum = pgEnum('invoice_status', ['ISSUED', 'VOID', 'REFUNDED']);
export const paymentWebhookStatusEnum = pgEnum('payment_webhook_status', [
  'PROCESSED',
  'DUPLICATE_IGNORED',
  'FAILED',
  'REJECTED',
]);
export const privacyConsentTypeEnum = pgEnum('privacy_consent_type', [
  'TERMS_OF_SERVICE',
  'PRIVACY_POLICY',
  'SUBSCRIPTION_BILLING_TERMS',
  'MARKET_INTELLIGENCE_DISCLAIMER',
  'WHATSAPP_ALERTS',
]);

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fullName: varchar('full_name', { length: 120 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    role: userRoleEnum('role').notNull().default('USER'),
    accountStatus: accountStatusEnum('account_status').notNull().default('ACTIVE'),
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }).notNull(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('users_email_unique_idx').on(table.email),
    index('users_role_idx').on(table.role),
  ],
);

export const refreshSessions = pgTable(
  'refresh_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedBySessionId: uuid('replaced_by_session_id'),
    deviceLabel: varchar('device_label', { length: 160 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('refresh_sessions_token_hash_idx').on(table.tokenHash),
    index('refresh_sessions_user_id_idx').on(table.userId),
    index('refresh_sessions_family_id_idx').on(table.familyId),
  ],
);

export const authActionTokens = pgTable(
  'auth_action_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: actionTokenPurposeEnum('purpose').notNull(),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('auth_action_tokens_hash_idx').on(table.tokenHash),
    index('auth_action_tokens_user_idx').on(table.userId, table.purpose),
  ],
);

export const userWatchlists = pgTable(
  'user_watchlists',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('user_watchlists_user_id_idx').on(table.userId)],
);

export const watchlistItems = pgTable(
  'watchlist_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    watchlistId: uuid('watchlist_id')
      .notNull()
      .references(() => userWatchlists.id, { onDelete: 'cascade' }),
    symbol: varchar('symbol', { length: 24 }).notNull(),
    exchange: exchangeEnum('exchange').notNull(),
    notes: varchar('notes', { length: 500 }).notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('watchlist_items_unique_symbol_idx').on(table.watchlistId, table.symbol, table.exchange),
    index('watchlist_items_watchlist_id_idx').on(table.watchlistId),
  ],
);

export const savedScreeners = pgTable(
  'saved_screeners',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    description: varchar('description', { length: 300 }).notNull().default(''),
    exchangeScope: screenerExchangeScopeEnum('exchange_scope').notNull().default('ALL'),
    logic: screenerLogicEnum('logic').notNull().default('AND'),
    filters: jsonb('filters')
      .$type<Array<{ field: string; operator: string; value?: number | string | boolean; valueTo?: number }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('saved_screeners_user_id_idx').on(table.userId),
    index('saved_screeners_updated_at_idx').on(table.updatedAt),
  ],
);

export const portfolioTrackers = pgTable(
  'portfolio_trackers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    description: varchar('description', { length: 400 }).notNull().default(''),
    baseCurrency: varchar('base_currency', { length: 8 }).notNull().default('INR'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('portfolio_trackers_user_id_idx').on(table.userId)],
);

export const trackedHoldings = pgTable(
  'tracked_holdings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    portfolioId: uuid('portfolio_id')
      .notNull()
      .references(() => portfolioTrackers.id, { onDelete: 'cascade' }),
    symbol: varchar('symbol', { length: 24 }).notNull(),
    exchange: exchangeEnum('exchange').notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    averagePurchasePriceInr: numeric('average_purchase_price_inr', { precision: 18, scale: 2 }).notNull(),
    purchaseDate: date('purchase_date', { mode: 'string' }).notNull(),
    sector: varchar('sector', { length: 80 }).notNull().default('Unclassified'),
    notes: varchar('notes', { length: 500 }).notNull().default(''),
    tags: jsonb('tags').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('tracked_holdings_portfolio_id_idx').on(table.portfolioId),
    check('tracked_holdings_qty_positive', sql`${table.quantity} > 0`),
    check('tracked_holdings_avg_price_positive', sql`${table.averagePurchasePriceInr} > 0`),
  ],
);

export const userSubscriptions = pgTable(
  'user_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    planCode: varchar('plan_code', { length: 64 }).notNull().default('tradesmart-free'),
    tier: subscriptionTierEnum('tier').notNull().default('FREE'),
    subscriptionStatus: subscriptionStatusEnum('subscription_status').notNull().default('ACTIVE'),
    billingInterval: billingIntervalEnum('billing_interval').notNull().default('NONE'),
    autoRenew: boolean('auto_renew').notNull().default(false),
    gatewayProvider: varchar('gateway_provider', { length: 64 }).notNull().default('unconfigured'),
    gatewaySubscriptionRef: varchar('gateway_subscription_ref', { length: 128 }),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('user_subscriptions_user_unique_idx').on(table.userId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 80 }).notNull(),
    resourceType: varchar('resource_type', { length: 64 }).notNull(),
    resourceId: varchar('resource_id', { length: 128 }),
    ipAddress: varchar('ip_address', { length: 64 }).notNull().default('unknown'),
    outcome: varchar('outcome', { length: 16 }).notNull().default('SUCCESS'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_actor_idx').on(table.actorUserId),
    index('audit_logs_created_at_idx').on(table.createdAt),
  ],
);

export const aiResearchHistory = pgTable(
  'ai_research_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    instrumentId: varchar('instrument_id', { length: 48 }).notNull(),
    exchange: exchangeEnum('exchange').notNull(),
    symbol: varchar('symbol', { length: 24 }).notNull(),
    researchType: aiResearchTypeEnum('research_type').notNull(),
    structuredResult: jsonb('structured_result').$type<Record<string, unknown>>().notNull(),
    providerId: varchar('provider_id', { length: 64 }).notNull(),
    modelId: varchar('model_id', { length: 96 }).notNull(),
    evidenceMetadata: jsonb('evidence_metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('ai_research_history_user_created_idx').on(table.userId, table.createdAt),
    index('ai_research_history_instrument_idx').on(table.exchange, table.symbol),
  ],
);

export const aiUsageLogs = pgTable(
  'ai_usage_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    subscriptionTier: subscriptionTierEnum('subscription_tier').notNull().default('FREE'),
    requestType: aiResearchTypeEnum('request_type').notNull(),
    providerId: varchar('provider_id', { length: 64 }).notNull(),
    modelId: varchar('model_id', { length: 96 }).notNull(),
    promptTokens: integer('prompt_tokens').notNull().default(0),
    completionTokens: integer('completion_tokens').notNull().default(0),
    totalTokens: integer('total_tokens').notNull().default(0),
    executionTimeMs: integer('execution_time_ms').notNull().default(0),
    status: aiUsageStatusEnum('status').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('ai_usage_logs_user_created_idx').on(table.userId, table.createdAt),
    index('ai_usage_logs_status_idx').on(table.status),
    check('ai_usage_logs_tokens_non_negative', sql`${table.totalTokens} >= 0`),
    check('ai_usage_logs_exec_time_non_negative', sql`${table.executionTimeMs} >= 0`),
  ],
);

export const aiMarketSummaries = pgTable(
  'ai_market_summaries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    cacheKey: varchar('cache_key', { length: 160 }).notNull(),
    summaryType: aiMarketSummaryTypeEnum('summary_type').notNull(),
    exchangeScope: screenerExchangeScopeEnum('exchange_scope').notNull().default('ALL'),
    dataFingerprint: varchar('data_fingerprint', { length: 128 }).notNull(),
    structuredResult: jsonb('structured_result').$type<Record<string, unknown>>().notNull(),
    evidenceMetadata: jsonb('evidence_metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    providerId: varchar('provider_id', { length: 64 }).notNull(),
    modelId: varchar('model_id', { length: 96 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('ai_market_summaries_cache_key_idx').on(table.cacheKey),
    index('ai_market_summaries_expires_idx').on(table.expiresAt),
  ],
);

export const riskReportHistory = pgTable(
  'risk_report_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reportType: riskReportTypeEnum('report_type').notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    subjectKey: varchar('subject_key', { length: 160 }).notNull(),
    portfolioId: uuid('portfolio_id').references(() => portfolioTrackers.id, { onDelete: 'set null' }),
    summaryMetrics: jsonb('summary_metrics')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    fullReport: jsonb('full_report').$type<Record<string, unknown>>().notNull(),
    calculationMetadata: jsonb('calculation_metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('risk_report_history_user_created_idx').on(table.userId, table.createdAt),
    index('risk_report_history_type_idx').on(table.reportType),
  ],
);

export const portfolioTransactions = pgTable(
  'portfolio_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    portfolioId: uuid('portfolio_id')
      .notNull()
      .references(() => portfolioTrackers.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    entryType: portfolioTransactionTypeEnum('entry_type').notNull(),
    entryDate: date('entry_date', { mode: 'string' }).notNull(),
    exchange: exchangeEnum('exchange').notNull(),
    symbol: varchar('symbol', { length: 24 }).notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull().default('0'),
    recordedPriceInr: numeric('recorded_price_inr', { precision: 18, scale: 2 }).notNull().default('0'),
    chargesInr: numeric('charges_inr', { precision: 18, scale: 2 }).notNull().default('0'),
    cashAmountInr: numeric('cash_amount_inr', { precision: 18, scale: 2 }),
    splitRatio: numeric('split_ratio', { precision: 12, scale: 4 }),
    notes: varchar('notes', { length: 500 }).notNull().default(''),
    referenceKey: varchar('reference_key', { length: 120 }),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('portfolio_transactions_portfolio_date_idx').on(table.portfolioId, table.entryDate),
    index('portfolio_transactions_instrument_idx').on(table.portfolioId, table.exchange, table.symbol),
    index('portfolio_transactions_user_created_idx').on(table.userId, table.createdAt),
    check('portfolio_transactions_quantity_non_neg', sql`${table.quantity} >= 0`),
    check('portfolio_transactions_price_non_neg', sql`${table.recordedPriceInr} >= 0`),
    check('portfolio_transactions_charges_non_neg', sql`${table.chargesInr} >= 0`),
  ],
);

export const portfolioAlertRules = pgTable(
  'portfolio_alert_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    portfolioId: uuid('portfolio_id')
      .notNull()
      .references(() => portfolioTrackers.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    alertType: portfolioAlertTypeEnum('alert_type').notNull(),
    exchange: exchangeEnum('exchange'),
    symbol: varchar('symbol', { length: 24 }),
    thresholdValue: numeric('threshold_value', { precision: 18, scale: 4 }).notNull(),
    cooldownMinutes: integer('cooldown_minutes').notNull().default(60),
    isActive: boolean('is_active').notNull().default(true),
    notes: varchar('notes', { length: 300 }).notNull().default(''),
    lastTriggeredAt: timestamp('last_triggered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('portfolio_alert_rules_portfolio_idx').on(table.portfolioId),
    index('portfolio_alert_rules_user_idx').on(table.userId),
    check('portfolio_alert_rules_cooldown_pos', sql`${table.cooldownMinutes} >= 1`),
  ],
);

export const portfolioAlertEvents = pgTable(
  'portfolio_alert_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ruleId: uuid('rule_id')
      .notNull()
      .references(() => portfolioAlertRules.id, { onDelete: 'cascade' }),
    portfolioId: uuid('portfolio_id')
      .notNull()
      .references(() => portfolioTrackers.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    alertType: portfolioAlertTypeEnum('alert_type').notNull(),
    dedupeKey: varchar('dedupe_key', { length: 180 }).notNull(),
    severity: varchar('severity', { length: 16 }).notNull().default('INFO'),
    title: varchar('title', { length: 160 }).notNull(),
    message: varchar('message', { length: 500 }).notNull(),
    observedValue: numeric('observed_value', { precision: 18, scale: 4 }),
    thresholdValue: numeric('threshold_value', { precision: 18, scale: 4 }).notNull(),
    dataFreshness: varchar('data_freshness', { length: 24 }).notNull().default('FRESH'),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    triggeredAt: timestamp('triggered_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('portfolio_alert_events_rule_dedupe_idx').on(table.ruleId, table.dedupeKey),
    index('portfolio_alert_events_portfolio_time_idx').on(table.portfolioId, table.triggeredAt),
  ],
);

export const portfolioPerformanceSnapshots = pgTable(
  'portfolio_performance_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    portfolioId: uuid('portfolio_id')
      .notNull()
      .references(() => portfolioTrackers.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    snapshotDate: date('snapshot_date', { mode: 'string' }).notNull(),
    investedCapitalInr: numeric('invested_capital_inr', { precision: 18, scale: 2 }).notNull(),
    estimatedMarketValueInr: numeric('estimated_market_value_inr', { precision: 18, scale: 2 }),
    unrealizedPnlInr: numeric('unrealized_pnl_inr', { precision: 18, scale: 2 }),
    realizedPnlInr: numeric('realized_pnl_inr', { precision: 18, scale: 2 }).notNull().default('0'),
    dividendIncomeInr: numeric('dividend_income_inr', { precision: 18, scale: 2 }).notNull().default('0'),
    valuationComplete: boolean('valuation_complete').notNull().default(false),
    dataFreshness: varchar('data_freshness', { length: 24 }).notNull().default('UNAVAILABLE'),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('portfolio_perf_snapshots_portfolio_date_idx').on(
      table.portfolioId,
      table.snapshotDate,
    ),
    index('portfolio_perf_snapshots_user_idx').on(table.userId, table.snapshotDate),
  ],
);

// Phase 11: Daily Market Reports, Scheduling, Notifications & WhatsApp Consent
export const marketReports = pgTable(
  'market_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportType: marketReportTypeEnum('report_type').notNull(),
    reportDateIst: varchar('report_date_ist', { length: 10 }).notNull(),
    scheduleKey: varchar('schedule_key', { length: 100 }).notNull(),
    status: marketReportStatusEnum('status').notNull(),
    generationMode: reportGenerationModeEnum('generation_mode').notNull(),
    sessionStatus: varchar('session_status', { length: 32 }).notNull(),
    dataFreshness: varchar('data_freshness', { length: 24 }).notNull(),
    providerId: varchar('provider_id', { length: 64 }).notNull(),
    feedMode: varchar('feed_mode', { length: 24 }).notNull(),
    dataTimestamp: timestamp('data_timestamp', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    summaryHeadline: varchar('summary_headline', { length: 240 }).notNull(),
    reportPayload: jsonb('report_payload').$type<Record<string, unknown>>().notNull(),
    aiMetadata: jsonb('ai_metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('market_reports_schedule_key_idx').on(table.scheduleKey),
    index('market_reports_type_date_idx').on(table.reportType, table.reportDateIst),
    index('market_reports_created_at_idx').on(table.createdAt),
  ],
);

export const scheduledReportJobs = pgTable(
  'scheduled_report_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    jobKey: varchar('job_key', { length: 100 }).notNull(),
    reportType: marketReportTypeEnum('report_type').notNull(),
    scheduledForIst: varchar('scheduled_for_ist', { length: 32 }).notNull(),
    istDate: varchar('ist_date', { length: 10 }).notNull(),
    status: scheduledJobStatusEnum('status').notNull().default('PENDING'),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    reportId: uuid('report_id').references(() => marketReports.id, { onDelete: 'set null' }),
    lastErrorCode: varchar('last_error_code', { length: 64 }),
    lastErrorMessage: varchar('last_error_message', { length: 500 }),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('scheduled_report_jobs_key_idx').on(table.jobKey),
    index('scheduled_report_jobs_status_retry_idx').on(table.status, table.nextRetryAt),
    index('scheduled_report_jobs_ist_date_idx').on(table.istDate, table.reportType),
    check('scheduled_report_jobs_attempts_non_neg', sql`${table.attemptCount} >= 0`),
    check('scheduled_report_jobs_max_attempts_pos', sql`${table.maxAttempts} >= 1`),
  ],
);

export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    inAppEnabled: boolean('in_app_enabled').notNull().default(true),
    whatsappEnabled: boolean('whatsapp_enabled').notNull().default(false),
    dailyMarketReports: boolean('daily_market_reports').notNull().default(true),
    preMarketReports: boolean('pre_market_reports').notNull().default(false),
    postMarketReports: boolean('post_market_reports').notNull().default(true),
    weeklyReports: boolean('weekly_reports').notNull().default(true),
    watchlistAlerts: boolean('watchlist_alerts').notNull().default(true),
    portfolioAlerts: boolean('portfolio_alerts').notNull().default(true),
    riskNotifications: boolean('risk_notifications').notNull().default(true),
    systemNotifications: boolean('system_notifications').notNull().default(true),
    quietHoursIst: varchar('quiet_hours_ist', { length: 32 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('notification_preferences_user_unique_idx').on(table.userId)],
);

export const whatsappConsents = pgTable(
  'whatsapp_consents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    phoneHash: varchar('phone_hash', { length: 128 }).notNull(),
    phoneEncrypted: text('phone_encrypted').notNull(),
    phoneMasked: varchar('phone_masked', { length: 32 }).notNull(),
    phoneVerified: boolean('phone_verified').notNull().default(false),
    verificationCodeHash: varchar('verification_code_hash', { length: 128 }),
    verificationExpiresAt: timestamp('verification_expires_at', { withTimezone: true }),
    verificationAttempts: integer('verification_attempts').notNull().default(0),
    phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
    consentStatus: consentStatusEnum('consent_status').notNull().default('PENDING_VERIFICATION'),
    consentGiven: boolean('consent_given').notNull().default(false),
    consentTimestamp: timestamp('consent_timestamp', { withTimezone: true }),
    consentSource: varchar('consent_source', { length: 80 }),
    consentVersion: varchar('consent_version', { length: 32 }).notNull().default('2026-11-v1'),
    selectedCategories: jsonb('selected_categories')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    optOutStatus: boolean('opt_out_status').notNull().default(false),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    auditHistory: jsonb('audit_history')
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('whatsapp_consents_user_unique_idx').on(table.userId),
    index('whatsapp_consents_phone_hash_idx').on(table.phoneHash),
    index('whatsapp_consents_status_idx').on(table.consentStatus),
    check('whatsapp_consents_attempts_non_neg', sql`${table.verificationAttempts} >= 0`),
  ],
);

export const whatsappTemplateRegistry = pgTable(
  'whatsapp_template_registry',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    templateId: varchar('template_id', { length: 100 }).notNull(),
    templateName: varchar('template_name', { length: 120 }).notNull(),
    language: varchar('language', { length: 16 }).notNull().default('en'),
    category: varchar('category', { length: 32 }).notNull().default('UTILITY'),
    approvalStatus: templateApprovalStatusEnum('approval_status').notNull().default('CONFIGURED'),
    templateVersion: varchar('template_version', { length: 32 }).notNull().default('1.0'),
    variableSchema: jsonb('variable_schema')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    bodyPreview: text('body_preview').notNull().default(''),
    providerTemplateRef: varchar('provider_template_ref', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('whatsapp_templates_unique_idx').on(
      table.templateId,
      table.language,
      table.templateVersion,
    ),
    index('whatsapp_templates_status_idx').on(table.approvalStatus),
  ],
);

export const notificationDeliveries = pgTable(
  'notification_deliveries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: notificationChannelEnum('channel').notNull(),
    category: notificationCategoryEnum('category').notNull(),
    title: varchar('title', { length: 180 }).notNull(),
    message: varchar('message', { length: 1200 }).notNull(),
    templateId: varchar('template_id', { length: 100 }),
    destinationRef: varchar('destination_ref', { length: 64 }),
    idempotencyKey: varchar('idempotency_key', { length: 180 }).notNull(),
    payloadMetadata: jsonb('payload_metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    deliveryStatus: deliveryStatusEnum('delivery_status').notNull().default('PENDING'),
    providerMessageId: varchar('provider_message_id', { length: 160 }),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    readAt: timestamp('read_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    failedAt: timestamp('failed_at', { withTimezone: true }),
    lastErrorCategory: varchar('last_error_category', { length: 64 }),
    lastErrorMessage: varchar('last_error_message', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('notification_deliveries_idempotency_idx').on(
      table.userId,
      table.channel,
      table.idempotencyKey,
    ),
    index('notification_deliveries_user_created_idx').on(table.userId, table.createdAt),
    index('notification_deliveries_provider_msg_idx').on(table.providerMessageId),
    index('notification_deliveries_status_idx').on(table.deliveryStatus),
    check('notification_deliveries_attempts_non_neg', sql`${table.attemptCount} >= 0`),
    check('notification_deliveries_max_attempts_pos', sql`${table.maxAttempts} >= 1`),
  ],
);

export const notificationWebhookEvents = pgTable(
  'notification_webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    providerId: varchar('provider_id', { length: 64 }).notNull(),
    eventId: varchar('event_id', { length: 180 }).notNull(),
    providerMessageId: varchar('provider_message_id', { length: 160 }),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    signatureValid: boolean('signature_valid').notNull(),
    eventTimestamp: timestamp('event_timestamp', { withTimezone: true }).notNull(),
    processingStatus: varchar('processing_status', { length: 32 }).notNull(),
    payloadSanitized: jsonb('payload_sanitized')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('notification_webhook_events_provider_event_idx').on(
      table.providerId,
      table.eventId,
    ),
    index('notification_webhook_events_msg_idx').on(table.providerMessageId),
  ],
);

// Phase 12: Subscription Payments, Invoices, Webhook Events, Refunds & Privacy Consents
export const subscriptionPayments = pgTable(
  'subscription_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subscriptionId: uuid('subscription_id').references(() => userSubscriptions.id, { onDelete: 'set null' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: varchar('purpose', { length: 48 }).notNull().default('PLATFORM_SUBSCRIPTION_FEE'),
    planCode: varchar('plan_code', { length: 64 }).notNull(),
    billingInterval: billingIntervalEnum('billing_interval').notNull(),
    amountInr: numeric('amount_inr', { precision: 18, scale: 2 }).notNull(),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    status: paymentStatusEnum('status').notNull().default('PENDING'),
    gatewayProvider: varchar('gateway_provider', { length: 64 }).notNull(),
    gatewayOrderId: varchar('gateway_order_id', { length: 128 }),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 128 }),
    gatewaySubscriptionRef: varchar('gateway_subscription_ref', { length: 128 }),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    failureReason: varchar('failure_reason', { length: 400 }),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('subscription_payments_user_created_idx').on(table.userId, table.createdAt),
    index('subscription_payments_status_idx').on(table.status),
    uniqueIndex('subscription_payments_gateway_order_idx').on(table.gatewayProvider, table.gatewayOrderId),
    uniqueIndex('subscription_payments_gateway_payment_idx').on(table.gatewayProvider, table.gatewayPaymentId),
    uniqueIndex('subscription_payments_user_idempotency_idx').on(table.userId, table.idempotencyKey),
    check('subscription_payments_amount_positive', sql`${table.amountPaise} > 0`),
    check('subscription_payments_purpose_sub_only', sql`${table.purpose} = 'PLATFORM_SUBSCRIPTION_FEE'`),
    check('subscription_payments_currency_inr', sql`${table.currency} = 'INR'`),
  ],
);

export const subscriptionInvoices = pgTable(
  'subscription_invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceNumber: varchar('invoice_number', { length: 64 }).notNull(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => subscriptionPayments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    planCode: varchar('plan_code', { length: 64 }).notNull(),
    billingInterval: billingIntervalEnum('billing_interval').notNull(),
    subtotalInr: numeric('subtotal_inr', { precision: 18, scale: 2 }).notNull(),
    taxInr: numeric('tax_inr', { precision: 18, scale: 2 }).notNull().default('0.00'),
    totalInr: numeric('total_inr', { precision: 18, scale: 2 }).notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    status: invoiceStatusEnum('status').notNull().default('ISSUED'),
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('subscription_invoices_number_idx').on(table.invoiceNumber),
    uniqueIndex('subscription_invoices_payment_unique_idx').on(table.paymentId),
    index('subscription_invoices_user_issued_idx').on(table.userId, table.issuedAt),
  ],
);

export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    providerId: varchar('provider_id', { length: 64 }).notNull(),
    eventId: varchar('event_id', { length: 180 }).notNull(),
    eventType: varchar('event_type', { length: 80 }).notNull(),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 128 }),
    gatewayOrderId: varchar('gateway_order_id', { length: 128 }),
    signatureValid: boolean('signature_valid').notNull(),
    processingStatus: paymentWebhookStatusEnum('processing_status').notNull(),
    errorMessage: varchar('error_message', { length: 500 }),
    payloadSanitized: jsonb('payload_sanitized')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('payment_webhook_events_provider_event_idx').on(table.providerId, table.eventId),
    index('payment_webhook_events_status_idx').on(table.processingStatus, table.receivedAt),
    index('payment_webhook_events_payment_idx').on(table.gatewayPaymentId),
  ],
);

export const paymentRefunds = pgTable(
  'payment_refunds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => subscriptionPayments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    gatewayProvider: varchar('gateway_provider', { length: 64 }).notNull(),
    gatewayRefundId: varchar('gateway_refund_id', { length: 128 }),
    amountInr: numeric('amount_inr', { precision: 18, scale: 2 }).notNull(),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    reason: varchar('reason', { length: 300 }).notNull(),
    status: refundStatusEnum('status').notNull().default('PENDING'),
    initiatedByUserId: uuid('initiated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (table) => [
    index('payment_refunds_payment_idx').on(table.paymentId),
    index('payment_refunds_user_idx').on(table.userId),
    uniqueIndex('payment_refunds_gateway_id_idx').on(table.gatewayProvider, table.gatewayRefundId),
    check('payment_refunds_amount_positive', sql`${table.amountPaise} > 0`),
  ],
);

export const privacyConsents = pgTable(
  'privacy_consents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    consentType: privacyConsentTypeEnum('consent_type').notNull(),
    consentVersion: varchar('consent_version', { length: 32 }).notNull(),
    granted: boolean('granted').notNull(),
    source: varchar('source', { length: 80 }).notNull(),
    ipAddress: varchar('ip_address', { length: 64 }).notNull().default('unknown'),
    grantedAt: timestamp('granted_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('privacy_consents_user_type_idx').on(table.userId, table.consentType),
    index('privacy_consents_user_idx').on(table.userId),
  ],
);



// Phase 14: Private per-user Angel One SmartAPI credentials.
// Only encrypted API key and client code are stored.
// PIN, TOTP, JWT, refresh token and feed token are never persisted.

export const angelOneConnections = pgTable(
  'angel_one_connections',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    apiKeyCiphertext: text('api_key_ciphertext').notNull(),
    clientCodeCiphertext: text('client_code_ciphertext').notNull(),

    encryptionVersion: varchar('encryption_version', {
      length: 32,
    })
      .notNull()
      .default('v1'),

    connectionStatus: varchar('connection_status', {
      length: 32,
    }).notNull(),

    consentVersion: varchar('consent_version', {
      length: 32,
    }).notNull(),

    consentGrantedAt: timestamp('consent_granted_at', {
      withTimezone: true,
    }).notNull(),

    consentRevokedAt: timestamp('consent_revoked_at', {
      withTimezone: true,
    }),

    connectedAt: timestamp('connected_at', {
      withTimezone: true,
    }),

    lastConnectedAt: timestamp('last_connected_at', {
      withTimezone: true,
    }),

    lastErrorCode: varchar('last_error_code', {
      length: 80,
    }),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp('updated_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('angel_one_connections_user_unique_idx').on(
      table.userId,
    ),

    index('angel_one_connections_status_idx').on(
      table.connectionStatus,
    ),

    index('angel_one_connections_user_idx').on(
      table.userId,
    ),

    check(
      'angel_one_connections_status_check',
      sql`${table.connectionStatus} IN ('DISCONNECTED', 'PENDING', 'CONNECTED', 'REAUTH_REQUIRED', 'ERROR')`,
    ),
  ],
);