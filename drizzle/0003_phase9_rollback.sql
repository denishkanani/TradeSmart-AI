-- Rollback for Phase 9: Advanced Risk Analysis & Investment Intelligence Engine
-- Note: PostgreSQL does not support dropping a single value from an existing enum type in-place
-- (ai_research_type.RISK_EXPLANATION remains harmless if unused).

DROP INDEX IF EXISTS risk_report_history_type_idx;
DROP INDEX IF EXISTS risk_report_history_user_created_idx;
DROP TABLE IF EXISTS risk_report_history;
DROP TYPE IF EXISTS risk_report_type;
