import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { hashPassword, provisionMasterPassword, verifyMasterPassword } from '../src/db/credentials.js';
import { setPrice } from '../src/db/products.js';
import { seedDemo } from '../src/db/seed.js';
import { readSettings } from '../src/db/settings.js';
import { defaults, testStore } from './fixtures.js';

test('credentials use distinct Argon2id salts, verify securely, and stay out of settings', async (t) => {
  const db = testStore(t);
  const input = randomBytes(24).toString('base64url');
  const other = randomBytes(24).toString('base64url');
  assert.equal(await verifyMasterPassword(db, input), false);
  assert.throws(() => db.prepare('UPDATE store_settings SET master_password_hash = ?').run(input));
  assert.equal(await provisionMasterPassword(db, input), true);
  assert.equal(await provisionMasterPassword(db, other), false);
  assert.equal(await verifyMasterPassword(db, input), true);
  assert.equal(await verifyMasterPassword(db, other), false);
  const stored = db.prepare('SELECT master_password_hash AS phc FROM store_settings').get()?.phc;
  assert.ok(typeof stored === 'string' && stored.startsWith('$argon2id$v=19$'));
  assert.ok(stored !== await hashPassword(input));
  assert.deepEqual(readSettings(db), defaults);
  await assert.rejects(hashPassword(''), { code: 'EMPTY_CREDENTIAL' });
});

test('customer CRUD preserves phone text and removes an unused customer', (t) => {
  const db = testStore(t);
  const { lastInsertRowid } = db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)').run('Ada', '08000000000');
  const get = db.prepare('SELECT phone FROM customers WHERE id = ?');
  assert.equal(get.get(lastInsertRowid)?.phone, '08000000000');
  db.prepare('UPDATE customers SET phone = ? WHERE id = ?').run('+2348000000000', lastInsertRowid);
  assert.equal(get.get(lastInsertRowid)?.phone, '+2348000000000');
  db.prepare('DELETE FROM customers WHERE id = ?').run(lastInsertRowid);
  assert.equal(get.get(lastInsertRowid), undefined);
});

test('a sale, payment and partial return keep price snapshots, batch balances and audit references', async (t) => {
  const db = testStore(t, 'PHARM');
  seedDemo(db);
  const password = randomBytes(32).toString('base64url');
  const addUser = db.prepare(`INSERT INTO users (id, username, display_name, role_id, password_hash)
    SELECT 7, 'alex', 'Alex', id, ? FROM roles WHERE code = 'ADMIN'`);
  assert.throws(() => addUser.run(password));
  addUser.run(await hashPassword(password));
  db.exec(`
    INSERT INTO registered_devices (id, device_uid, name, kind, registered_by) VALUES (1, 'T1', 'Till 1', 'CLIENT', 7);
    INSERT INTO customers (id, name) VALUES (1, 'Local shop');
    INSERT INTO orders (id, order_number, customer_id, price_type, created_by) VALUES (1, 'O-1', 1, 'WHOLESALE', 7);
    INSERT INTO order_items (id, order_id, product_id, batch_id, quantity, unit_price_minor)
      SELECT 1, 1, product_id, 1, 3, unit_price_minor FROM price_lists WHERE product_id = 1 AND price_type = 'WHOLESALE';
    INSERT INTO invoices (id, invoice_number, order_id, total_minor, issued_by)
      SELECT 1, 'I-1', order_id, line_total_minor, 7 FROM order_items WHERE id = 1;
    INSERT INTO payments (invoice_id, method, amount_minor, received_by) VALUES (1, 'CARD', 300000, 7);
    INSERT INTO returns (id, return_number, invoice_id, refund_minor, processed_by) VALUES (1, 'R-1', 1, 100000, 7);
    INSERT INTO return_items (id, return_id, order_item_id, quantity, refund_minor) VALUES (1, 1, 1, 1, 100000);
    INSERT INTO stock_movements (product_id, batch_id, movement_type, quantity_delta, order_item_id, created_by)
      VALUES (1, 1, 'SALE', -3, 1, 7);
    INSERT INTO stock_movements (product_id, batch_id, movement_type, quantity_delta, return_item_id, created_by)
      VALUES (1, 1, 'RETURN', 1, 1, 7);
    INSERT INTO audit_logs (user_id, device_id, action, entity_type, entity_id) VALUES (7, 1, 'REFUND', 'RETURN', '1');
  `);
  setPrice(db, 1, 'WHOLESALE', 9999);
  assert.equal(db.prepare('SELECT line_total_minor FROM order_items').get()?.line_total_minor, 300000);
  assert.equal(db.prepare('SELECT total_minor FROM invoices').get()?.total_minor, 300000);
  assert.equal(db.prepare('SELECT quantity FROM stock_on_hand WHERE batch_id = 1').get()?.quantity, 58);
  assert.equal(db.prepare('SELECT username FROM audit_logs JOIN users ON users.id = audit_logs.user_id').get()?.username, 'alex');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.throws(() => db.exec('DELETE FROM customers WHERE id = 1'));
  assert.throws(() => db.exec('DELETE FROM users WHERE id = 7'));
  assert.throws(() => db.exec('UPDATE payments SET amount_minor = -10'));
  assert.throws(() => db.exec('UPDATE payments SET amount_minor = 10.5'));
  assert.throws(() => db.exec('UPDATE order_items SET unit_price_minor = 9007199254740991'));
  assert.throws(() => db.exec('UPDATE order_items SET batch_id = 2'));
  assert.throws(() => db.exec('UPDATE return_items SET quantity = 0'));
  assert.throws(() => db.exec(`
    INSERT INTO stock_movements (product_id, batch_id, movement_type, quantity_delta, order_item_id)
      VALUES (2, 2, 'SALE', -1, 1)
  `), /STOCK_SOURCE_MISMATCH/);
});

test('stock movements and audit events cannot be silently edited or removed', (t) => {
  const db = testStore(t);
  seedDemo(db);
  db.exec("INSERT INTO audit_logs (action, entity_type) VALUES ('SEED', 'PRODUCT')");
  assert.throws(() => db.exec('UPDATE stock_movements SET quantity_delta = 75'), /STOCK_APPEND_ONLY/);
  assert.throws(() => db.exec('DELETE FROM stock_movements'), /STOCK_APPEND_ONLY/);
  assert.throws(() => db.exec("UPDATE audit_logs SET action = 'EDIT'"), /AUDIT_APPEND_ONLY/);
  assert.throws(() => db.exec('DELETE FROM audit_logs'), /AUDIT_APPEND_ONLY/);
});
