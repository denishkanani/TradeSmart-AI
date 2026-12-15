-- Phase 8: AI Market Intelligence & Stock Research Engine Persistence
-- Deterministic forward migration (idempotent where supported).

DO $$ BEGIN
  CREATE TYPE ai_research_type AS ENUM (
    'STOCK_RESEARCH_BASIC',
    'STOCK_RESEARCH_DETAILED',
    'MARKET_SUMMARY',
    'MARKET_TRENDS',
    'NEWS_DIGEST'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE ai_usage_status AS ENUM (
    'SUCCESS',
    'CACHED',
    'UNCONFIGURED',
    'VALIDATION_FAILED',
    'TIMEOUT',
    'ERROR'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE ai_market_summary_type AS ENUM (
    'DAILY_MARKET_SUMMARY',
    'MARKET_TREND_ANALYSIS'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS ai_research_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  instrument_id VARCHAR(48) NOT NULL,
  exchange exchange_code NOT NULL,
  symbol VARCHAR(24) NOT NULL,
  research_type ai_research_type NOT NULL,
  structured_result JSONB NOT NULL,
  provider_id VARCHAR(64) NOT NULL,
  model_id VARCHAR(96) NOT NULL,
  evidence_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ai_research_history_user_created_idx
  ON ai_research_history (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ai_research_history_instrument_idx
  ON ai_research_history (exchange, symbol);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  subscription_tier subscription_tier NOT NULL DEFAULT 'FREE',
  request_type ai_research_type NOT NULL,
  provider_id VARCHAR(64) NOT NULL,
  model_id VARCHAR(96) NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  total_tokens INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  execution_time_ms INTEGER NOT NULL DEFAULT 0 CHECK (execution_time_ms >= 0),
  status ai_usage_status NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ai_usage_logs_user_created_idx
  ON ai_usage_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ai_usage_logs_status_idx
  ON ai_usage_logs (status);

CREATE TABLE IF NOT EXISTS ai_market_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cache_key VARCHAR(160) NOT NULL,
  summary_type ai_market_summary_type NOT NULL,
  exchange_scope screener_exchange_scope NOT NULL DEFAULT 'ALL',
  data_fingerprint VARCHAR(128) NOT NULL,
  structured_result JSONB NOT NULL,
  evidence_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  provider_id VARCHAR(64) NOT NULL,
  model_id VARCHAR(96) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_market_summaries_cache_key_idx
  ON ai_market_summaries (cache_key);

CREATE INDEX IF NOT EXISTS ai_market_summaries_expires_idx
  ON ai_market_summaries (expires_at);
