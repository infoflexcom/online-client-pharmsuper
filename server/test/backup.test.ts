import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { backupFilePath, createDatabaseBackup } from '../src/db/backup.js';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { restoreDatabaseBackup } from '../src/db/restore.js';
import { defaults, tempDirectory } from './fixtures.js';

test('database backup is a consistent SQLite snapshot with safe filename resolution', async (t) => {
  const root = tempDirectory(t);
  const databasePath = join(root, 'data', 'store.sqlite');
  const db = openDatabase(databasePath);
  migrate(db, defaults);
  const result = await createDatabaseBackup(db, databasePath, Date.UTC(2027, 4, 6, 12, 30));
  const snapshotPath = backupFilePath(databasePath, result.fileName);
  await access(snapshotPath);
  assert.equal(result.fileName, 'infoflex-2027-05-06T12-30-00-000Z.sqlite');
  const snapshot = openDatabase(snapshotPath);
  try {
    assert.equal(snapshot.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
    assert.equal(snapshot.prepare('SELECT count(*) AS count FROM schema_migrations').get()?.count, 9);
  } finally { snapshot.close(); db.close(); }
  assert.throws(() => backupFilePath(databasePath, '../escape.sqlite'), { code: 'NOT_FOUND' });
});

test('offline restore validates snapshot and leaves a pre-restore safety copy', async (t) => {
  const root = tempDirectory(t);
  const livePath = join(root, 'store.sqlite');
  const sourcePath = join(root, 'backup.sqlite');
  const live = openDatabase(livePath);
  migrate(live, defaults);
  const backupResult = await createDatabaseBackup(live, livePath, Date.UTC(2027, 4, 7));
  const realBackup = backupFilePath(livePath, backupResult.fileName);
  await import('node:fs/promises').then(({ copyFile }) => copyFile(realBackup, sourcePath));
  live.prepare("UPDATE store_settings SET store_name='Changed after backup'").run();
  live.close();
  const restored = await restoreDatabaseBackup(sourcePath, livePath);
  await access(restored.safetyCopy);
  const check = openDatabase(livePath);
  try { assert.notEqual(check.prepare('SELECT store_name FROM store_settings').get()?.store_name, 'Changed after backup'); }
  finally { check.close(); }
});
