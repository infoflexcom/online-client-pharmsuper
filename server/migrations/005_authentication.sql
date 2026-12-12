-- Millisecond UTC timestamps are compared by the server, never by client clocks.
ALTER TABLE users ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0);
ALTER TABLE users ADD COLUMN locked_until_ms INTEGER;
ALTER TABLE users ADD COLUMN last_login_ms INTEGER;

-- Only a digest of the random bearer credential is retained on the Admin PC.
CREATE TABLE auth_sessions (
    token_hash     TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at_ms  INTEGER NOT NULL,
    expires_at_ms  INTEGER NOT NULL CHECK (expires_at_ms > created_at_ms)
) STRICT;

CREATE INDEX auth_sessions_user ON auth_sessions(user_id);
CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at_ms);

-- Access changes invalidate every open workstation session, including on re-enable.
CREATE TRIGGER users_revoke_sessions AFTER UPDATE OF is_active, role_id, password_hash, username ON users
WHEN NEW.is_active <> OLD.is_active OR NEW.role_id <> OLD.role_id
  OR NEW.password_hash <> OLD.password_hash OR NEW.username COLLATE BINARY <> OLD.username
BEGIN
    DELETE FROM auth_sessions WHERE user_id = OLD.id;
END;
