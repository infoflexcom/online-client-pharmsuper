import type { DatabaseSync } from 'node:sqlite';
import { AppError } from '../errors.js';
import { audit } from '../auth/audit.js';
import { transaction } from './connection.js';

const validDate = (value: unknown): value is string => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
function range(from: unknown, to: unknown) {
  if (!validDate(from) || !validDate(to) || from > to ||
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 > 3660) {
    throw new AppError('INVALID_REPORT');
  }
  return { from, to };
}
const number = (value: unknown) => Number(value ?? 0);

function dailyAudit(db: DatabaseSync, day: string) {
  return db.prepare(`SELECT a.business_date AS businessDate,a.audited_at AS auditedAt,
    a.counted_cash_minor AS countedCashMinor,a.note,u.display_name AS auditedBy
    FROM daily_audits a JOIN users u ON u.id=a.audited_by WHERE a.business_date=?`).get(day) ?? null;
}
function daySummary(db: DatabaseSync, day: string) {
  const sales = db.prepare(`SELECT COALESCE(SUM(inv.total_minor),0) salesMinor,
    COALESCE(SUM(inv.subtotal_minor),0) subtotalMinor,COALESCE(SUM(inv.discount_minor),0) discountsMinor,
    COALESCE(SUM(inv.tax_minor),0) taxMinor,
    COALESCE(SUM(CASE WHEN o.price_type='RETAIL' THEN inv.total_minor ELSE 0 END),0) retailSalesMinor,
    COALESCE(SUM(CASE WHEN o.price_type='WHOLESALE' THEN inv.total_minor ELSE 0 END),0) wholesaleSalesMinor
    FROM invoices inv JOIN orders o ON o.id=inv.order_id WHERE inv.status='PAID' AND date(inv.issued_at)=?`).get(day) as Record<string, unknown>;
  const returns = db.prepare(`SELECT COALESCE(SUM(refund_minor),0) returnsMinor FROM returns WHERE date(returned_at)=?`).get(day) as Record<string, unknown>;
  const cashIn = db.prepare(`SELECT COALESCE(SUM(p.amount_minor),0) amount FROM payments p JOIN invoices i ON i.id=p.invoice_id WHERE p.method='CASH' AND date(p.received_at)=?`).get(day) as Record<string, unknown>;
  const cashOut = db.prepare(`SELECT COALESCE(SUM(refund_minor),0) amount FROM returns WHERE refund_method='CASH' AND date(returned_at)=?`).get(day) as Record<string, unknown>;
  const methods = db.prepare(`SELECT p.method,COALESCE(SUM(p.amount_minor),0) amountMinor FROM payments p
    JOIN invoices i ON i.id=p.invoice_id WHERE date(p.received_at)=? GROUP BY p.method ORDER BY p.method`).all(day) as any[];
  const refundMethods = db.prepare(`SELECT refund_method AS method,COALESCE(SUM(refund_minor),0) amountMinor FROM returns
    WHERE date(returned_at)=? GROUP BY refund_method ORDER BY refund_method`).all(day) as any[];
  const audited = dailyAudit(db, day) as any;
  const cashExpectedMinor = number(cashIn.amount) - number(cashOut.amount);
  const salesMinor = number(sales.salesMinor);
  const returnsMinor = number(returns.returnsMinor);
  return {
    date: day, salesMinor, subtotalMinor: number(sales.subtotalMinor),
    retailSalesMinor: number(sales.retailSalesMinor), wholesaleSalesMinor: number(sales.wholesaleSalesMinor),
    discountsMinor: number(sales.discountsMinor), taxMinor: number(sales.taxMinor), returnsMinor,
    netTotalMinor: salesMinor - returnsMinor, cashExpectedMinor,
    countedCashMinor: audited ? number(audited.countedCashMinor) : null,
    cashVarianceMinor: audited ? number(audited.countedCashMinor) - cashExpectedMinor : null,
    paymentMethods: methods.map((x) => ({ method: x.method, amountMinor: number(x.amountMinor) })),
    refundMethods: refundMethods.map((x) => ({ method: x.method, amountMinor: number(x.amountMinor) })),
    audited,
  };
}

