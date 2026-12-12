-- TradeSmart AI — Phase 11: Daily Market Reports, Scheduling, Notifications & WhatsApp Consent
-- Preserves all Phase 1–10 tables and strictly enforces non-custodial informational boundaries.

DO $$ BEGIN
  CREATE TYPE market_report_type AS ENUM ('PRE_MARKET', 'POST_MARKET', 'WEEKLY_SUMMARY');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE market_report_status AS ENUM ('AVAILABLE', 'UNAVAILABLE', 'STALE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE report_generation_mode AS ENUM ('AI_ENHANCED', 'DETERMINISTIC_FALLBACK', 'UNAVAILABLE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE scheduled_job_status AS ENUM (
    'PENDING',
    'RUNNING',
    'COMPLETED',
    'FAILED',
    'SKIPPED_HOLIDAY',
    'DEAD_LETTER'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE notification_channel AS ENUM ('IN_APP', 'WHATSAPP');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE notification_category AS ENUM (
    'DAILY_MARKET_REPORT',
    'WATCHLIST_ALERT',
    'PORTFOLIO_ALERT',
    'RISK_NOTIFICATION',
    'SYSTEM_NOTIFICATION'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE delivery_status AS ENUM (
    'PENDING',
    'QUEUED',
    'SENT',
    'DELIVERED',
    'READ',
    'FAILED',
    'DEAD_LETTER',
    'CANCELLED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE whatsapp_consent_status AS ENUM (
    'PENDING_VERIFICATION',
    'OPTED_IN',
    'OPTED_OUT',
    'REVOKED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE whatsapp_template_approval_status AS ENUM (
    'CONFIGURED',
    'SUBMITTED',
    'APPROVED',
    'REJECTED',
    'DISABLED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS market_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_type market_report_type NOT NULL,
  report_date_ist varchar(10) NOT NULL,
  schedule_key varchar(100) NOT NULL,
  status market_report_status NOT NULL,
  generation_mode report_generation_mode NOT NULL,
  session_status varchar(32) NOT NULL,
  data_freshness varchar(24) NOT NULL,
  provider_id varchar(64) NOT NULL,
  feed_mode varchar(24) NOT NULL,
  data_timestamp timestamptz,
  expires_at timestamptz NOT NULL,
  summary_headline varchar(240) NOT NULL,
  report_payload jsonb NOT NULL,
  ai_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS market_reports_schedule_key_idx ON market_reports (schedule_key);
CREATE INDEX IF NOT EXISTS market_reports_type_date_idx ON market_reports (report_type, report_date_ist DESC);
CREATE INDEX IF NOT EXISTS market_reports_created_at_idx ON market_reports (created_at DESC);

CREATE TABLE IF NOT EXISTS scheduled_report_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_key varchar(100) NOT NULL,
  report_type market_report_type NOT NULL,
  scheduled_for_ist varchar(32) NOT NULL,
  ist_date varchar(10) NOT NULL,
  status scheduled_job_status NOT NULL DEFAULT 'PENDING',
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  next_retry_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  report_id uuid REFERENCES market_reports(id) ON DELETE SET NULL,
  last_error_code varchar(64),
  last_error_message varchar(500),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS scheduled_report_jobs_key_idx ON scheduled_report_jobs (job_key);
CREATE INDEX IF NOT EXISTS scheduled_report_jobs_status_retry_idx ON scheduled_report_jobs (status, next_retry_at);
CREATE INDEX IF NOT EXISTS scheduled_report_jobs_ist_date_idx ON scheduled_report_jobs (ist_date, report_type);

CREATE TABLE IF NOT EXISTS notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  in_app_enabled boolean NOT NULL DEFAULT true,
  whatsapp_enabled boolean NOT NULL DEFAULT false,
  daily_market_reports boolean NOT NULL DEFAULT true,
  pre_market_reports boolean NOT NULL DEFAULT false,
  post_market_reports boolean NOT NULL DEFAULT true,
  weekly_reports boolean NOT NULL DEFAULT true,
  watchlist_alerts boolean NOT NULL DEFAULT true,
  portfolio_alerts boolean NOT NULL DEFAULT true,
  risk_notifications boolean NOT NULL DEFAULT true,
  system_notifications boolean NOT NULL DEFAULT true,
  quiet_hours_ist varchar(32),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_preferences_user_unique_idx ON notification_preferences (user_id);

CREATE TABLE IF NOT EXISTS whatsapp_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_hash varchar(128) NOT NULL,
  phone_encrypted text NOT NULL,
  phone_masked varchar(32) NOT NULL,
  phone_verified boolean NOT NULL DEFAULT false,
  verification_code_hash varchar(128),
  verification_expires_at timestamptz,
  verification_attempts integer NOT NULL DEFAULT 0 CHECK (verification_attempts >= 0),
  phone_verified_at timestamptz,
  consent_status whatsapp_consent_status NOT NULL DEFAULT 'PENDING_VERIFICATION',
  consent_given boolean NOT NULL DEFAULT false,
  consent_timestamp timestamptz,
  consent_source varchar(80),
  consent_version varchar(32) NOT NULL DEFAULT '2026-11-v1',
  selected_categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  opt_out_status boolean NOT NULL DEFAULT false,
  revoked_at timestamptz,
  audit_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_consents_user_unique_idx ON whatsapp_consents (user_id);
CREATE INDEX IF NOT EXISTS whatsapp_consents_phone_hash_idx ON whatsapp_consents (phone_hash);
CREATE INDEX IF NOT EXISTS whatsapp_consents_status_idx ON whatsapp_consents (consent_status);

CREATE TABLE IF NOT EXISTS whatsapp_template_registry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id varchar(100) NOT NULL,
  template_name varchar(120) NOT NULL,
  language varchar(16) NOT NULL DEFAULT 'en',
  category varchar(32) NOT NULL DEFAULT 'UTILITY',
  approval_status whatsapp_template_approval_status NOT NULL DEFAULT 'CONFIGURED',
  template_version varchar(32) NOT NULL DEFAULT '1.0',
  variable_schema jsonb NOT NULL DEFAULT '{}'::jsonb,
  body_preview text NOT NULL DEFAULT '',
  provider_template_ref varchar(128),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_templates_unique_idx
  ON whatsapp_template_registry (template_id, language, template_version);
CREATE INDEX IF NOT EXISTS whatsapp_templates_status_idx
  ON whatsapp_template_registry (approval_status);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel notification_channel NOT NULL,
  category notification_category NOT NULL,
  title varchar(180) NOT NULL,
  message varchar(1200) NOT NULL,
  template_id varchar(100),
  destination_ref varchar(64),
  idempotency_key varchar(180) NOT NULL,
  payload_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivery_status delivery_status NOT NULL DEFAULT 'PENDING',
  provider_message_id varchar(160),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  next_retry_at timestamptz,
  expires_at timestamptz,
  read_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  failed_at timestamptz,
  last_error_category varchar(64),
  last_error_message varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_deliveries_idempotency_idx
  ON notification_deliveries (user_id, channel, idempotency_key);
CREATE INDEX IF NOT EXISTS notification_deliveries_user_created_idx
  ON notification_deliveries (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notification_deliveries_provider_msg_idx
  ON notification_deliveries (provider_message_id);
CREATE INDEX IF NOT EXISTS notification_deliveries_status_idx
  ON notification_deliveries (delivery_status);

CREATE TABLE IF NOT EXISTS notification_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id varchar(64) NOT NULL,
  event_id varchar(180) NOT NULL,
  provider_message_id varchar(160),
  event_type varchar(64) NOT NULL,
  signature_valid boolean NOT NULL,
  event_timestamp timestamptz NOT NULL,
  processing_status varchar(32) NOT NULL,
  payload_sanitized jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_webhook_events_provider_event_idx
  ON notification_webhook_events (provider_id, event_id);
CREATE INDEX IF NOT EXISTS notification_webhook_events_msg_idx
  ON notification_webhook_events (provider_message_id);
