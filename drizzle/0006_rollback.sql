-- TradeSmart AI — Phase 12 PostgreSQL Rollback Script

DROP TABLE IF EXISTS privacy_consents;
DROP TABLE IF EXISTS payment_refunds;
DROP TABLE IF EXISTS payment_webhook_events;
DROP TABLE IF EXISTS subscription_invoices;
DROP TABLE IF EXISTS subscription_payments;

DROP TYPE IF EXISTS privacy_consent_type;
DROP TYPE IF EXISTS payment_webhook_status;
DROP TYPE IF EXISTS invoice_status;
DROP TYPE IF EXISTS refund_status;
DROP TYPE IF EXISTS payment_status;
