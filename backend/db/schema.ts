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
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('watchlist_items_unique_symbol_idx').on(table.watchlistId, table.symbol, table.exchange),
    index('watchlist_items_watchlist_id_idx').on(table.watchlistId),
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
