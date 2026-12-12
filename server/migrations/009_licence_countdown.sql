ALTER TABLE license_state ADD COLUMN token_ciphertext TEXT;
ALTER TABLE license_state ADD COLUMN token_signature TEXT;
ALTER TABLE license_state ADD COLUMN valid_from TEXT;
ALTER TABLE license_state ADD COLUMN last_seen_date TEXT;
ALTER TABLE license_state ADD COLUMN max_concurrent_users INTEGER NOT NULL DEFAULT 10 CHECK (max_concurrent_users > 0);
ALTER TABLE license_state ADD COLUMN notify_staff INTEGER NOT NULL DEFAULT 0 CHECK (notify_staff IN (0,1));

CREATE TABLE licence_notifications (
  id INTEGER PRIMARY KEY,
  notification_date TEXT NOT NULL,
  days_left INTEGER NOT NULL CHECK(days_left BETWEEN -1 AND 36600),
  channel TEXT NOT NULL CHECK(channel IN ('SERVER_LOGIN','DASHBOARD','MOBILE','PUSH','EMAIL','SMS','STAFF')),
  user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(notification_date, channel, user_id)
) STRICT;

CREATE TABLE licence_activations (
  id INTEGER PRIMARY KEY,
  actor_user_id INTEGER REFERENCES users(id),
  activated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  method TEXT NOT NULL CHECK(method IN ('ONLINE','ONSITE')),
  license_id TEXT NOT NULL
) STRICT;
