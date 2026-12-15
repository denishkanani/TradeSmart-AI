-- TradeSmart AI — Phase 10: Advanced Portfolio Intelligence & Performance Tracking
-- Non-custodial historical recordkeeping schema (zero wallets, zero deposits, zero brokerage execution).

ALTER TYPE ai_research_type ADD VALUE IF NOT EXISTS 'PORTFOLIO_EXPLANATION';

DO $$ BEGIN
  CREATE TYPE portfolio_transaction_type AS ENUM (
    'MANUAL_BUY_RECORD',
    'MANUAL_SELL_RECORD',
    'DIVIDEND_RECORD',
    'BONUS_RECORD',
    'SPLIT_ADJUSTMENT',
    'OTHER_ADJUSTMENT'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE portfolio_alert_type AS ENUM (
    'HOLDING_PCT_MOVE',
    'HOLDING_PRICE_ABOVE',
    'HOLDING_PRICE_BELOW',
    'PORTFOLIO_VALUE_CHANGE_PCT',
    'CONCENTRATION_THRESHOLD',
    'DATA_STALE_OR_UNAVAILABLE'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE portfolio_trackers
  ADD COLUMN IF NOT EXISTS description varchar(400) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS base_currency varchar(8) NOT NULL DEFAULT 'INR';

ALTER TABLE tracked_holdings
  ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS portfolio_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_id uuid NOT NULL REFERENCES portfolio_trackers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_type portfolio_transaction_type NOT NULL,
  entry_date date NOT NULL,
  exchange exchange_code NOT NULL,
  symbol varchar(24) NOT NULL,
  quantity numeric(18, 4) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  recorded_price_inr numeric(18, 2) NOT NULL DEFAULT 0 CHECK (recorded_price_inr >= 0),
  charges_inr numeric(18, 2) NOT NULL DEFAULT 0 CHECK (charges_inr >= 0),
  cash_amount_inr numeric(18, 2) CHECK (cash_amount_inr IS NULL OR cash_amount_inr >= 0),
  split_ratio numeric(12, 4) CHECK (split_ratio IS NULL OR split_ratio > 0),
  notes varchar(500) NOT NULL DEFAULT '',
  reference_key varchar(120),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS portfolio_transactions_portfolio_date_idx
  ON portfolio_transactions (portfolio_id, entry_date);
CREATE INDEX IF NOT EXISTS portfolio_transactions_instrument_idx
  ON portfolio_transactions (portfolio_id, exchange, symbol);
CREATE INDEX IF NOT EXISTS portfolio_transactions_user_created_idx
  ON portfolio_transactions (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS portfolio_transactions_unique_ref_idx
  ON portfolio_transactions (portfolio_id, reference_key)
  WHERE reference_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS portfolio_alert_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_id uuid NOT NULL REFERENCES portfolio_trackers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alert_type portfolio_alert_type NOT NULL,
  exchange exchange_code,
  symbol varchar(24),
  threshold_value numeric(18, 4) NOT NULL,
  cooldown_minutes integer NOT NULL DEFAULT 60 CHECK (cooldown_minutes >= 1),
  is_active boolean NOT NULL DEFAULT true,
  notes varchar(300) NOT NULL DEFAULT '',
  last_triggered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS portfolio_alert_rules_portfolio_idx
  ON portfolio_alert_rules (portfolio_id);
CREATE INDEX IF NOT EXISTS portfolio_alert_rules_user_idx
  ON portfolio_alert_rules (user_id);

CREATE TABLE IF NOT EXISTS portfolio_alert_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL REFERENCES portfolio_alert_rules(id) ON DELETE CASCADE,
  portfolio_id uuid NOT NULL REFERENCES portfolio_trackers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alert_type portfolio_alert_type NOT NULL,
  dedupe_key varchar(180) NOT NULL,
  severity varchar(16) NOT NULL DEFAULT 'INFO',
  title varchar(160) NOT NULL,
  message varchar(500) NOT NULL,
  observed_value numeric(18, 4),
  threshold_value numeric(18, 4) NOT NULL,
  data_freshness varchar(24) NOT NULL DEFAULT 'FRESH',
  acknowledged_at timestamptz,
  triggered_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS portfolio_alert_events_rule_dedupe_idx
  ON portfolio_alert_events (rule_id, dedupe_key);
CREATE INDEX IF NOT EXISTS portfolio_alert_events_portfolio_time_idx
  ON portfolio_alert_events (portfolio_id, triggered_at DESC);

CREATE TABLE IF NOT EXISTS portfolio_performance_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_id uuid NOT NULL REFERENCES portfolio_trackers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  snapshot_date date NOT NULL,
  invested_capital_inr numeric(18, 2) NOT NULL,
  estimated_market_value_inr numeric(18, 2),
  unrealized_pnl_inr numeric(18, 2),
  realized_pnl_inr numeric(18, 2) NOT NULL DEFAULT 0,
  dividend_income_inr numeric(18, 2) NOT NULL DEFAULT 0,
  valuation_complete boolean NOT NULL DEFAULT false,
  data_freshness varchar(24) NOT NULL DEFAULT 'UNAVAILABLE',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS portfolio_perf_snapshots_portfolio_date_idx
  ON portfolio_performance_snapshots (portfolio_id, snapshot_date);
CREATE INDEX IF NOT EXISTS portfolio_perf_snapshots_user_idx
  ON portfolio_performance_snapshots (user_id, snapshot_date DESC);
