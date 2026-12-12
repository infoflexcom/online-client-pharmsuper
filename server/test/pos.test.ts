import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApi } from '../src/http/api.js';
import { createLogger } from '../src/logger.js';
import { testStore } from './fixtures.js';

const secret = () => randomBytes(24).toString('base64url');

test('product, purchase, barcode search, offline-safe order, split tender, invoice and partial return stay in one ledger', async (t) => {
  const db = testStore(t);
  const api = createApi(db, createLogger('error'));
  api.listen(0, '0.0.0.0');
  await once(api, 'listening');
  const address = api.address();
  assert.ok(address && typeof address !== 'string');
  t.after(async () => {
    const c = once(api, 'close');
    api.close();
    await c;
  });
  const base = `http://127.0.0.1:${address.port}`;
  const request = async (method: string, path: string, token?: string, input?: unknown) => {
    const r = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(input ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(input ? { body: JSON.stringify(input) } : {}),
    });
    return { status: r.status, json: r.status === 204 ? null : await r.json() };
  };
  const { initialiseAdmin } = await import('../src/auth/users.js');
  const actual = secret();
  await initialiseAdmin(db, 'Community Pharmacy', {
    username: 'admin',
    displayName: 'Owner',
    password: actual,
  });
  const owner = (await request('POST', '/api/auth/login', undefined, { username: 'admin', password: actual }))
    .json.token as string;
  const cashierPass = secret();
  await request('POST', '/api/users', owner, {
    username: 'cashier',
    displayName: 'Cashier',
    role: 'ACCOUNT',
    password: cashierPass,
  });
  const till = (
    await request('POST', '/api/auth/login', undefined, { username: 'cashier', password: cashierPass })
  ).json.token as string;
  const item = {
    product: {
      sku: 'PARA-500',
      kind: 'PHARM',
      name: 'Paracetamol 500 mg',
      category: 'Pain relief',
      unit: 'tablet',
      drugCategory: 'Analgesic',
      dosageForm: 'Tablet',
      prescriptionOnly: false,
    },
    retailPriceMinor: 125,
    wholesalePriceMinor: 100,
    reorderLevel: 10,
  };
  const product = await request('POST', '/api/products', owner, item);
  assert.equal(product.status, 201);
  const productId = product.json.id as number;
  assert.equal(
    (await request('POST', '/api/purchases', till, { supplierName: 'Blocked', items: [] })).status,
    403,
  );
  const receipt = await request('POST', '/api/purchases', owner, {
    supplierName: 'Trusted wholesaler',
    items: [
      { productId, quantity: 5, unitCostMinor: 40, batchNo: 'LOT-A', expiryDate: '2027-01-15' },
      { productId, quantity: 7, unitCostMinor: 50, batchNo: 'LOT-B', expiryDate: '2027-12-31' },
    ],
  });
  assert.equal(receipt.status, 201);
  assert.equal((await request('GET', '/api/products?q=PARA-500', owner)).json.products[0].quantity, 12);
  const expiryAlerts = await request('GET', '/api/stock/alerts', owner);
  assert.equal(expiryAlerts.status, 200);
  assert.ok(expiryAlerts.json.alerts.some((alert: any) => alert.type === 'NEAR_EXPIRY' && alert.batchNo === 'LOT-A'));
  const key = randomBytes(16).toString('hex');
  const orderBody = { clientKey: key, priceType: 'RETAIL', discountMinor: 50, items: [{ productId, quantity: 8 }] };
  const saved = await request('POST', '/api/orders', owner, orderBody);
  assert.equal(saved.status, 201);
  assert.equal(saved.json.totalMinor, 950);
  const retry = await request('POST', '/api/orders', owner, orderBody);
  assert.equal(retry.status, 201);
  assert.equal(retry.json.id, saved.json.id);
  assert.equal(retry.json.replayed, true);
  assert.equal(
    (await request('POST', '/api/orders', owner, { ...orderBody, items: [{ productId, quantity: 7 }] }))
      .status,
    409,
  );
  assert.equal((await request('GET', '/api/orders/pending', till)).json.orders.length, 1);
  const invoice = await request('POST', `/api/orders/${saved.json.id}/finalize`, till, {
    payments: [
      { method: 'CASH', amountMinor: 400 },
      { method: 'TRANSFER', amountMinor: 550, reference: 'TX-009' },
    ],
  });
  assert.equal(invoice.status, 201);
  assert.equal(invoice.json.totalMinor, 950);
  const stock = db
    .prepare('SELECT SUM(quantity_delta) quantity FROM stock_movements WHERE product_id=?')
    .get(productId) as { quantity: number };
  assert.equal(stock.quantity, 4);
  const invoiceRow = db
    .prepare('SELECT id FROM invoices WHERE invoice_number=?')
    .get(invoice.json.invoiceNumber) as { id: number };
  const printed = await request('GET', `/api/invoices/${invoiceRow.id}`, till);
  assert.equal(printed.status, 200);
  assert.equal(printed.json.payments.length, 2);
  assert.equal(printed.json.items.length, 2);
  const lineId = db
    .prepare('SELECT id FROM order_items WHERE order_id=? ORDER BY id LIMIT 1')
    .get(saved.json.id) as { id: number };
  const returned = await request('POST', '/api/returns', till, {
    invoiceId: invoiceRow.id,
    reasonCode: 'CUSTOMER_CHANGE',
    refundMethod: 'CASH',
    items: [{ orderItemId: lineId.id, quantity: 1, restock: true }],
  });
  assert.equal(returned.status, 201);
  assert.equal(returned.json.refundMinor, 118);
  assert.equal(
    (
      db
        .prepare('SELECT SUM(quantity_delta) quantity FROM stock_movements WHERE product_id=?')
        .get(productId) as { quantity: number }
    ).quantity,
    5,
  );
  const writeoff = await request('POST', '/api/returns', till, {
    invoiceId: invoiceRow.id,
    reasonCode: 'DAMAGED',
    refundMethod: 'CASH',
    items: [{ orderItemId: lineId.id, quantity: 1, restock: false }],
  });
  assert.equal(writeoff.status, 201);
  assert.equal(
    (
      db
        .prepare('SELECT SUM(quantity_delta) quantity FROM stock_movements WHERE product_id=?')
        .get(productId) as { quantity: number }
    ).quantity,
    5,
  );
  assert.equal(
    db
      .prepare("SELECT count(*) n FROM stock_movements WHERE movement_type IN ('RECEIPT','SALE','RETURN')")
      .get()?.n,
    6,
  );
  assert.equal(
    db.prepare("SELECT count(*) n FROM stock_movements WHERE movement_type='ADJUSTMENT'").get()?.n,
    1,
  );
  const lowAlerts = await request('GET', '/api/stock/alerts', owner);
  assert.ok(lowAlerts.json.alerts.some((alert: any) => alert.type === 'LOW_STOCK' && alert.sku === 'PARA-500'));
  assert.ok(db.prepare("SELECT 1 FROM audit_logs WHERE action='PAYMENT_RECEIVED'").get());
  assert.ok(db.prepare("SELECT 1 FROM audit_logs WHERE action='RETURN_PROCESSED'").get());
});

