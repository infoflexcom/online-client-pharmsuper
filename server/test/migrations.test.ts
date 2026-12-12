import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase, transaction } from '../src/db/connection.js';
import { migrate, migrationsPath } from '../src/db/migrate.js';
import { readSettings } from '../src/db/settings.js';
import { defaults, tempDirectory, testStore } from './fixtures.js';

const tables = [
  'store_settings',
  'users',
  'roles',
  'products',
  'product_batches',
  'price_lists',
  'customers',
  'orders',
  'order_items',
  'invoices',
  'payments',
  'returns',
  'return_items',
  'stock_movements',
  'audit_logs',
  'license_state',
  'registered_devices',
  'auth_sessions',
  'schema_migrations',
  'suppliers',
  'purchases',
  'purchase_items',
    'order_requests',
  'daily_audits',
  'licence_notifications',
  'licence_activations',
];

test('fresh disk store is strict, has all tables, uses WAL and has no demo accounts or stock', (t) => {
  const db = openDatabase(join(tempDirectory(t), 'store', 'infoflex.sqlite'));
  try {
    assert.deepEqual(migrate(db, defaults), { version: 9, applied: 9 });
    const rows = db
      .prepare(
        `
      SELECT name, strict FROM pragma_table_list
      WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite_%'
    `,
      )
      .all();
    assert.deepEqual(rows.map((row) => row.name).sort(), tables.toSorted());
    assert.ok(rows.every((row) => row.strict === 1));
    assert.equal(db.prepare('PRAGMA journal_mode').get()?.journal_mode, 'wal');
    assert.equal(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys, 1);
    assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(
      db
        .prepare('SELECT code FROM roles ORDER BY code')
        .all()
        .map((row) => row.code),
      ['ACCOUNT', 'ADMIN', 'SUPERVISOR', 'USER'],
    );
    assert.equal(db.prepare('SELECT status FROM license_state').get()?.status, 'UNLICENSED');
    assert.equal(db.prepare('SELECT 1 FROM products').get(), undefined);
    assert.equal(db.prepare('SELECT 1 FROM users').get(), undefined);
    assert.deepEqual(readSettings(db), { edition: 'PHARM_MART', currencyCode: 'NGN', minorDigits: 2 });
  } finally {
    db.close();
  }
});

test('a partial installation upgrades on reopen without resetting settings or stored data', (t) => {
  const dir = tempDirectory(t);
  const path = join(dir, 'infoflex.sqlite');
  const initial = { ...defaults, edition: 'MART' as const, currencyCode: 'JPY', minorDigits: 0 };
  for (const name of ['001_store.sql', '002_catalog.sql']) {
    const sql = readFileSync(join(migrationsPath, name), 'utf8');
    writeFileSync(join(dir, name), sql.replace(/\r?\n/g, '\r\n'));
  }
  const old = openDatabase(path);
  try {
    assert.deepEqual(migrate(old, initial, dir), { version: 2, applied: 2 });
    old.exec("UPDATE store_settings SET store_name = 'Local Mart' WHERE id = 1");
  } finally {
    old.close();
  }
  const db = openDatabase(path);
  try {
    assert.deepEqual(migrate(db, defaults), { version: 9, applied: 7 });
    assert.deepEqual(migrate(db, defaults), { version: 9, applied: 0 });
    assert.deepEqual(readSettings(db), initial);
    assert.equal(db.prepare('SELECT store_name FROM store_settings').get()?.store_name, 'Local Mart');
    assert.equal(db.prepare('SELECT count(*) AS n FROM schema_migrations').get()?.n, 9);
    assert.throws(() => migrate(db, initial, dir), { code: 'MIGRATION_HISTORY' });
  } finally {
    db.close();
  }
});

test('a failed upgrade rolls back the entire pending set, including its history', (t) => {
  const db = testStore(t);
  const dir = tempDirectory(t);
  cpSync(migrationsPath, dir, { recursive: true });
  writeFileSync(join(dir, '010_first.sql'), 'CREATE TABLE pending_change (id INTEGER PRIMARY KEY) STRICT;');
  writeFileSync(join(dir, '011_second.sql'), 'INSERT INTO missing_table VALUES (1);');
  assert.throws(() => migrate(db, defaults, dir), { code: 'MIGRATION_FAILED' });
  assert.equal(db.isTransaction, false);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'pending_change'").get(), undefined);
  assert.deepEqual(migrate(db, defaults), { version: 9, applied: 0 });
});

test('migration history rejects edited scripts and missing versions', (t) => {
  const db = testStore(t);
  const dir = tempDirectory(t);
  cpSync(migrationsPath, dir, { recursive: true });
  writeFileSync(join(dir, '001_store.sql'), 'SELECT 1;');
  assert.throws(() => migrate(db, defaults, dir), { code: 'MIGRATION_HISTORY' });
  cpSync(migrationsPath, dir, { recursive: true });
  writeFileSync(join(dir, '009_gap.sql'), 'SELECT 1;');
  writeFileSync(join(dir, '011_gap.sql'), 'SELECT 1;');
  assert.throws(() => migrate(db, defaults, dir), { code: 'MIGRATION_HISTORY' });
});

test('settings are a singleton with a currency code, whole minor digits and valid edition', (t) => {
  const db = testStore(t);
  assert.throws(() => db.exec('UPDATE store_settings SET id = 2'));
  assert.throws(() => db.exec("UPDATE store_settings SET currency_code = 'ngn'"));
  assert.throws(() => db.exec('UPDATE store_settings SET minor_digits = 1.5'));
  assert.throws(() => db.exec("UPDATE store_settings SET edition = 'UNKNOWN'"));
  assert.throws(() => db.exec('INSERT INTO license_state (id) VALUES (2)'));
  assert.deepEqual(readSettings(db), defaults);
});

test('a second server-side WAL reader sees only committed writes', (t) => {
  const path = join(tempDirectory(t), 'store.sqlite');
  const writer = openDatabase(path);
  const reader = openDatabase(path);
  try {
    migrate(writer, defaults);
    const customers = reader.prepare('SELECT count(*) AS n FROM customers');
    transaction(writer, () => {
      writer.exec("INSERT INTO customers (name) VALUES ('Sam')");
      assert.equal(customers.get()?.n, 0);
    });
    assert.equal(customers.get()?.n, 1);
  } finally {
    reader.close();
    writer.close();
  }
});
