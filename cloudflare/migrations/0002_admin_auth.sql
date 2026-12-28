CREATE TABLE auth_admin_totp (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  secret_encrypted TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  updated_at INTEGER NOT NULL
);

CREATE TABLE auth_admin_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX auth_admin_sessions_expiry_idx ON auth_admin_sessions(expires_at);
