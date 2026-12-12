CREATE TABLE daily_audits (
  business_date TEXT PRIMARY KEY CHECK (business_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  audited_by INTEGER NOT NULL REFERENCES users(id),
  audited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  counted_cash_minor INTEGER NOT NULL CHECK (counted_cash_minor BETWEEN 0 AND 9007199254740991),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 300)
) STRICT;
CREATE TRIGGER daily_audits_no_update BEFORE UPDATE ON daily_audits
BEGIN SELECT RAISE(ABORT, 'DAILY_AUDIT_IMMUTABLE'); END;
CREATE TRIGGER daily_audits_no_delete BEFORE DELETE ON daily_audits
BEGIN SELECT RAISE(ABORT, 'DAILY_AUDIT_IMMUTABLE'); END;
