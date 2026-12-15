-- TradeSmart AI Phase 14
-- Per-user private Angel One SmartAPI connections.
-- No order execution, PIN/TOTP storage, or session-token persistence.

CREATE TABLE IF NOT EXISTS angel_one_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  user_id UUID NOT NULL UNIQUE
    REFERENCES users(id) ON DELETE CASCADE,

  api_key_ciphertext TEXT NOT NULL,
  client_code_ciphertext TEXT NOT NULL,

  encryption_version VARCHAR(32) NOT NULL DEFAULT 'v1',

  connection_status VARCHAR(32) NOT NULL DEFAULT 'DISCONNECTED'
    CHECK (
      connection_status IN (
        'DISCONNECTED',
        'PENDING',
        'CONNECTED',
        'REAUTH_REQUIRED',
        'ERROR'
      )
    ),

  consent_version VARCHAR(32) NOT NULL,
  consent_granted_at TIMESTAMPTZ NOT NULL,
  consent_revoked_at TIMESTAMPTZ,

  connected_at TIMESTAMPTZ,
  last_connected_at TIMESTAMPTZ,
  last_error_code VARCHAR(80),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS angel_one_connections_status_idx
  ON angel_one_connections(connection_status);

CREATE INDEX IF NOT EXISTS angel_one_connections_user_idx
  ON angel_one_connections(user_id);
