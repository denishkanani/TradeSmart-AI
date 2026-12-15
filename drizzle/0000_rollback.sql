-- TradeSmart AI — Phase 4 Rollback Migration
-- Drops Phase 4 tables and custom PostgreSQL enum types in reverse dependency order.

DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS user_subscriptions;
DROP TABLE IF EXISTS tracked_holdings;
DROP TABLE IF EXISTS portfolio_trackers;
DROP TABLE IF EXISTS watchlist_items;
DROP TABLE IF EXISTS user_watchlists;
DROP TABLE IF EXISTS auth_action_tokens;
DROP TABLE IF EXISTS refresh_sessions;
DROP TABLE IF EXISTS users;

DROP TYPE IF EXISTS auth_action_purpose;
DROP TYPE IF EXISTS billing_interval;
DROP TYPE IF EXISTS subscription_status;
DROP TYPE IF EXISTS subscription_tier;
DROP TYPE IF EXISTS exchange_code;
DROP TYPE IF EXISTS account_status;
DROP TYPE IF EXISTS user_role;
