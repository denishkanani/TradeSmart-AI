-- Phase 7 Rollback: Remove saved_screeners table and watchlist_items.notes column

DROP INDEX IF EXISTS saved_screeners_updated_at_idx;
DROP INDEX IF EXISTS saved_screeners_user_id_idx;
DROP TABLE IF EXISTS saved_screeners;

ALTER TABLE watchlist_items
  DROP COLUMN IF EXISTS notes;

DROP TYPE IF EXISTS screener_logic_operator;
DROP TYPE IF EXISTS screener_exchange_scope;
