import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import type { ReceiptDocument } from '../../shared/src/contracts.js';
import { renderReceiptHtml } from '../../shared/src/receipt.js';
import { initialiseAdmin } from '../src/auth/users.js';
import { createApi } from '../src/http/api.js';
import { createLogger } from '../src/logger.js';
import { testStore } from './fixtures.js';

const labels = {
  duplicate: 'DUPLICATE', invoice: 'Invoice', date: 'Date/time', cashier: 'Cashier', item: 'Item',
  quantity: 'Qty', unitPrice: 'Unit price', subtotal: 'Subtotal', discount: 'Discount', tax: 'Tax',
  total: 'Total', amountPaid: 'Amount paid', change: 'Change', taxNumber: 'Tax number',
};

test('receipt renderer formats different store names and currencies and marks duplicate copies', () => {
  const base: ReceiptDocument = {
    settings: { storeName: 'Amina Pharmacy', address: '12 Market Road', phone: '+234 800 000 0000',
      taxNumber: 'TIN-004', footer: 'Thank you', taxRateBps: 750, currencyCode: 'NGN', minorDigits: 2 },
    invoiceNumber: 'INV-001', dateTime: '2026-12-11 09:30', cashier: 'Ada',
    items: [{ name: 'Pain relief', quantity: 2, unitPriceMinor: 12345, lineTotalMinor: 24690 }],
    subtotalMinor: 24690, discountMinor: 100, taxMinor: 1844, totalMinor: 26434,
    amountPaidMinor: 26434, changeMinor: 0, duplicate: false,
  };
  const ngn = renderReceiptHtml(base, '58mm', labels);
  assert.match(ngn, /Amina Pharmacy/);
  assert.match(ngn, /₦/);
  assert.match(ngn, /receipt--58/);
  assert.match(ngn, /TIN-004/);
  assert.doesNotMatch(ngn, /DUPLICATE/);
  const usd = renderReceiptHtml({ ...base, settings: { ...base.settings, storeName: 'Corner Mart', currencyCode: 'USD' }, duplicate: true }, 'A4', labels);
  assert.match(usd, /Corner Mart/);
  assert.match(usd, /\$/);
  assert.match(usd, /DUPLICATE/);
  assert.match(usd, /receipt--a4/);
  const escaped = renderReceiptHtml({ ...base, settings: { ...base.settings, storeName: '<script>alert(1)</script>' } }, '80mm', labels);
  assert.doesNotMatch(escaped, /<script>/);
  assert.match(escaped, /&lt;script&gt;/);
});

test('receipt settings, configured tax and invoice business details are snapshot for reprints', async (t) => {
  const db = testStore(t);
  const api = createApi(db, createLogger('error'));
  api.listen(0, '0.0.0.0');
  await once(api, 'listening');
  const addr = api.address();
  assert.ok(addr && typeof addr !== 'string');
  t.after(async () => { const closed = once(api, 'close'); api.close(); await closed; });
  const base = `http://127.0.0.1:${addr.port}`;
  const req = async (method: string, path: string, token?: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, json: r.status === 204 ? null : await r.json() as any };
  };
  const password = randomBytes(24).toString('base64url');
  await initialiseAdmin(db, 'Setup Store', { username: 'owner', displayName: 'Owner', password });
  const token = (await req('POST', '/api/auth/login', undefined, { username: 'owner', password })).json.token as string;
  const config = { storeName: 'Amina Pharmacy', address: '12 Market Road', phone: '+2348000000000', taxNumber: 'TIN-004', footer: 'Thank you for shopping', taxRateBps: 750 };
  assert.equal((await req('PUT', '/api/settings/receipt', token, config)).status, 200);
  const product = await req('POST', '/api/products', token, { product: { sku: 'R-1', name: 'Item One', category: 'General', unit: 'each', kind: 'MART' }, retailPriceMinor: 1000, wholesalePriceMinor: 900, reorderLevel: 0 });
  assert.equal(product.status, 201);
  assert.equal((await req('POST', '/api/purchases', token, { supplierName: 'Supplier', items: [{ productId: product.json.id, quantity: 2, unitCostMinor: 500 }] })).status, 201);
  const order = await req('POST', '/api/orders', token, { clientKey: 'receipt-test-key', priceType: 'RETAIL', items: [{ productId: product.json.id, quantity: 1 }] });
  const pending = await req('GET', '/api/orders/pending', token);
  assert.equal(pending.json.orders[0].taxMinor, 75);
  assert.equal(pending.json.orders[0].totalMinor, 1075);
  const finalized = await req('POST', `/api/orders/${order.json.id}/finalize`, token, { payments: [{ method: 'CASH', amountMinor: 1075 }] });
  assert.equal(finalized.status, 201);
  const invoice = await req('GET', `/api/invoices/${finalized.json.invoiceId}`, token);
  assert.equal(invoice.json.totalMinor, 1075);
  assert.equal(invoice.json.taxMinor, 75);
  assert.equal(invoice.json.amountPaidMinor, 1075);
  assert.equal(invoice.json.changeMinor, 0);
  assert.equal(invoice.json.settings.storeName, 'Amina Pharmacy');
  assert.equal(invoice.json.settings.currencyCode, 'NGN');
  assert.equal(invoice.json.cashier, 'Owner');
  const returned = await req('POST', '/api/returns', token, { invoiceId: finalized.json.invoiceId,
    items: [{ orderItemId: invoice.json.items[0].id, quantity: 1, restock: true }], reasonCode: 'OTHER', refundMethod: 'CASH' });
  assert.equal(returned.json.refundMinor, 1075);
  const date = new Date().toISOString().slice(0, 10);
  const summary = await req('GET', `/api/reports/summary?from=${date}&to=${date}`, token);
  assert.equal(summary.json.salesMinor, invoice.json.totalMinor);
  assert.equal(summary.json.returnsMinor, returned.json.refundMinor);
  assert.equal(summary.json.netTotalMinor, 0);
  assert.equal(summary.json.taxMinor, 75);
  assert.equal(summary.json.cashExpectedMinor, 0);
  assert.equal(summary.json.perCashier[0].cashier, 'Owner');
  const stockReport = await req('GET', `/api/reports/inventory?from=${date}&to=${date}`, token);
  assert.equal(stockReport.json.valuation[0].valueMinor, 1000);
  assert.equal(stockReport.json.topSellers[0].returnedQuantity, 1);
  assert.equal((await req('POST', '/api/reports/audit', token, { date, countedCashMinor: 0, note: 'balanced' })).status, 201);
  assert.equal((await req('POST', '/api/reports/audit', token, { date, countedCashMinor: 0 })).status, 409);
  const audited = await req('GET', `/api/reports/audit?date=${date}`, token);
  assert.equal(audited.json.audited.countedCashMinor, 0);
  assert.equal(audited.json.cashVarianceMinor, 0);
  await req('PUT', '/api/settings/receipt', token, { ...config, storeName: 'Changed Later' });
  const reprinted = await req('GET', `/api/invoices/${finalized.json.invoiceId}`, token);
  assert.equal(reprinted.json.settings.storeName, 'Amina Pharmacy');
});
