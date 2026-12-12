import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import en from '../../../shared/resources/en.json' with { type: 'json' };
import type { StoreSettings } from '../../../shared/src/contracts.js';
import { AppError } from '../errors.js';
import { transaction } from './connection.js';

export const migrationsPath = fileURLToPath(new URL('../../migrations/', import.meta.url));

function loadMigrations(directory: string) {
  const names = readdirSync(directory).filter((name) => name.endsWith('.sql')).sort();
  if (names.length === 0) throw new AppError('MIGRATION_HISTORY');
  return names.map((name, index) => {
    const version = index + 1;
    if (!/^\d{3}_[a-z0-9_]+\.sql$/.test(name) || Number(name.slice(0, 3)) !== version) {
      throw new AppError('MIGRATION_HISTORY');
    }
    // Windows and Unix checkouts must produce the same migration checksum.
    const sql = readFileSync(join(directory, name), 'utf8').replaceAll('\r\n', '\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    return { version, name, sql, checksum };
  });
}

export function migrate(db: DatabaseSync, initial: StoreSettings, directory = migrationsPath) {
  try {
    const migrations = loadMigrations(directory);
    return transaction(db, () => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version    INTEGER PRIMARY KEY,
          name       TEXT NOT NULL UNIQUE,
          checksum   TEXT NOT NULL,
          applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) STRICT
      `);
      const history = db.prepare('SELECT version, name, checksum FROM schema_migrations ORDER BY version').all();
      history.forEach((row, index) => {
        const file = migrations[index];
        if (!file || row.version !== file.version || row.name !== file.name || row.checksum !== file.checksum) {
          throw new AppError('MIGRATION_HISTORY');
        }
      });

      const pending = migrations.slice(history.length);
      const record = db.prepare('INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)');
      for (const migration of pending) {
        db.exec(migration.sql);
        record.run(migration.version, migration.name, migration.checksum);
      }
      if (history.length === 0) {
        db.prepare(`
          INSERT INTO store_settings (id, store_name, edition, currency_code, minor_digits)
          VALUES (1, ?, ?, ?, ?)
        `).run(en.defaultStoreName, initial.edition, initial.currencyCode, initial.minorDigits);
      }
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new AppError('MIGRATION_FAILED');
      return { version: migrations.length, applied: pending.length };
    });
  } catch (cause) {
    if (cause instanceof AppError) throw cause;
    throw new AppError('MIGRATION_FAILED', { cause });
  }
}