export function dailyAccountReport(db: DatabaseSync, start: unknown, end: unknown) {
  const { from, to } = range(start, end);
  const byDay: ReturnType<typeof daySummary>[] = [];
  for (let time = Date.parse(`${from}T00:00:00Z`); time <= Date.parse(`${to}T00:00:00Z`); time += 86400000) {
    byDay.push(daySummary(db, new Date(time).toISOString().slice(0, 10)));
  }
  const periods = db.prepare(`SELECT inv.issued_by AS userId,u.display_name AS cashier,
    COALESCE(SUM(inv.total_minor),0) salesMinor,COALESCE(SUM(inv.discount_minor),0) discountsMinor,
    COALESCE(SUM(inv.tax_minor),0) taxMinor FROM invoices inv JOIN users u ON u.id=inv.issued_by
    WHERE inv.status='PAID' AND date(inv.issued_at) BETWEEN ? AND ? GROUP BY inv.issued_by`).all(from, to) as any[];
  const refunds = db.prepare(`SELECT r.processed_by AS userId,u.display_name AS cashier,
    COALESCE(SUM(r.refund_minor),0) returnsMinor FROM returns r JOIN users u ON u.id=r.processed_by
    WHERE date(r.returned_at) BETWEEN ? AND ? GROUP BY r.processed_by`).all(from, to) as any[];
  const cashierMap = new Map<string, any>();
  for (const row of periods) {
    const key = String(row.userId);
    cashierMap.set(key, { userId: number(row.userId), cashier: row.cashier,
      salesMinor: number(row.salesMinor), discountsMinor: number(row.discountsMinor), taxMinor: number(row.taxMinor), returnsMinor: 0 });
  }
  for (const row of refunds) {
    const key = String(row.userId);
    const existing = cashierMap.get(key) ?? { userId: number(row.userId), cashier: row.cashier,
      salesMinor: 0, discountsMinor: 0, taxMinor: 0, returnsMinor: 0 };
    existing.returnsMinor += number(row.returnsMinor);
    cashierMap.set(key, existing);
  }
  const combined = byDay.reduce((sum, day) => ({
    salesMinor: sum.salesMinor + day.salesMinor, subtotalMinor: sum.subtotalMinor + day.subtotalMinor,
    retailSalesMinor: sum.retailSalesMinor + day.retailSalesMinor, wholesaleSalesMinor: sum.wholesaleSalesMinor + day.wholesaleSalesMinor,
    returnsMinor: sum.returnsMinor + day.returnsMinor, discountsMinor: sum.discountsMinor + day.discountsMinor,
    taxMinor: sum.taxMinor + day.taxMinor, netTotalMinor: sum.netTotalMinor + day.netTotalMinor,
    cashExpectedMinor: sum.cashExpectedMinor + day.cashExpectedMinor,
    countedCashMinor: sum.countedCashMinor + (day.countedCashMinor ?? 0),
  }), { salesMinor: 0, subtotalMinor: 0, retailSalesMinor: 0, wholesaleSalesMinor: 0, returnsMinor: 0,
    discountsMinor: 0, taxMinor: 0, netTotalMinor: 0, cashExpectedMinor: 0, countedCashMinor: 0 });
  const payments = db.prepare(`SELECT p.method,COALESCE(SUM(p.amount_minor),0) amountMinor FROM payments p JOIN invoices i ON i.id=p.invoice_id
    WHERE i.status='PAID' AND date(p.received_at) BETWEEN ? AND ? GROUP BY p.method ORDER BY p.method`).all(from, to) as any[];
  const refundsByMethod = db.prepare(`SELECT refund_method AS method,COALESCE(SUM(refund_minor),0) amountMinor FROM returns
    WHERE date(returned_at) BETWEEN ? AND ? GROUP BY refund_method ORDER BY refund_method`).all(from, to) as any[];
  const audits = db.prepare(`SELECT COUNT(*) count FROM daily_audits WHERE business_date BETWEEN ? AND ?`).get(from, to) as any;
  return {
    from, to, ...combined,
    countedCashMinor: number(audits.count) ? combined.countedCashMinor : null,
    cashVarianceMinor: number(audits.count) ? combined.countedCashMinor - combined.cashExpectedMinor : null,
    paymentMethods: payments.map((x) => ({ method: x.method, amountMinor: number(x.amountMinor) })),
    refundMethods: refundsByMethod.map((x) => ({ method: x.method, amountMinor: number(x.amountMinor) })),
    perCashier: [...cashierMap.values()].sort((a, b) => a.cashier.localeCompare(b.cashier)),
    byDay,
  };
}

