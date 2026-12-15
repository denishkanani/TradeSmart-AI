-- Phase 9: Advanced Risk Analysis & Investment Intelligence Engine
-- Non-custodial risk report persistence and AI risk explanation enum extension.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'ai_research_type' AND e.enumlabel = 'RISK_EXPLANATION'
  ) THEN
    ALTER TYPE ai_research_type ADD VALUE 'RISK_EXPLANATION';
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'risk_report_type') THEN
    CREATE TYPE risk_report_type AS ENUM (
      'STOCK_RISK',
      'PORTFOLIO_RISK',
      'CORRELATION_ANALYSIS',
      'SCENARIO_STRESS'
    );
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS risk_report_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  report_type risk_report_type NOT NULL,
  title VARCHAR(160) NOT NULL,
  subject_key VARCHAR(160) NOT NULL,
  portfolio_id UUID REFERENCES portfolio_trackers(id) ON DELETE SET NULL,
  summary_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  full_report JSONB NOT NULL,
  calculation_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS risk_report_history_user_created_idx
  ON risk_report_history (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS risk_report_history_type_idx
  ON risk_report_history (report_type);
