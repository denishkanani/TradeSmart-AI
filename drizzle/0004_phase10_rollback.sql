-- TradeSmart AI — Phase 10 Rollback Script
-- Safely drops Phase 10 tables and added columns while preserving Phases 4–9 data.

DROP TABLE IF EXISTS portfolio_performance_snapshots;
DROP TABLE IF EXISTS portfolio_alert_events;
DROP TABLE IF EXISTS portfolio_alert_rules;
DROP TABLE IF EXISTS portfolio_transactions;

ALTER TABLE tracked_holdings
  DROP COLUMN IF EXISTS tags;

ALTER TABLE portfolio_trackers
  DROP COLUMN IF EXISTS base_currency,
  DROP COLUMN IF EXISTS description;

DROP TYPE IF EXISTS portfolio_alert_type;
DROP TYPE IF EXISTS portfolio_transaction_type;
-- Note: PostgreSQL does not support removing individual enum values from ai_research_type in-place.
