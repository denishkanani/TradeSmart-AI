-- TradeSmart AI — Phase 11 Rollback Script
-- Safely drops Phase 11 tables and enums while preserving Phases 1–10 data.

DROP TABLE IF EXISTS notification_webhook_events;
DROP TABLE IF EXISTS notification_deliveries;
DROP TABLE IF EXISTS whatsapp_template_registry;
DROP TABLE IF EXISTS whatsapp_consents;
DROP TABLE IF EXISTS notification_preferences;
DROP TABLE IF EXISTS scheduled_report_jobs;
DROP TABLE IF EXISTS market_reports;

DROP TYPE IF EXISTS whatsapp_template_approval_status;
DROP TYPE IF EXISTS whatsapp_consent_status;
DROP TYPE IF EXISTS delivery_status;
DROP TYPE IF EXISTS notification_category;
DROP TYPE IF EXISTS notification_channel;
DROP TYPE IF EXISTS scheduled_job_status;
DROP TYPE IF EXISTS report_generation_mode;
DROP TYPE IF EXISTS market_report_status;
DROP TYPE IF EXISTS market_report_type;
