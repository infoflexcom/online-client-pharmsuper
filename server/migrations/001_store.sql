-- A database belongs to one installation. The server supplies first-run settings.
CREATE TABLE store_settings (
    id                   INTEGER PRIMARY KEY CHECK (id = 1),
    store_name           TEXT NOT NULL CHECK (trim(store_name) <> ''),
    edition              TEXT NOT NULL CHECK (edition IN ('PHARM', 'MART', 'PHARM_MART')),
    currency_code        TEXT NOT NULL CHECK (currency_code GLOB '[A-Z][A-Z][A-Z]'),
    minor_digits         INTEGER NOT NULL CHECK (minor_digits BETWEEN 0 AND 4),
    master_password_hash TEXT CHECK (master_password_hash GLOB '$argon2id$v=19$m=*,t=*,p=*$?*$?*'),
    created_at           TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE roles (
    id   INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE CHECK (code IN ('ADMIN', 'ACCOUNT', 'USER', 'SUPERVISOR'))
) STRICT;

INSERT INTO roles (code) VALUES ('ADMIN'), ('ACCOUNT'), ('USER'), ('SUPERVISOR');

CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (trim(username) <> ''),
    display_name  TEXT NOT NULL CHECK (trim(display_name) <> ''),
    role_id       INTEGER NOT NULL REFERENCES roles(id),
    password_hash TEXT NOT NULL CHECK (password_hash GLOB '$argon2id$v=19$m=*,t=*,p=*$?*$?*'),
    is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_by    INTEGER REFERENCES users(id),
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE license_state (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    status          TEXT NOT NULL DEFAULT 'UNLICENSED'
                    CHECK (status IN ('UNLICENSED', 'TRIAL', 'ACTIVE', 'EXPIRED', 'REVOKED')),
    license_id      TEXT,
    device_limit    INTEGER CHECK (device_limit >= 0),
    expires_at      TEXT,
    last_checked_at TEXT
) STRICT;

INSERT INTO license_state (id) VALUES (1);

CREATE TABLE registered_devices (
    id             INTEGER PRIMARY KEY,
    device_uid     TEXT NOT NULL UNIQUE CHECK (trim(device_uid) <> ''),
    name           TEXT NOT NULL CHECK (trim(name) <> ''),
    kind           TEXT NOT NULL CHECK (kind IN ('SERVER', 'CLIENT', 'MOBILE')),
    registered_by  INTEGER REFERENCES users(id),
    registered_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at   TEXT,
    revoked_at     TEXT
) STRICT;
