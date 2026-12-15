-- Phase 7 Migration: Saved Screeners & Watchlist Item Custom Notes
-- TradeSmart AI (Non-Custodial Indian Stock Market Intelligence Platform)

DO $$ BEGIN
  CREATE TYPE screener_exchange_scope AS ENUM ('ALL', 'NSE', 'BSE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE screener_logic_operator AS ENUM ('AND', 'OR');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE watchlist_items
  ADD COLUMN IF NOT EXISTS notes VARCHAR(500) NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS saved_screeners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(300) NOT NULL DEFAULT '',
  exchange_scope screener_exchange_scope NOT NULL DEFAULT 'ALL',
  logic screener_logic_operator NOT NULL DEFAULT 'AND',
  filters JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS saved_screeners_user_id_idx ON saved_screeners(user_id);
CREATE INDEX IF NOT EXISTS saved_screeners_updated_at_idx ON saved_screeners(updated_at);
