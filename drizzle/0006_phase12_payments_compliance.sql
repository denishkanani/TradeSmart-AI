-- TradeSmart AI — Phase 12 PostgreSQL Migration
-- Subscription Payments, Invoices, Payment Webhook Idempotency, Refunds & DPDP Privacy Consents
-- Strictly non-custodial SaaS billing only (no wallet, cash deposit, or trade columns).

DO $$ BEGIN
  CREATE TYPE payment_status AS ENUM (
    'PENDING',
    'AUTHORIZED',
    'CAPTURED',
    'SUCCEEDED',
    'FAILED',
    'REFUNDED',
    'PARTIALLY_REFUNDED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE refund_status AS ENUM ('PENDING', 'PROCESSED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE invoice_status AS ENUM ('ISSUED', 'VOID', 'REFUNDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_webhook_status AS ENUM ('PROCESSED', 'DUPLICATE_IGNORED', 'FAILED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE privacy_consent_type AS ENUM (
    'TERMS_OF_SERVICE',
    'PRIVACY_POLICY',
    'SUBSCRIPTION_BILLING_TERMS',
    'MARKET_INTELLIGENCE_DISCLAIMER',
    'WHATSAPP_ALERTS'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS subscription_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID REFERENCES user_subscriptions(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose VARCHAR(48) NOT NULL DEFAULT 'PLATFORM_SUBSCRIPTION_FEE',
  plan_code VARCHAR(64) NOT NULL,
  billing_interval billing_interval NOT NULL,
  amount_inr NUMERIC(18, 2) NOT NULL,
  amount_paise INTEGER NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  status payment_status NOT NULL DEFAULT 'PENDING',
  gateway_provider VARCHAR(64) NOT NULL,
  gateway_order_id VARCHAR(128),
  gateway_payment_id VARCHAR(128),
  gateway_subscription_ref VARCHAR(128),
  idempotency_key VARCHAR(160),
  failure_reason VARCHAR(400),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT subscription_payments_amount_positive CHECK (amount_paise > 0),
  CONSTRAINT subscription_payments_purpose_sub_only CHECK (purpose = 'PLATFORM_SUBSCRIPTION_FEE'),
  CONSTRAINT subscription_payments_currency_inr CHECK (currency = 'INR')
);
CREATE INDEX IF NOT EXISTS subscription_payments_user_created_idx ON subscription_payments (user_id, created_at);
CREATE INDEX IF NOT EXISTS subscription_payments_status_idx ON subscription_payments (status);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_payments_gateway_order_idx ON subscription_payments (gateway_provider, gateway_order_id);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_payments_gateway_payment_idx ON subscription_payments (gateway_provider, gateway_payment_id);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_payments_user_idempotency_idx ON subscription_payments (user_id, idempotency_key);

CREATE TABLE IF NOT EXISTS subscription_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number VARCHAR(64) NOT NULL,
  payment_id UUID NOT NULL REFERENCES subscription_payments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_code VARCHAR(64) NOT NULL,
  billing_interval billing_interval NOT NULL,
  subtotal_inr NUMERIC(18, 2) NOT NULL,
  tax_inr NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  total_inr NUMERIC(18, 2) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  status invoice_status NOT NULL DEFAULT 'ISSUED',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_invoices_number_idx ON subscription_invoices (invoice_number);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_invoices_payment_unique_idx ON subscription_invoices (payment_id);
CREATE INDEX IF NOT EXISTS subscription_invoices_user_issued_idx ON subscription_invoices (user_id, issued_at);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id VARCHAR(64) NOT NULL,
  event_id VARCHAR(180) NOT NULL,
  event_type VARCHAR(80) NOT NULL,
  gateway_payment_id VARCHAR(128),
  gateway_order_id VARCHAR(128),
  signature_valid BOOLEAN NOT NULL,
  processing_status payment_webhook_status NOT NULL,
  error_message VARCHAR(500),
  payload_sanitized JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_webhook_events_provider_event_idx ON payment_webhook_events (provider_id, event_id);
CREATE INDEX IF NOT EXISTS payment_webhook_events_status_idx ON payment_webhook_events (processing_status, received_at);
CREATE INDEX IF NOT EXISTS payment_webhook_events_payment_idx ON payment_webhook_events (gateway_payment_id);

CREATE TABLE IF NOT EXISTS payment_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES subscription_payments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gateway_provider VARCHAR(64) NOT NULL,
  gateway_refund_id VARCHAR(128),
  amount_inr NUMERIC(18, 2) NOT NULL,
  amount_paise INTEGER NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  reason VARCHAR(300) NOT NULL,
  status refund_status NOT NULL DEFAULT 'PENDING',
  initiated_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  CONSTRAINT payment_refunds_amount_positive CHECK (amount_paise > 0)
);
CREATE INDEX IF NOT EXISTS payment_refunds_payment_idx ON payment_refunds (payment_id);
CREATE INDEX IF NOT EXISTS payment_refunds_user_idx ON payment_refunds (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS payment_refunds_gateway_id_idx ON payment_refunds (gateway_provider, gateway_refund_id);

CREATE TABLE IF NOT EXISTS privacy_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_type privacy_consent_type NOT NULL,
  consent_version VARCHAR(32) NOT NULL,
  granted BOOLEAN NOT NULL,
  source VARCHAR(80) NOT NULL,
  ip_address VARCHAR(64) NOT NULL DEFAULT 'unknown',
  granted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS privacy_consents_user_type_idx ON privacy_consents (user_id, consent_type);
CREATE INDEX IF NOT EXISTS privacy_consents_user_idx ON privacy_consents (user_id);
