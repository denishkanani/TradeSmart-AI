-- Phase 8 Rollback: Removes AI Market Intelligence & Stock Research persistence objects safely.

DROP TABLE IF EXISTS ai_market_summaries;
DROP TABLE IF EXISTS ai_usage_logs;
DROP TABLE IF EXISTS ai_research_history;

DROP TYPE IF EXISTS ai_market_summary_type;
DROP TYPE IF EXISTS ai_usage_status;
DROP TYPE IF EXISTS ai_research_type;
