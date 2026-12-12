import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ProductInput } from '../../../shared/src/contracts.js';
import strings from '../../../shared/resources/en.json' with { type: 'json' };
import { transaction } from './connection.js';
import { createProduct, setPrice, updateProduct } from './products.js';
import { AppError } from '../errors.js';
import { audit } from '../auth/audit.js';
import { readSettings, receiptSettings } from './settings.js';

const safeInt = (value: unknown, min = 0) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const obj = (value: unknown): Record<string, any> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {};
const validDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(new Date(`${value}T00:00:00.000Z`).getTime()) &&
  new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
function productInput(value: unknown): ProductInput {
  const v = obj(value);
  if (
    typeof v.sku !== 'string' || !v.sku.trim() || v.sku.trim().length > 80 ||
    typeof v.name !== 'string' || !v.name.trim() || v.name.trim().length > 160 ||
    typeof v.category !== 'string' || !v.category.trim() || v.category.trim().length > 100 ||
    typeof v.unit !== 'string' || !v.unit.trim() || v.unit.trim().length > 40 ||
    (v.kind !== 'PHARM' && v.kind !== 'MART') ||
    (v.barcode !== undefined && v.barcode !== null && typeof v.barcode !== 'string') ||
    (typeof v.barcode === 'string' && v.barcode.trim().length > 80) ||
    (v.weightG !== undefined && v.weightG !== null && !safeInt(v.weightG, 1)) ||
    (v.volumeMl !== undefined && v.volumeMl !== null && !safeInt(v.volumeMl, 1)) ||
    (v.prescriptionOnly !== undefined && typeof v.prescriptionOnly !== 'boolean')
  ) throw new AppError('INVALID_PRODUCT');
  return {
    sku: v.sku.trim(), name: v.name.trim(), category: v.category.trim(), unit: v.unit.trim(), kind: v.kind,
    ...(typeof v.barcode === 'string' ? { barcode: v.barcode.trim() || null } : {}),
    ...(typeof v.drugCategory === 'string' && v.drugCategory.trim() ? { drugCategory: v.drugCategory.trim() } : {}),
    ...(typeof v.dosageForm === 'string' && v.dosageForm.trim() ? { dosageForm: v.dosageForm.trim() } : {}),
    ...(typeof v.prescriptionOnly === 'boolean' ? { prescriptionOnly: v.prescriptionOnly } : {}),
    ...(safeInt(v.weightG, 1) ? { weightG: v.weightG } : {}),
    ...(safeInt(v.volumeMl, 1) ? { volumeMl: v.volumeMl } : {}),
  };
}
export function searchProducts(db: DatabaseSync, query: string, mode: 'RETAIL' | 'WHOLESALE') {
  const value = query.trim().slice(0, 80);
  const select = db.prepare(`SELECT p.id,p.sku,p.name,p.kind,p.category,p.unit,p.barcode,p.drug_category AS drugCategory,p.dosage_form AS dosageForm,p.prescription_only AS prescriptionOnly,p.weight_g AS weightG,p.volume_ml AS volumeMl,p.reorder_level AS reorderLevel,
    COALESCE(pr.unit_price_minor,0) AS unitPriceMinor, (SELECT retail.unit_price_minor FROM price_lists retail WHERE retail.product_id=p.id AND retail.price_type='RETAIL') AS retailPriceMinor,(SELECT wholesale.unit_price_minor FROM price_lists wholesale WHERE wholesale.product_id=p.id AND wholesale.price_type='WHOLESALE') AS wholesalePriceMinor,
    COALESCE((SELECT SUM(sb.quantity) FROM stock_on_hand sb LEFT JOIN product_batches b2 ON b2.id=sb.batch_id WHERE sb.product_id=p.id AND (p.kind<>'PHARM' OR b2.expiry_date>=date('now'))),0) AS quantity,
    (SELECT b.expiry_date FROM product_batches b JOIN stock_on_hand sb ON sb.product_id=b.product_id AND sb.batch_id=b.id
     WHERE b.product_id=p.id AND sb.quantity>0 ORDER BY b.expiry_date LIMIT 1) AS nextExpiry
    FROM products p LEFT JOIN price_lists pr ON pr.product_id=p.id AND pr.price_type=?
    WHERE p.is_active=1 AND (p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?) ORDER BY p.name COLLATE NOCASE LIMIT 100`);
  const normalized = value.replace(/[\\%_]/g, '');
  const prefix = `${normalized}%`;
  const results = select.all(mode, prefix, prefix, prefix);
  // Retain find-in-the-middle behavior for uncommon searches, but keep the
  // frequent starts-with path index-friendly on large catalogs.
  if (results.length || !value) return results;
  const contains = `%${normalized}%`;
  return select.all(mode, contains, contains, contains);
}
export function stockSummary(db: DatabaseSync) {
  return db
    .prepare(
      `SELECT p.id,p.sku,p.name,p.kind,p.unit,p.reorder_level AS reorderLevel,COALESCE(SUM(s.quantity),0) quantity,
    MIN(CASE WHEN s.quantity>0 THEN b.expiry_date END) nextExpiry,
    (SELECT json_group_array(json_object('id',bs.batch_id,'batchNo',pb.batch_no,'expiryDate',pb.expiry_date,'quantity',bs.quantity))
     FROM stock_on_hand bs JOIN product_batches pb ON pb.id=bs.batch_id WHERE bs.product_id=p.id AND bs.quantity<>0) batches
    FROM products p LEFT JOIN stock_on_hand s ON s.product_id=p.id LEFT JOIN product_batches b ON b.id=s.batch_id
    WHERE p.is_active=1 GROUP BY p.id ORDER BY p.name COLLATE NOCASE`,
    )
    .all();
}
export function saveProduct(db: DatabaseSync, input: unknown, actor: number, id?: number) {
  const v = obj(input),
    p = productInput(v.product);
  if (!safeInt(v.reorderLevel) || !safeInt(v.retailPriceMinor) || !safeInt(v.wholesalePriceMinor))
    throw new AppError('INVALID_PRODUCT');
  return transaction(db, () => {
    const conflict = db
      .prepare(
        `SELECT 1 FROM products WHERE (sku=? COLLATE NOCASE OR (? IS NOT NULL AND barcode=?)) AND id<>?`,
      )
      .get(p.sku.trim(), p.barcode ?? null, p.barcode ?? null, id ?? 0);
    if (conflict) throw new AppError('PRODUCT_CONFLICT');
    const productId = id ?? createProduct(db, p);
    if (id && !updateProduct(db, id, p)) throw new AppError('NOT_FOUND');
    db.prepare('UPDATE products SET reorder_level=? WHERE id=?').run(v.reorderLevel, productId);
    setPrice(db, productId, 'RETAIL', v.retailPriceMinor);
    setPrice(db, productId, 'WHOLESALE', v.wholesalePriceMinor);
    audit(db, id ? 'PRODUCT_UPDATED' : 'PRODUCT_CREATED', actor, productId);
    return { id: productId };
  });
}
export function setStock(db: DatabaseSync, input: unknown, actor: number) {
  const v = obj(input);
  if (
    !safeInt(v.productId, 1) ||
    !Number.isSafeInteger(v.quantityDelta) ||
    v.quantityDelta === 0 ||
    (v.batchId !== undefined && v.batchId !== null && !safeInt(v.batchId, 1))
  )
    throw new AppError('INVALID_QUANTITY');
  return transaction(db, () => {
    const product = db.prepare('SELECT kind FROM products WHERE id=?').get(v.productId) as
      | { kind: string }
      | undefined;
    if (!product) throw new AppError('NOT_FOUND');
    if (product.kind === 'PHARM' && v.batchId == null) throw new AppError('INVALID_PRODUCT');
    if (
      v.batchId !== undefined &&
      v.batchId !== null &&
      !db.prepare('SELECT 1 FROM product_batches WHERE id=? AND product_id=?').get(v.batchId, v.productId)
    )
      throw new AppError('INVALID_PRODUCT');
    const current = db
      .prepare(
        'SELECT COALESCE(SUM(quantity_delta),0) quantity FROM stock_movements WHERE product_id=? AND batch_id IS ?',
      )
      .get(v.productId, v.batchId ?? null) as { quantity: number };
    if (Number(current.quantity) + v.quantityDelta < 0) throw new AppError('INSUFFICIENT_STOCK');
    db.prepare(
      `INSERT INTO stock_movements(product_id,batch_id,movement_type,quantity_delta,created_by) VALUES(?,?,'ADJUSTMENT',?,?)`,
    ).run(v.productId, v.batchId ?? null, v.quantityDelta, actor);
    audit(db, 'STOCK_ADJUSTED', actor, v.productId);
  });
}
const serial = (prefix: string) =>
  `${prefix}-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomBytes(4).toString('hex').toUpperCase()}`;
