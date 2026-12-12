import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProductInput } from '../../shared/src/contracts.js';
import { createProduct, deleteProduct, getProduct, setPrice, updateProduct } from '../src/db/products.js';
import { seedDemo } from '../src/db/seed.js';
import { testStore } from './fixtures.js';

const sample: ProductInput = {
  kind: 'MART', sku: 'M-01', name: "Farmer's oats", category: 'Cereal', unit: 'Box',
  barcode: '00000123', weightG: 500,
};

test('product CRUD preserves barcodes, trims text, separates prices and deletes unused records', (t) => {
  const db = testStore(t);
  const id = createProduct(db, { ...sample, name: `  ${sample.name}  ` });
  assert.deepEqual(getProduct(db, id), {
    ...sample, id, volumeMl: null, drugCategory: null, dosageForm: null,
    isActive: true, prescriptionOnly: false,
  });
  assert.throws(() => createProduct(db, { ...sample, sku: 'm-01', barcode: null }));
  assert.throws(() => createProduct(db, { ...sample, sku: 'M-02' }));
  assert.equal(updateProduct(db, id, { ...sample, weightG: 400 }), true);
  assert.equal(getProduct(db, id)?.weightG, 400);
  setPrice(db, id, 'RETAIL', 4515);
  setPrice(db, id, 'WHOLESALE', 4000);
  setPrice(db, id, 'RETAIL', 4615);
  const prices = db.prepare('SELECT unit_price_minor FROM price_lists WHERE product_id = ? ORDER BY price_type');
  assert.deepEqual(prices.all(id).map((row) => row.unit_price_minor), [4615, 4000]);
  assert.equal(deleteProduct(db, id), true);
  assert.equal(getProduct(db, id), undefined);
  assert.equal(updateProduct(db, id, sample), false);
  assert.equal(deleteProduct(db, id), false);
  assert.deepEqual(prices.all(id), []);
});

test('both repository and database reject negative, fractional or unsafe prices', (t) => {
  const db = testStore(t);
  const id = createProduct(db, sample);
  const insert = db.prepare('INSERT INTO price_lists (product_id, price_type, unit_price_minor) VALUES (?, ?, ?)');
  for (const value of [-1, 2.25, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => setPrice(db, id, 'RETAIL', value), { code: 'INVALID_PRICE' });
    assert.throws(() => insert.run(id, 'RETAIL', value));
  }
  assert.throws(() => insert.run(id, 'UNKNOWN', 10));
  assert.throws(() => insert.run(id + 1, 'RETAIL', 10));
  setPrice(db, id, 'WHOLESALE', Number.MAX_SAFE_INTEGER);
  assert.equal(db.prepare('SELECT unit_price_minor FROM price_lists').get()?.unit_price_minor, Number.MAX_SAFE_INTEGER);
});

for (const [edition, pharm, mart] of [['PHARM', 2, 0], ['MART', 0, 2], ['PHARM_MART', 2, 2]] as const) {
  test(`${edition}: opt-in seed respects edition and never overwrites stock or prices`, (t) => {
    const db = testStore(t, edition);
    const count = pharm + mart;
    assert.deepEqual(seedDemo(db), { inserted: count });
    const byKind = db.prepare('SELECT count(*) AS n FROM products WHERE kind = ?');
    assert.equal(byKind.get('PHARM')?.n, pharm);
    assert.equal(byKind.get('MART')?.n, mart);
    assert.equal(db.prepare('SELECT count(*) AS n FROM product_batches').get()?.n, pharm);
    assert.equal(db.prepare('SELECT count(*) AS n FROM products WHERE barcode IS NOT NULL').get()?.n, mart);
    assert.equal(db.prepare('SELECT count(*) AS n FROM products WHERE prescription_only = 1').get()?.n, pharm ? 1 : 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM price_lists').get()?.n, count * 2);
    setPrice(db, 1, 'RETAIL', 3421);
    assert.deepEqual(seedDemo(db), { inserted: 0 });
    assert.equal(db.prepare("SELECT unit_price_minor FROM price_lists WHERE product_id = 1 AND price_type = 'RETAIL'").get()?.unit_price_minor, 3421);
    assert.equal(db.prepare('SELECT count(*) AS n FROM stock_movements').get()?.n, count);
    assert.throws(() => deleteProduct(db, 1));
    if (edition === 'PHARM') assert.throws(() => createProduct(db, sample), { code: 'WRONG_EDITION' });
  });
}

test('a conflicting barcode rolls back the entire demo seed without changing existing products', (t) => {
  const db = testStore(t);
  createProduct(db, { ...sample, barcode: '0200000000028' });
  assert.throws(() => seedDemo(db), { code: 'DEMO_SEED_FAILED' });
  assert.equal(db.prepare('SELECT count(*) AS n FROM products').get()?.n, 1);
  assert.equal(db.prepare('SELECT 1 FROM stock_movements').get(), undefined);
  assert.equal(db.prepare('SELECT 1 FROM price_lists').get(), undefined);
  assert.equal(db.prepare('SELECT 1 FROM product_batches').get(), undefined);
});

test('a stock movement cannot mix a product with the wrong batch, an invalid date or a zero delta', (t) => {
  const db = testStore(t, 'PHARM');
  seedDemo(db);
  const lot = db.prepare('INSERT INTO product_batches (product_id, batch_no, expiry_date, cost_minor) VALUES (1, ?, ?, ?)');
  assert.throws(() => lot.run('B', '2030-02-30', 100));
  assert.throws(() => lot.run('B', '2031-12-31', -1));
  const move = db.prepare(`INSERT INTO stock_movements (product_id, batch_id, movement_type, quantity_delta)
    VALUES (?, ?, 'ADJUSTMENT', ?)`);
  assert.throws(() => move.run(2, 1, 4));
  assert.throws(() => move.run(1, null, 4), /BATCH_REQUIRED/);
  assert.throws(() => move.run(1, 1, 0));
  move.run(1, 1, -3);
  assert.equal(db.prepare('SELECT quantity FROM stock_on_hand WHERE product_id = 1 AND batch_id = 1').get()?.quantity, 57);
});
