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