export function auditDailyAccount(db: DatabaseSync, input: unknown, actor: number) {
  const v = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  if (!validDate(v.date) || typeof v.countedCashMinor !== 'number' || !Number.isSafeInteger(v.countedCashMinor) ||
      v.countedCashMinor < 0 || (v.note !== undefined && (typeof v.note !== 'string' || v.note.length > 300))) {
    throw new AppError('INVALID_REPORT');
  }
  const date = v.date as string;
  const countedCashMinor = v.countedCashMinor as number;
  const note = typeof v.note === 'string' ? v.note.trim() : '';
  return transaction(db, () => {
    if (db.prepare('SELECT 1 FROM daily_audits WHERE business_date=?').get(date)) throw new AppError('DAY_ALREADY_AUDITED');
    db.prepare('INSERT INTO daily_audits(business_date,audited_by,counted_cash_minor,note) VALUES(?,?,?,?)')
      .run(date, actor, countedCashMinor, note);
    audit(db, 'DAILY_ACCOUNT_AUDITED', actor, date);
    return dailyAudit(db, date);
  });
}

export function inventoryReport(db: DatabaseSync, start: unknown, end: unknown) {
  const { from, to } = range(start, end);
  const valuation = db.prepare(`SELECT p.id,p.sku,p.name,p.kind,p.unit,COALESCE(SUM(s.quantity),0) quantity,
    COALESCE(SUM(CASE WHEN p.kind='PHARM' THEN s.quantity*COALESCE(b.cost_minor,0)
      ELSE s.quantity*COALESCE((SELECT SUM(pi.line_total_minor)/SUM(pi.quantity) FROM purchase_items pi WHERE pi.product_id=p.id),0) END),0) valueMinor,
    COALESCE(SUM(CASE WHEN s.quantity<>0 AND p.kind='PHARM' AND b.cost_minor IS NULL THEN s.quantity
      WHEN s.quantity<>0 AND p.kind='MART' AND NOT EXISTS(SELECT 1 FROM purchase_items pi WHERE pi.product_id=p.id) THEN s.quantity ELSE 0 END),0) uncostedQuantity
    FROM products p LEFT JOIN stock_on_hand s ON s.product_id=p.id LEFT JOIN product_batches b ON b.id=s.batch_id
    WHERE p.is_active=1 GROUP BY p.id ORDER BY p.name COLLATE NOCASE`).all();
  const topSellers = db.prepare(`SELECT p.id,p.sku,p.name,COALESCE(SUM(oi.quantity),0) quantitySold,
    COALESCE(SUM(oi.line_total_minor),0) grossSalesMinor,
    COALESCE((SELECT SUM(ri.quantity) FROM return_items ri JOIN returns r ON r.id=ri.return_id
      WHERE ri.order_item_id IN (SELECT id FROM order_items WHERE product_id=p.id)
        AND date(r.returned_at) BETWEEN ? AND ?),0) returnedQuantity
    FROM order_items oi JOIN products p ON p.id=oi.product_id JOIN orders o ON o.id=oi.order_id
      JOIN invoices inv ON inv.order_id=o.id AND inv.status='PAID'
    WHERE date(inv.issued_at) BETWEEN ? AND ? GROUP BY p.id ORDER BY quantitySold DESC,grossSalesMinor DESC LIMIT 20`).all(from, to, from, to);
  const alerts = db.prepare(`SELECT p.id,p.sku,p.name,p.reorder_level AS reorderLevel,
    COALESCE(SUM(CASE WHEN p.kind<>'PHARM' OR b.expiry_date>=date('now') THEN s.quantity ELSE 0 END),0) quantity
    FROM products p LEFT JOIN stock_on_hand s ON s.product_id=p.id LEFT JOIN product_batches b ON b.id=s.batch_id
    WHERE p.is_active=1 GROUP BY p.id
    HAVING COALESCE(SUM(CASE WHEN p.kind<>'PHARM' OR b.expiry_date>=date('now') THEN s.quantity ELSE 0 END),0)<=p.reorder_level ORDER BY p.name`).all();
  const expiry = db.prepare(`SELECT p.id,p.sku,p.name,b.batch_no AS batchNo,b.expiry_date AS expiryDate,s.quantity
    FROM products p JOIN stock_on_hand s ON s.product_id=p.id JOIN product_batches b ON b.id=s.batch_id
    WHERE s.quantity>0 AND b.expiry_date<=date('now','+90 days') ORDER BY b.expiry_date`).all();
  return { from, to, valuation, topSellers, lowStock: alerts, expiry };
}