test('bulk preview validates SKU, numeric prices and commits only a clean CSV-shaped sheet', async (t) => {
  const db = testStore(t);
  const api = createApi(db, createLogger('error'));
  api.listen(0, '0.0.0.0');
  await once(api, 'listening');
  const a = api.address();
  assert.ok(a && typeof a !== 'string');
  t.after(async () => {
    const c = once(api, 'close');
    api.close();
    await c;
  });
  const b = `http://127.0.0.1:${a.port}`;
  const pwd = secret();
  const { initialiseAdmin } = await import('../src/auth/users.js');
  await initialiseAdmin(db, 'Mart', { username: 'owner', displayName: 'Owner', password: pwd });
  const login = await fetch(b + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'owner', password: pwd }),
  });
  const token = (await login.json()).token;
  const rows = [
    {
      sku: 'RICE-1',
      kind: 'MART',
      name: 'Rice 1kg',
      category: 'Grains',
      unit: 'bag',
      retailPriceMinor: 1500,
      wholesalePriceMinor: 1250,
      reorderLevel: 8,
    },
  ];
  const preview = await fetch(b + '/api/products/import/preview', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ rows }),
  });
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).valid, true);
  const uploaded = await fetch(b + '/api/products/import', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ rows }),
  });
  assert.equal(uploaded.status, 201);
  assert.equal(db.prepare('SELECT count(*) n FROM products').get()?.n, 1);
  const dupe = await fetch(b + '/api/products/import/preview', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ rows }),
  });
  assert.equal((await dupe.json()).valid, false);
  const encoded = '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';
  const excel = await fetch(b + '/api/products/import/preview', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ fileName: 'goods.xlsx', base64: encoded }),
  });
  assert.equal(excel.status, 200);
  const excelData = await excel.json();
  assert.equal(excelData.valid, true);
  assert.equal(excelData.rows[0].retailPriceMinor, 2500);
  const csv = Buffer.from(
    'sku,kind,name,category,unit,retail_price_minor,wholesale_price_minor,reorder_level\nRICE-3,MART,Rice 3kg,Grains,bag,3000,2500,5',
  ).toString('base64');
  const csvPreview = await fetch(b + '/api/products/import/preview', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ fileName: 'goods.csv', base64: csv }),
  });
  assert.equal((await csvPreview.json()).valid, true);
});