function normalizeOrder(v: Record<string, any>) {
  const key = typeof v.clientKey === 'string' && /^[\w-]{16,80}$/.test(v.clientKey) ? v.clientKey : '';
  if (
    !key ||
    (v.priceType !== 'RETAIL' && v.priceType !== 'WHOLESALE') ||
    !Array.isArray(v.items) ||
    v.items.length < 1 ||
    v.items.length > 200
  )
    throw new AppError('INVALID_ORDER');
  const items = v.items.map((x) => {
    const i = obj(x);
    if (!safeInt(i.productId, 1) || !safeInt(i.quantity, 1)) throw new AppError('INVALID_QUANTITY');
    return { productId: i.productId as number, quantity: i.quantity as number };
  });
  const discount = v.discountMinor ?? 0;
  if (!safeInt(discount)) throw new AppError('INVALID_DISCOUNT');
  return { key, priceType: v.priceType as 'RETAIL' | 'WHOLESALE', items, discount: discount as number };
}
export function saveOrder(db: DatabaseSync, input: unknown, actor: number, canDiscount: boolean) {
  const order = normalizeOrder(obj(input));
  const fingerprint = createHash('sha256').update(JSON.stringify(order)).digest('hex');
  return transaction(db, () => {
    const prior = db
      .prepare('SELECT id,order_number,status FROM orders WHERE client_key=?')
      .get(order.key) as { id: number; order_number: string; status: string } | undefined;
    if (prior) {
      const existing = db
        .prepare('SELECT request_hash FROM order_requests WHERE order_id=?')
        .get(prior.id) as { request_hash: string };
      if (existing.request_hash !== fingerprint) throw new AppError('DUPLICATE_REQUEST');
      return { id: prior.id, orderNumber: prior.order_number, status: prior.status, replayed: true };
    }
    if (order.discount && !canDiscount) throw new AppError('INVALID_DISCOUNT');
    const orderNumber = serial('ORD');
    const result = db
      .prepare(
        `INSERT INTO orders(order_number,price_type,status,created_by,client_key,discount_minor) VALUES(?,?,'PENDING',?,?,?)`,
      )
      .run(orderNumber, order.priceType, actor, order.key, order.discount);
    const id = Number(result.lastInsertRowid);
    let subtotal = 0;
    for (const item of order.items) {
      const row = db
        .prepare(
          `SELECT p.kind,pr.unit_price_minor price FROM products p JOIN price_lists pr ON pr.product_id=p.id AND pr.price_type=? WHERE p.id=? AND p.is_active=1`,
        )
        .get(order.priceType, item.productId) as { kind: string; price: number } | undefined;
      if (!row) throw new AppError('INVALID_ORDER');
      const unit = Number(row.price);
      if (
        !Number.isSafeInteger(unit) ||
        item.quantity > Math.floor(Number.MAX_SAFE_INTEGER / Math.max(1, unit))
      )
        throw new AppError('INVALID_ORDER');
      subtotal += unit * item.quantity;
      if (!Number.isSafeInteger(subtotal)) throw new AppError('INVALID_ORDER');
      db.prepare(
        'INSERT INTO order_items(order_id,product_id,quantity,unit_price_minor) VALUES(?,?,?,?)',
      ).run(id, item.productId, item.quantity, unit);
    }
    if (order.discount >= subtotal) throw new AppError('INVALID_DISCOUNT');
    db.prepare('INSERT INTO order_requests(order_id,request_hash) VALUES(?,?)').run(id, fingerprint);
    audit(db, 'ORDER_SAVED', actor, id);
    return {
      id,
      orderNumber,
      status: 'PENDING',
      replayed: false,
      subtotalMinor: subtotal,
      totalMinor: subtotal - order.discount,
    };
  });
}
export function pendingOrders(db: DatabaseSync) {
  const rows = db.prepare(`SELECT o.id,o.order_number AS orderNumber,o.price_type AS priceType,o.discount_minor AS discountMinor,u.display_name AS createdBy,
 COALESCE(SUM(i.line_total_minor),0) subtotalMinor,(SELECT tax_rate_bps FROM store_settings WHERE id=1) taxRateBps
 FROM orders o JOIN users u ON u.id=o.created_by JOIN order_items i ON i.order_id=o.id WHERE o.status='PENDING' GROUP BY o.id ORDER BY o.created_at`).all() as any[];
  return rows.map((row) => {
    const taxable = Number(row.subtotalMinor) - Number(row.discountMinor);
    const taxMinor = Number((BigInt(taxable) * BigInt(row.taxRateBps) + 5000n) / 10000n);
    return { ...row, taxMinor, totalMinor: taxable + taxMinor };
  });
}
export function finalizeOrder(db: DatabaseSync, id: number, input: unknown, actor: number) {
  const v = obj(input);
  if (!Array.isArray(v.payments) || !v.payments.length || v.payments.length > 4)
    throw new AppError('INVALID_PAYMENT');
  const methods = ['CASH', 'CARD', 'TRANSFER', 'MOBILE'];
  const pays = v.payments.map((x) => {
    const p = obj(x);
    if (!methods.includes(String(p.method)) || !safeInt(p.amountMinor, 1))
      throw new AppError('INVALID_PAYMENT');
    return {
      method: p.method as string,
      amount: p.amountMinor as number,
      reference: typeof p.reference === 'string' ? p.reference.slice(0, 80) : null,
    };
  });
  return transaction(db, () => {
    const o = db
      .prepare(
        `SELECT o.order_number,o.price_type,o.discount_minor,COALESCE(SUM(i.line_total_minor),0) subtotal,(SELECT tax_rate_bps FROM store_settings WHERE id=1) taxRateBps FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.id=? AND o.status='PENDING' GROUP BY o.id`,
      )
      .get(id) as
      | { order_number: string; price_type: string; discount_minor: number; subtotal: number; taxRateBps: number }
      | undefined;
    if (!o) throw new AppError('INVALID_ORDER');
    const taxable = Number(o.subtotal) - o.discount_minor;
    const taxMinor = Number((BigInt(taxable) * BigInt(o.taxRateBps) + 5000n) / 10000n);
    const total = taxable + taxMinor;
    if (!Number.isSafeInteger(total)) throw new AppError('INVALID_PAYMENT');
    const paymentTotal = pays.reduce((a, p) => a + p.amount, 0);
    if (!Number.isSafeInteger(paymentTotal) || paymentTotal !== total) throw new AppError('INVALID_PAYMENT');
    const items = db.prepare('SELECT id,product_id,quantity FROM order_items WHERE order_id=?').all(id) as {
      id: number;
      product_id: number;
      quantity: number;
    }[];
    for (const item of items) {
      const product = db.prepare('SELECT kind FROM products WHERE id=?').get(item.product_id) as {
        kind: string;
      };
      if (product.kind === 'PHARM') {
        let remaining = item.quantity;
        const batches = db
          .prepare(
            `SELECT b.id,s.quantity FROM stock_on_hand s JOIN product_batches b ON b.id=s.batch_id WHERE s.product_id=? AND s.quantity>0 AND b.expiry_date>=date('now') ORDER BY b.expiry_date,b.id`,
          )
          .all(item.product_id) as { id: number; quantity: number }[];
        for (const b of batches) {
          const take = Math.min(remaining, Number(b.quantity));
          if (take) {
            let allocationId = item.id;
            if (remaining === item.quantity) {
              db.prepare('UPDATE order_items SET quantity=?,batch_id=? WHERE id=?').run(take, b.id, item.id);
            } else {
              allocationId = Number(
                db
                  .prepare(
                    'INSERT INTO order_items(order_id,product_id,batch_id,quantity,unit_price_minor) SELECT order_id,product_id,?,?,unit_price_minor FROM order_items WHERE id=?',
                  )
                  .run(b.id, take, item.id).lastInsertRowid,
              );
            }
            db.prepare(
              `INSERT INTO stock_movements(product_id,batch_id,movement_type,quantity_delta,order_item_id,created_by) VALUES(?,?,'SALE',?,?,?)`,
            ).run(item.product_id, b.id, -take, allocationId, actor);
            remaining -= take;
          }
          if (!remaining) break;
        }
        if (remaining) throw new AppError('INSUFFICIENT_STOCK');
      } else {
        const row = db
          .prepare('SELECT COALESCE(SUM(quantity),0) n FROM stock_on_hand WHERE product_id=?')
          .get(item.product_id) as { n: number };
        if (Number(row.n) < item.quantity) throw new AppError('INSUFFICIENT_STOCK');
        db.prepare(
          `INSERT INTO stock_movements(product_id,movement_type,quantity_delta,order_item_id,created_by) VALUES(?,'SALE',?,?,?)`,
        ).run(item.product_id, -item.quantity, item.id, actor);
      }
    }
    const invoiceNumber = serial('INV');
    const receipt = receiptSettings(db);
    const invoice = db
      .prepare(
        `INSERT INTO invoices(invoice_number,order_id,total_minor,status,issued_by,subtotal_minor,discount_minor,tax_minor,
          receipt_store_name,receipt_address,receipt_phone,receipt_tax_number,receipt_footer,receipt_currency_code,receipt_minor_digits,receipt_tax_rate_bps)
         VALUES(?,?,?,'PAID',?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(invoiceNumber, id, total, actor, o.subtotal, o.discount_minor, taxMinor, receipt.storeName,
        receipt.address, receipt.phone, receipt.taxNumber, receipt.footer, receipt.currencyCode, receipt.minorDigits, receipt.taxRateBps);
    for (const p of pays)
      db.prepare(
        'INSERT INTO payments(invoice_id,method,amount_minor,reference,received_by) VALUES(?,?,?,?,?)',
      ).run(invoice.lastInsertRowid, p.method, p.amount, p.reference, actor);
    db.prepare("UPDATE orders SET status='INVOICED' WHERE id=?").run(id);
    audit(db, 'INVOICE_ISSUED', actor, invoiceNumber);
    audit(db, 'PAYMENT_RECEIVED', actor, invoiceNumber);
    return { invoiceId: Number(invoice.lastInsertRowid), invoiceNumber, totalMinor: total, status: 'PAID' };
  });
}
export function receivePurchase(db: DatabaseSync, input: unknown, actor: number) {
  const v = obj(input);
  if (!Array.isArray(v.items) || !v.items.length || v.items.length > 200) throw new AppError('INVALID_ORDER');
  return transaction(db, () => {
    let supplier: number | null = null;
    if (typeof v.supplierName === 'string' && v.supplierName.trim()) {
      const r = db
        .prepare('INSERT INTO suppliers(name,phone) VALUES(?,?)')
        .run(v.supplierName.trim().slice(0, 100), typeof v.phone === 'string' ? v.phone.slice(0, 40) : null);
      supplier = Number(r.lastInsertRowid);
    }
    const n = serial('PUR');
    const purchase = Number(
      db
        .prepare('INSERT INTO purchases(purchase_number,supplier_id,received_by,note) VALUES(?,?,?,?)')
        .run(n, supplier, actor, typeof v.note === 'string' ? v.note.slice(0, 300) : null).lastInsertRowid,
    );
    for (const raw of v.items) {
      const i = obj(raw);
      if (
        !safeInt(i.productId, 1) ||
        !safeInt(i.quantity, 1) ||
        !safeInt(i.unitCostMinor) ||
        BigInt(i.quantity) * BigInt(i.unitCostMinor) > 9007199254740991n
      )
        throw new AppError('INVALID_ORDER');
      const pr = db.prepare('SELECT kind FROM products WHERE id=? AND is_active=1').get(i.productId) as
        | { kind: string }
        | undefined;
      if (!pr) throw new AppError('INVALID_PRODUCT');
      let batch: number | null = null;
      if (pr.kind === 'PHARM') {
        if (typeof i.batchNo !== 'string' || !i.batchNo.trim() || i.batchNo.trim().length > 80 ||
          typeof i.expiryDate !== 'string' || !validDate(i.expiryDate) ||
          i.expiryDate < new Date().toISOString().slice(0, 10)) throw new AppError('INVALID_PRODUCT');
        const batchNo = i.batchNo.trim();
        const existing = db
          .prepare('SELECT id,expiry_date AS expiryDate FROM product_batches WHERE product_id=? AND batch_no=?')
          .get(i.productId, batchNo) as { id: number; expiryDate: string } | undefined;
        if (existing) {
          if (existing.expiryDate !== i.expiryDate) throw new AppError('INVALID_PRODUCT');
          batch = existing.id;
          db.prepare('UPDATE product_batches SET cost_minor=? WHERE id=?').run(i.unitCostMinor, batch);
        } else
          batch = Number(
            db
              .prepare(
                'INSERT INTO product_batches(product_id,batch_no,expiry_date,cost_minor) VALUES(?,?,?,?)',
              )
              .run(i.productId, batchNo, i.expiryDate, i.unitCostMinor).lastInsertRowid,
          );
      }
      const item = Number(
        db
          .prepare(
            'INSERT INTO purchase_items(purchase_id,product_id,batch_id,quantity,unit_cost_minor) VALUES(?,?,?,?,?)',
          )
          .run(purchase, i.productId, batch, i.quantity, i.unitCostMinor).lastInsertRowid,
      );
      db.prepare(
        `INSERT INTO stock_movements(product_id,batch_id,movement_type,quantity_delta,purchase_item_id,created_by) VALUES(?,?,'RECEIPT',?,?,?)`,
      ).run(i.productId, batch, i.quantity, item, actor);
    }
    audit(db, 'PURCHASE_RECEIVED', actor, n);
    return { purchaseNumber: n };
  });
}
export function processReturn(db: DatabaseSync, input: unknown, actor: number) {
  const v = obj(input);
  if (
    !safeInt(v.invoiceId, 1) ||
    !Array.isArray(v.items) ||
    !v.items.length ||
    !['CASH', 'CARD', 'TRANSFER', 'MOBILE'].includes(String(v.refundMethod)) ||
    !['DAMAGED', 'EXPIRED', 'WRONG_ITEM', 'CUSTOMER_CHANGE', 'OTHER'].includes(String(v.reasonCode))
  )
    throw new AppError('INVALID_RETURN');
  return transaction(db, () => {
    const invoice = db
      .prepare("SELECT id,status FROM invoices WHERE id=? AND status='PAID'")
      .get(v.invoiceId) as { id: number } | undefined;
    if (!invoice) throw new AppError('INVALID_RETURN');
    const returnNo = serial('RET');
    let refund = 0;
    const ret = Number(
      db
        .prepare(
          'INSERT INTO returns(return_number,invoice_id,refund_minor,reason,processed_by,reason_code,refund_method) VALUES(?,?,0,?,?,?,?)',
        )
        .run(returnNo, v.invoiceId, String(v.reasonCode), actor, v.reasonCode, v.refundMethod)
        .lastInsertRowid,
    );
    for (const raw of v.items) {
      const i = obj(raw);
      if (!safeInt(i.orderItemId, 1) || !safeInt(i.quantity, 1) || typeof i.restock !== 'boolean')
        throw new AppError('INVALID_RETURN');
      const line = db
        .prepare(
          `SELECT oi.product_id,oi.batch_id,oi.quantity,oi.unit_price_minor,inv.subtotal_minor,inv.discount_minor,inv.tax_minor,COALESCE((SELECT SUM(ri.quantity) FROM return_items ri JOIN returns r ON r.id=ri.return_id WHERE ri.order_item_id=oi.id),0) returned,COALESCE((SELECT SUM(ri.refund_minor) FROM return_items ri JOIN returns r ON r.id=ri.return_id WHERE ri.order_item_id=oi.id),0) alreadyRefunded FROM order_items oi JOIN invoices inv ON inv.order_id=oi.order_id WHERE oi.id=? AND inv.id=?`,
        )
        .get(i.orderItemId, v.invoiceId) as
        | {
            product_id: number;
            batch_id: number | null;
            quantity: number;
            unit_price_minor: number;
            subtotal_minor: number;
            discount_minor: number;
            tax_minor: number;
            returned: number;
            alreadyRefunded: number;
          }
        | undefined;
      if (!line || i.quantity > line.quantity - line.returned) throw new AppError('INVALID_RETURN');
      const grossCumulative = BigInt(line.unit_price_minor) * BigInt(line.returned + i.quantity);
      const netCumulative = Number(
        (grossCumulative * BigInt(line.subtotal_minor - line.discount_minor + line.tax_minor)) / BigInt(line.subtotal_minor),
      );
      const amount = netCumulative - Number(line.alreadyRefunded);
      if (!Number.isSafeInteger(amount) || amount < 0) throw new AppError('INVALID_RETURN');
      refund += amount;
      if (!Number.isSafeInteger(refund)) throw new AppError('INVALID_RETURN');
      const ri = Number(
        db
          .prepare(
            'INSERT INTO return_items(return_id,order_item_id,quantity,refund_minor,restock,batch_id) VALUES(?,?,?,?,?,?)',
          )
          .run(ret, i.orderItemId, i.quantity, amount, i.restock ? 1 : 0, line.batch_id).lastInsertRowid,
      );
      if (i.restock)
        db.prepare(
          `INSERT INTO stock_movements(product_id,batch_id,movement_type,quantity_delta,return_item_id,created_by) VALUES(?,?,'RETURN',?,?,?)`,
        ).run(line.product_id, line.batch_id, i.quantity, ri, actor);
      else {
        db.prepare(
          `INSERT INTO stock_movements(product_id,batch_id,movement_type,quantity_delta,return_item_id,created_by) VALUES(?,?,'RETURN',?,?,?)`,
        ).run(line.product_id, line.batch_id, i.quantity, ri, actor);
        db.prepare(
          `INSERT INTO stock_movements(product_id,batch_id,movement_type,quantity_delta,created_by) VALUES(?,?,'ADJUSTMENT',?,?)`,
        ).run(line.product_id, line.batch_id, -i.quantity, actor);
      }
    }
    db.prepare('UPDATE returns SET refund_minor=? WHERE id=?').run(refund, ret);
    audit(db, 'RETURN_PROCESSED', actor, returnNo);
    return { returnNumber: returnNo, refundMinor: refund };
  });
}

export function parseImportRows(rows: unknown, db: DatabaseSync) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 2000) throw new AppError('INVALID_IMPORT');
  const errors: string[] = [];
  const seen = new Set<string>();
  const seenBarcodes = new Set<string>();
  const edition = readSettings(db).edition;
  const normalized = rows.map((raw, index) => {
    const input = obj(raw),
      r: Record<string, any> = {};
    const aliases: Record<string, string> = {
      retailpriceminor: 'retailPriceMinor',
      wholesalepriceminor: 'wholesalePriceMinor',
      reorderlevel: 'reorderLevel',
      drugcategory: 'drugCategory',
      dosageform: 'dosageForm',
      prescriptiononly: 'prescriptionOnly',
      weightg: 'weightG',
      volumeml: 'volumeMl',
    };
    for (const [key, value] of Object.entries(input)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      r[aliases[normalizedKey] ?? normalizedKey] = value;
    }
    for (const k of ['retailPriceMinor', 'wholesalePriceMinor', 'reorderLevel', 'weightG', 'volumeMl'])
      if (typeof r[k] === 'string' && /^\d+$/.test(r[k].trim())) r[k] = Number(r[k].trim());
    if (typeof r.prescriptionOnly === 'string')
      r.prescriptionOnly = /^(true|1|yes)$/i.test(r.prescriptionOnly.trim());
    let p: ProductInput;
    try {
      p = productInput(r);
    } catch {
      errors.push(strings.importErrors.invalidProduct.replace('{row}', String(index + 2)));
      p = { sku: '', kind: 'MART', name: '', category: '', unit: '' };
    }
    if (!safeInt(r.retailPriceMinor) || !safeInt(r.wholesalePriceMinor) || !safeInt(r.reorderLevel ?? 0) ||
      (r.weightG !== undefined && r.weightG !== '' && !safeInt(r.weightG, 1)) ||
      (r.volumeMl !== undefined && r.volumeMl !== '' && !safeInt(r.volumeMl, 1)))
      errors.push(strings.importErrors.invalidValues.replace('{row}', String(index + 2)));
    if (edition !== 'PHARM_MART' && p.kind !== edition)
      errors.push(strings.importErrors.wrongEdition.replace('{row}', String(index + 2)));
    if (!p.sku.trim() || !p.name.trim() || !p.category.trim() || !p.unit.trim())
      errors.push(strings.importErrors.required.replace('{row}', String(index + 2)));
    const sku = p.sku.toLocaleLowerCase('en');
    if (seen.has(sku)) errors.push(strings.importErrors.duplicateSku.replace('{row}', String(index + 2)));
    seen.add(sku);
    if (db.prepare('SELECT 1 FROM products WHERE sku=? COLLATE NOCASE').get(p.sku))
      errors.push(strings.importErrors.duplicateSku.replace('{row}', String(index + 2)));
    if (p.barcode) {
      const barcode = p.barcode.trim();
      if (seenBarcodes.has(barcode) || db.prepare('SELECT 1 FROM products WHERE barcode=?').get(barcode))
        errors.push(strings.importErrors.duplicateBarcode.replace('{row}', String(index + 2)));
      seenBarcodes.add(barcode);
    }
    return {
      ...p,
      retailPriceMinor: r.retailPriceMinor,
      wholesalePriceMinor: r.wholesalePriceMinor,
      reorderLevel: r.reorderLevel ?? 0,
    };
  });
  return { valid: !errors.length, errors, rows: normalized };
}
export function importProducts(db: DatabaseSync, rows: unknown, actor: number) {
  return transaction(db, () => {
    const preview = parseImportRows(rows, db);
    if (!preview.valid) throw new AppError('INVALID_IMPORT');
    for (const r of preview.rows) {
      const id = createProduct(db, productInput(r));
      db.prepare('UPDATE products SET reorder_level=? WHERE id=?').run(r.reorderLevel, id);
      setPrice(db, id, 'RETAIL', r.retailPriceMinor as number);
      setPrice(db, id, 'WHOLESALE', r.wholesalePriceMinor as number);
    }
    audit(db, 'BULK_IMPORT', actor, String(preview.rows.length));
    return { imported: preview.rows.length };
  });
}
