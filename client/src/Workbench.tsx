import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CircleAlert,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Auth } from './session.js';
import text from '../resources/en.json' with { type: 'json' };
import { renderReceiptHtml, type ReceiptWidth } from '../../shared/src/receipt.js';
import type { ReceiptDocument } from '../../shared/src/contracts.js';
import { Reports } from './Reports.js';
const copy = text.workbench;

type Product = {
  id: number;
  sku: string;
  name: string;
  kind: string;
  category: string;
  unit: string;
  barcode: string | null;
  drugCategory?: string | null;
  dosageForm?: string | null;
  prescriptionOnly?: number;
  weightG?: number | null;
  volumeMl?: number | null;
  retailPriceMinor?: number;
  wholesalePriceMinor?: number;
  unitPriceMinor: number;
  quantity: number;
  reorderLevel: number;
  nextExpiry: string | null;
  batches?: { id: number; batchNo: string; expiryDate: string; quantity: number }[];
};
type CartItem = Product & { count: number };
type Pane = 'sale' | 'products' | 'stock' | 'purchase' | 'checkout' | 'returns' | 'settings' | 'reports';
const queueKey = 'infoflex.orderQueue.v1';
const freshKey = () => crypto.randomUUID().replaceAll('-', '');
export function Workbench({ auth }: { auth: Auth }) {
  const perms = auth.session!.permissions;
  const admin = perms.includes('stock.edit');
  const canViewStock = perms.includes('stock.view');
  const order = perms.includes('orders.create');
  const cashier = perms.includes('payments.take');
  const canSettings = perms.includes('settings.manage');
  const canReports = perms.includes('dailyTotals.view') || perms.includes('reports.view') || perms.includes('accounts.audit');
  const [pane, setPane] = useState<Pane>(order ? 'sale' : cashier ? 'checkout' : 'stock');
  const [mode, setMode] = useState<'RETAIL' | 'WHOLESALE'>('RETAIL');
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<any[]>([]);
  const [queue, setQueue] = useState<any[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(queueKey) || '[]');
      return Array.isArray(saved)
        ? saved.filter((entry: any) => Date.now() - (entry.queuedAt ?? 0) < 900000)
        : [];
    } catch {
      return [];
    }
  });
  const [discount, setDiscount] = useState(0);
  const [editing, setEditing] = useState<Product | null>(null);
  const [invoiceDetails, setInvoiceDetails] = useState<any>(null);
  const [receiptWidth, setReceiptWidth] = useState<ReceiptWidth>('80mm');
  const [receiptDuplicate, setReceiptDuplicate] = useState(false);
  const [receiptLookup, setReceiptLookup] = useState('');
  const [orderSlip, setOrderSlip] = useState<any>(null);
  const [receiptConfig, setReceiptConfig] = useState<any>(null);
  const [returnInvoice, setReturnInvoice] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<Record<number, number>>({});
  const [purchaseProductId, setPurchaseProductId] = useState<number | null>(null);
  const refresh = async () => {
    try {
      if (pane === 'settings' && canSettings) {
        setReceiptConfig(await auth.request<any>('settings/receipt'));
      } else if (pane === 'stock' && canViewStock) {
        const s = await auth.request<{ stock: Product[] }>('stock');
        setProducts(s.stock.map((x) => ({ ...x, unitPriceMinor: 0, barcode: null })));
      } else if (order) {
        const p = await auth.request<{ products: Product[] }>(`products?q=${encodeURIComponent(query)}&mode=${mode}`);
        setProducts(p.products);
      } else if (admin || canViewStock) {
        const s = await auth.request<{ stock: any[] }>('stock');
        setProducts(s.stock.map((x) => ({ ...x, unitPriceMinor: 0, barcode: null })));
      }
      if (admin || perms.includes('stock.view')) {
        const a = await auth.request<{ alerts: any[] }>('stock/alerts');
        setAlerts(a.alerts);
      }
      if (cashier) {
        const o = await auth.request<{ orders: any[] }>('orders/pending');
        setPending(o.orders);
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : copy.fetchError);
    }
  };
  useEffect(() => {
    void refresh();
  }, [query, mode, pane]);
  useEffect(() => {
    try {
      localStorage.setItem(queueKey, JSON.stringify(queue));
    } catch {
      setNotice(copy.offlineStorage);
    }
    if (!order || !queue.length) return;
    let done = false,
      running = false;
    const sync = async () => {
      if (running) return;
      running = true;
      const active = queue.filter((item) => Date.now() - (item.queuedAt ?? 0) < 900000);
      const expired = active.length !== queue.length;
      const remain = [];
      for (const item of active) {
        try {
          await auth.request('orders', 'POST', item);
        } catch {
          remain.push(item);
        }
      }
      running = false;
      if (!done && (expired || remain.length < active.length)) {
        setQueue(remain);
        if (expired) setNotice(copy.queueExpired);
        else setNotice(copy.queueSynced);
      }
    };
    void sync();
    window.addEventListener('online', sync);
    const timer = window.setInterval(sync, 15000);
    return () => {
      done = true;
      window.clearInterval(timer);
      window.removeEventListener('online', sync);
    };
  }, [queue, order, auth.request]);
  const total = useMemo(() => cart.reduce((s, i) => s + i.unitPriceMinor * i.count, 0), [cart]);
  const add = (p: Product) =>
    setCart((old) => {
      const row = old.find((x) => x.id === p.id);
      return row
        ? old.map((x) => (x.id === p.id ? { ...x, count: x.count + 1 } : x))
        : [...old, { ...p, count: 1 }];
    });
  const save = async () => {
    if (!cart.length) return;
    const payload = {
      clientKey: freshKey(),
      priceType: mode,
      discountMinor: discount,
      items: cart.map((i) => ({ productId: i.id, quantity: i.count })),
    };
    try {
      const saved = await auth.request<{ orderNumber: string }>('orders', 'POST', payload);
      setOrderSlip({ orderNumber: saved.orderNumber, items: cart.map((item) => ({ name: item.name, quantity: item.count, unitPriceMinor: item.unitPriceMinor })), totalMinor: total - discount, createdAt: new Date().toLocaleString() });
      setNotice(copy.orderSaved);
      setCart([]);
      setDiscount(0);
      await refresh();
    } catch (err) {
      if (err && typeof err === 'object' && 'status' in err) throw err;
      if (queue.length >= 20) {
        setNotice(copy.queueFull);
        return;
      }
      const next = [...queue, { ...payload, queuedAt: Date.now() }];
      setQueue(next);
      setCart([]);
      setDiscount(0);
      setNotice(copy.queued);
    }
  };
  const receive = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const productId = Number(f.get('productId'));
    const p = products.find((x) => x.id === productId);
    const item: any = {
      productId,
      quantity: Number(f.get('quantity')),
      unitCostMinor: Number(f.get('unitCostMinor')),
    };
    if (p?.kind === 'PHARM') {
      item.batchNo = f.get('batchNo');
      item.expiryDate = f.get('expiryDate');
    }
    try {
      await auth.request('purchases', 'POST', { supplierName: f.get('supplierName'), items: [item] });
      setNotice(copy.receiptSaved);
      form.reset();
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : copy.purchaseFailed);
    }
  };
  const adjust = async (productId: number, quantityDelta: number, batchId?: number) => {
    try {
      await auth.request('stock/adjust', 'POST', {
        productId,
        quantityDelta,
        ...(batchId ? { batchId } : {}),
      });
      setNotice(copy.stockAdjusted);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : copy.adjustFailed);
    }
  };
  const finalize = async (id: number, payments: { method: string; amountMinor: number }[]) => {
    try {
      const result = await auth.request<{ invoiceNumber: string; invoiceId: number }>(
        `orders/${id}/finalize`,
        'POST',
        { payments },
      );
      setReceiptDuplicate(false);
      setReceiptLookup(String(result.invoiceId));
      setInvoiceDetails(await auth.request<any>(`invoices/${result.invoiceId}`));
      setNotice(`${copy.invoiceIssued} ${result.invoiceNumber}`);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Payment failed.');
    }
  };
  const nav: { id: Pane; label: string }[] = [
    ...(order ? [{ id: 'sale' as const, label: copy.newOrder }] : []),
    ...(admin ? [{ id: 'products' as const, label: copy.productsTab }] : []),
    ...(canViewStock ? [{ id: 'stock' as const, label: copy.stockTab }] : []),
    ...(admin ? [{ id: 'purchase' as const, label: copy.receiveStock }] : []),
    ...(canSettings ? [{ id: 'settings' as const, label: copy.storeSettings }] : []),
    ...(canReports ? [{ id: 'reports' as const, label: text.reports.heading }] : []),
    ...(cashier
      ? [
          { id: 'checkout' as const, label: copy.takePayment },
          { id: 'returns' as const, label: copy.returnsTab },
        ]
      : []),
  ];
  const fileImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = () => reject(new Error(copy.fileReadFailed));
        r.readAsDataURL(file);
      });
      const preview = await auth.request<any>('products/import/preview', 'POST', {
        fileName: file.name,
        base64,
      });
      if (!preview.valid) {
        setNotice(preview.errors.join(' · '));
        return;
      }
      if (window.confirm(`Import ${preview.rows.length} validated products and prices?`)) {
        const result = await auth.request<{ imported: number }>('products/import', 'POST', {
          rows: preview.rows,
        });
        setNotice(`${result.imported} products imported.`);
        await refresh();
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : copy.importFailed);
    } finally {
      e.target.value = '';
    }
  };
  const productForm = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const body = {
      product: {
        sku: f.get('sku'),
        kind: f.get('kind'),
        name: f.get('name'),
        category: f.get('category'),
        unit: f.get('unit'),
        barcode: f.get('barcode') || null,
        ...(f.get('kind') === 'PHARM'
          ? {
              drugCategory: f.get('drugCategory') || 'General',
              dosageForm: f.get('dosageForm') || copy.other,
              prescriptionOnly: f.get('prescriptionOnly') === 'on',
            }
          : { weightG: Number(f.get('weightG')) || null, volumeMl: Number(f.get('volumeMl')) || null }),
      },
      retailPriceMinor: Number(f.get('retailPriceMinor')),
      wholesalePriceMinor: Number(f.get('wholesalePriceMinor')),
      reorderLevel: Number(f.get('reorderLevel')),
    };
    try {
      await auth.request(editing ? `products/${editing.id}` : 'products', editing ? 'PATCH' : 'POST', body);
      setNotice(copy.productSaved);
      form.reset();
      setEditing(null);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : copy.productFailed);
    }
  };
  const loadReturnInvoice = async (value: string) => {
    if (!/^\d+$/.test(value)) return;
    try {
      setReturnInvoice(await auth.request<any>(`invoices/${value}`));
    } catch (err) {
      setReturnInvoice(null);
      setNotice(err instanceof Error ? err.message : copy.invoiceNotFound);
    }
  };
  const returnSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const result = await auth.request<any>('returns', 'POST', {
        invoiceId: Number(f.get('invoiceId')),
        reasonCode: f.get('reasonCode'),
        refundMethod: f.get('refundMethod'),
        items: [
          {
            orderItemId: Number(f.get('orderItemId')),
            quantity: Number(f.get('quantity')),
            restock: f.get('restock') === 'on',
          },
        ],
      });
      setNotice(`${copy.returnRefunded} ${result.returnNumber} · ${result.refundMinor} ${copy.minorUnits}`);
      setReturnInvoice(await auth.request<any>(`invoices/${Number(f.get('invoiceId'))}`));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : copy.returnFailed);
    }
  };
  const loadReceipt = async (id: string) => {
    if (!/^\\d{1,16}$/.test(id)) return;
    try {
      setInvoiceDetails(await auth.request<any>(`invoices/${id}`));
      setReceiptDuplicate(true);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : copy.invoiceNotFound);
    }
  };
  const saveReceiptSettings = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    try {
      setReceiptConfig(await auth.request<any>('settings/receipt', 'PUT', {
        ...values, taxRateBps: Number(values.taxRateBps),
      }));
      setNotice(copy.settingsSaved);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : copy.settingsFailed);
    }
  };
  const printReceipt = () => {
    window.print();
    setReceiptDuplicate(true);
  };
  const printLabels = {
    duplicate: copy.duplicate,
    invoice: copy.invoiceLabel,
    date: copy.dateTime,
    cashier: copy.cashier,
    item: copy.item,
    quantity: copy.quantity,
    unitPrice: copy.unitPrice,
    subtotal: copy.subtotal,
    discount: copy.discount,
    tax: copy.tax,
    total: copy.total,
    amountPaid: copy.amountPaid,
    change: copy.change,
    taxNumber: copy.taxNumber,
  };
  const printableReceipt = invoiceDetails ? renderReceiptHtml({
    ...invoiceDetails,
    dateTime: new Date(String(invoiceDetails.issuedAt).replace(' ', 'T') + 'Z').toLocaleString(),
    duplicate: receiptDuplicate,
  } as ReceiptDocument, receiptWidth, printLabels) : '';
  return (
    <div className="workbench">
      <nav className="work-tabs" aria-label={copy.ariaWorkbench}>
        {nav.map((n) => (
          <button
            key={n.id}
            className={pane === n.id ? 'selected' : ''}
            onClick={() => {
              setPane(n.id);
              setNotice('');
              void refresh();
            }}
          >
            {n.label}
          </button>
        ))}
      </nav>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {queue.length > 0 && (
        <p className="notice warning">
          <CircleAlert size={16} />
          {queue.length} {copy.queueWarning}
        </p>
      )}
      {pane === 'sale' && (
        <div className="pos-grid">
          <section>
            <div className="accounts-heading">
              <div>
                <h1>{copy.newOrder}</h1>
                <p>{copy.saleHint}</p>
              </div>
              <select aria-label={copy.priceMode} value={mode} onChange={(e) => setMode(e.target.value as any)}>
                <option value="RETAIL">{copy.retail}</option>
                <option value="WHOLESALE">{copy.wholesale}</option>
              </select>
            </div>
            <div className="pos-search">
              <Search />
              <input
                autoFocus
                placeholder={copy.search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const exact = products.find((p) => p.barcode === query.trim() || p.sku.toLowerCase() === query.trim().toLowerCase());
                    if (exact) { add(exact); setQuery(''); }
                  }
                }}
              />
            </div>
            <div className="product-results">
              {products.map((p) => (
                <button className="product-result" key={p.id} onClick={() => add(p)}>
                  <span>
                    <b>{p.name}</b>
                    <small>
                      {p.sku} · {p.quantity} {p.unit} {copy.available}{' '}
                      {p.nextExpiry ? `· ${copy.nextExpiry} ${p.nextExpiry}` : ''}
                    </small>
                  </span>
                  <strong>
                    {p.unitPriceMinor}
                    <Plus size={16} />
                  </strong>
                </button>
              ))}
            </div>
          </section>
          <section className="cart-panel">
            <h2>
              <ShoppingCart /> {copy.cart} <span>{cart.reduce((s, x) => s + x.count, 0)}</span>
            </h2>
            {cart.length === 0 ? (
              <p className="empty">{copy.cartEmpty}</p>
            ) : (
              cart.map((i) => (
                <div className="cart-row" key={i.id}>
                  <span>
                    {i.name}
                    <small>
                      {i.count} × {i.unitPriceMinor}
                    </small>
                  </span>
                  <span>{i.count * i.unitPriceMinor}</span>
                  <button
                    aria-label={`${copy.remove} ${i.name}`}
                    onClick={() => setCart(cart.filter((x) => x.id !== i.id))}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))
            )}
            {perms.includes('discounts.apply') && (
              <label className="discount-input">
                {copy.discount}
                <input
                  type="number"
                  min="0"
                  max={total}
                  value={discount}
                  onChange={(e) => setDiscount(Math.min(total, Number(e.target.value)))}
                />
              </label>
            )}
            <div className="cart-total">
              <b>{copy.total}</b>
              <strong>{total - discount}</strong>
            </div>
            <button className="primary full" disabled={!cart.length} onClick={save}>
              {copy.saveOrder}
            </button>
            {orderSlip && perms.includes('orderSlips.generate') && <div className="slip-area">
              <h2>{copy.orderSlip}: {orderSlip.orderNumber}</h2>
              <p>{copy.dateTime}: {orderSlip.createdAt}</p>
              {orderSlip.items.map((line: any, i: number) => <p key={i}>{line.name} · {line.quantity} × {line.unitPriceMinor}</p>)}
              <strong>{copy.total}: {orderSlip.totalMinor}</strong>
              <button className="secondary" onClick={() => window.print()}>{copy.printOrderSlip}</button>
            </div>}
          </section>
        </div>
      )}
      {pane === 'products' && (
        <div className="inventory-pane">
          <div className="accounts-heading">
            <div>
              <h1>{copy.products}</h1>
              <p>{copy.productHint}</p>
            </div>
            <label className="secondary upload-label">
              <Upload />
              {copy.upload}
              <input type="file" accept=".csv,.xlsx" onChange={fileImport} />
            </label>
          </div>
          <form key={editing?.id ?? 'new'} className="product-entry" onSubmit={productForm}>
            <label>
              {copy.sku}
              <input name="sku" defaultValue={editing?.sku} required />
            </label>
            <label>
              {copy.productName}
              <input name="name" defaultValue={editing?.name} required />
            </label>
            <label>
              {copy.category}
              <input name="category" defaultValue={editing?.category} required />
            </label>
            <label>
              {copy.productKind}
              <select name="kind" defaultValue={editing?.kind ?? 'MART'}>
                <option value="MART">{copy.mart}</option>
                <option value="PHARM">{copy.pharmacy}</option>
              </select>
            </label>
            <label>
              {copy.unit}
              <input name="unit" defaultValue={editing?.unit ?? 'each'} required />
            </label>
            <label>
              {copy.barcode}
              <input name="barcode" defaultValue={editing?.barcode ?? ''} />
            </label>
            <label>
              {copy.retailMinor}
              <input
                name="retailPriceMinor"
                type="number"
                min="0"
                defaultValue={editing?.retailPriceMinor ?? ''}
                required
              />
            </label>
            <label>
              {copy.wholesaleMinor}
              <input
                name="wholesalePriceMinor"
                type="number"
                min="0"
                defaultValue={editing?.wholesalePriceMinor ?? ''}
                required
              />
            </label>
            <label>
              {copy.reorder}
              <input
                name="reorderLevel"
                type="number"
                min="0"
                defaultValue={editing?.reorderLevel ?? 0}
                required
              />
            </label>
            <label>
              {copy.drugCategory}
              <input name="drugCategory" defaultValue={editing?.drugCategory ?? ''} />
            </label>
            <label>
              {copy.dosageForm}
              <input name="dosageForm" defaultValue={editing?.dosageForm ?? ''} />
            </label>
            <label>
              {copy.weight}
              <input name="weightG" type="number" min="1" defaultValue={editing?.weightG ?? ''} />
            </label>
            <label>
              {copy.volume}
              <input name="volumeMl" type="number" min="1" defaultValue={editing?.volumeMl ?? ''} />
            </label>
            <label className="check">
              <input type="checkbox" name="prescriptionOnly" defaultChecked={!!editing?.prescriptionOnly} />
              {copy.prescriptionOnly}
            </label>
            <button className="primary">
              <PackagePlus />
              {editing ? copy.saveChanges : copy.saveProduct}
            </button>
            {editing && (
              <button type="button" className="secondary" onClick={() => setEditing(null)}>
                {copy.cancelEdit}
              </button>
            )}
          </form>
          <div className="stock-list product-admin-list">
            {products.map((p) => (
              <div className="stock-row" key={p.id}>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.sku} · Retail {p.retailPriceMinor} · Wholesale {p.wholesalePriceMinor}
                  </small>
                </span>
                <button
                  className="secondary"
                  onClick={() => {
                    setEditing(p);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                >
                  {copy.edit}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {pane === 'stock' && (
        <div className="inventory-pane">
          <h1>{copy.stock}</h1>
          <p>{copy.stockHint}</p>
          {alerts.length > 0 && (
            <div className="stock-alerts">
              {alerts.map((a, i) => (
                <p key={`${a.id}-${i}`} className="notice warning">
                  <CircleAlert size={16} />
                  {a.type === 'LOW_STOCK' ? copy.restockAlert : copy.nearExpiry}: {a.name} ·{' '}
                  {a.type === 'LOW_STOCK' ? `${a.quantity} / ${a.reorderLevel}` : a.expiryDate}
                </p>
              ))}
            </div>
          )}
          <div className="stock-list">
            {products.map((p) => (
              <div className="stock-row" key={p.id}>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.sku} · reorder at {p.reorderLevel} ·{' '}
                    {p.nextExpiry ? `next expiry ${p.nextExpiry}` : copy.noDatedBatch}
                  </small>
                </span>
                <strong>
                  {p.quantity} {p.unit}
                </strong>
                <div>
                  {admin && p.kind === 'PHARM' && p.batches?.length ? (
                    <select
                      aria-label={`${copy.batchFor} ${p.name}`}
                      value={selectedBatch[p.id] ?? p.batches[0]!.id}
                      onChange={(e) => setSelectedBatch({ ...selectedBatch, [p.id]: Number(e.target.value) })}
                    >
                      {p.batches.map((batch) => (
                        <option key={batch.id} value={batch.id}>
                          {batch.batchNo} · {batch.expiryDate} · {batch.quantity}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  {admin && (p.kind !== 'PHARM' || p.batches?.length) ? (
                    <>
                      <button
                        className="secondary"
                        onClick={() =>
                          adjust(
                            p.id,
                            -1,
                            p.kind === 'PHARM' ? (selectedBatch[p.id] ?? p.batches![0]!.id) : undefined,
                          )
                        }
                      >
                        −1
                      </button>
                      <button
                        className="secondary"
                        onClick={() =>
                          adjust(
                            p.id,
                            1,
                            p.kind === 'PHARM' ? (selectedBatch[p.id] ?? p.batches![0]!.id) : undefined,
                          )
                        }
                      >
                        +1
                      </button>
                    </>
                  ) : admin ? (
                    <small>{copy.useStockReceipt}</small>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {pane === 'purchase' && (
        <div className="inventory-pane">
          <h1>{copy.purchaseHeading}</h1>
          <p>{copy.purchaseHint}</p>
          <form className="product-entry" onSubmit={receive}>
            <label>
              {copy.supplier}
              <input name="supplierName" required />
            </label>
            <label>
              {copy.product}
              <select name="productId" required value={purchaseProductId ?? products[0]?.id ?? ''} onChange={(e) => setPurchaseProductId(Number(e.target.value))}>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.sku}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {copy.quantity}
              <input name="quantity" type="number" min="1" required />
            </label>
            <label>
              {copy.unitCostMinor}
              <input name="unitCostMinor" type="number" min="0" required />
            </label>
            {products.find((p) => p.id === (purchaseProductId ?? products[0]?.id))?.kind === 'PHARM' && <>
              <label>
                {copy.batchNo}
                <input name="batchNo" required />
              </label>
              <label>
                {copy.expiryDate}
                <input name="expiryDate" type="date" required min={new Date().toISOString().slice(0, 10)} />
              </label>
            </>}
            <button className="primary">
              <PackagePlus />
              {copy.receiveStock}
            </button>
          </form>
        </div>
      )}
      {pane === 'checkout' && (
        <div className="inventory-pane">
          <div className="accounts-heading">
            <div>
              <h1>{copy.checkoutHeading}</h1>
              <p>{copy.checkoutHint}</p>
            </div>
            <button className="secondary" onClick={() => void refresh()}>
              <RefreshCw />
              {copy.refresh}
            </button>
          </div>
          {pending.map((o) => (
            <PaymentRow key={o.id} order={o} onPay={(payments) => finalize(o.id, payments)} />
          ))}
          {!pending.length && <p className="empty">{copy.noPending}</p>}
          <form className="receipt-lookup" onSubmit={(e) => { e.preventDefault(); void loadReceipt(receiptLookup); }}>
            <label>{copy.invoiceId}<input type="number" min="1" value={receiptLookup} onChange={(e) => setReceiptLookup(e.target.value)} /></label>
            <button className="secondary">{copy.findReceipt}</button>
          </form>
          {invoiceDetails && (
            <>
            <p className="notice success">{copy.invoice}: {invoiceDetails.invoiceNumber} · {copy.invoiceIdLabel} {invoiceDetails.id}</p>
            <section className="receipt-tools">
              <div className="receipt-toolbar">
                <label>{copy.paperSize}<select value={receiptWidth} onChange={(e) => setReceiptWidth(e.target.value as ReceiptWidth)}>
                  <option value="58mm">58 mm</option><option value="80mm">80 mm</option><option value="A4">A4</option>
                </select></label>
                <button className="primary" onClick={printReceipt}>{receiptDuplicate ? copy.reprintDuplicate : copy.printOrPdf}</button>
              </div>
              <div className="receipt-print-area" dangerouslySetInnerHTML={{ __html: printableReceipt }} />
            </section>
            </>
          )}
        </div>
      )}
      {pane === 'reports' && canReports && <Reports auth={auth} />}
      {pane === 'settings' && canSettings && (
        <div className="inventory-pane">
          <h1>{copy.storeSettings}</h1>
          <p>{copy.receiptSettingsHint}</p>
          <form className="product-entry" onSubmit={saveReceiptSettings}>
            <label>{copy.storeName}<input name="storeName" maxLength={80} required defaultValue={receiptConfig?.storeName ?? ''} key={receiptConfig?.storeName} /></label>
            <label>{copy.address}<input name="address" maxLength={240} defaultValue={receiptConfig?.address ?? ''} key={receiptConfig?.address} /></label>
            <label>{copy.phone}<input name="phone" maxLength={40} defaultValue={receiptConfig?.phone ?? ''} key={receiptConfig?.phone} /></label>
            <label>{copy.taxNumber}<input name="taxNumber" maxLength={80} defaultValue={receiptConfig?.taxNumber ?? ''} key={receiptConfig?.taxNumber} /></label>
            <label>{copy.footer}<input name="footer" maxLength={240} defaultValue={receiptConfig?.footer ?? ''} key={receiptConfig?.footer} /></label>
            <label>{copy.taxRateBps}<input name="taxRateBps" type="number" min="0" max="10000" step="1" defaultValue={receiptConfig?.taxRateBps ?? 0} key={receiptConfig?.taxRateBps} /></label>
            <p>{copy.receiptCurrency}: {receiptConfig?.currencyCode} · {receiptConfig?.minorDigits} {copy.decimalPlaces}</p>
            <button className="primary">{copy.saveSettings}</button>
          </form>
        </div>
      )}
      {pane === 'returns' && (
        <div className="inventory-pane">
          <h1>{copy.returnsHeading}</h1>
          <p>
            {copy.returnLookupHint}
          </p>
          <form className="product-entry" onSubmit={returnSubmit}>
            <label>
              {copy.invoiceId}
              <input
                name="invoiceId"
                type="number"
                min="1"
                required
                onBlur={(e) => void loadReturnInvoice(e.target.value)}
              />
            </label>
            <label>
              {copy.invoiceLineId}
              {returnInvoice?.items?.length ? (
                <select name="orderItemId" required>
                  {returnInvoice.items.map((line: any) => (
                    <option key={line.id} value={line.id}>
                      {line.name} · {line.quantity} · {line.lineTotalMinor}
                    </option>
                  ))}
                </select>
              ) : (
                <input name="orderItemId" type="number" min="1" required />
              )}
            </label>
            <label>
              {copy.quantity}
              <input name="quantity" type="number" min="1" required />
            </label>
            <label>
              {copy.reason}
              <select name="reasonCode">
                <option value="DAMAGED">{copy.damaged}</option>
                <option value="EXPIRED">{copy.expired}</option>
                <option value="WRONG_ITEM">{copy.wrongItem}</option>
                <option value="CUSTOMER_CHANGE">{copy.customerChange}</option>
                <option value="OTHER">{copy.other}</option>
              </select>
            </label>
            <label>
              {copy.refundMethod}
              <select name="refundMethod">
                <option value="CASH">{copy.cash}</option>
                <option value="CARD">{copy.card}</option>
                <option value="TRANSFER">{copy.transfer}</option>
              </select>
            </label>
            <label className="check">
              <input type="checkbox" name="restock" defaultChecked />
              {copy.restockWriteoff}
            </label>
            <button className="primary">{copy.approveReturn}</button>
          </form>
        </div>
      )}
    </div>
  );
}
function PaymentRow({
  order,
  onPay,
}: {
  order: any;
  onPay: (payments: { method: string; amountMinor: number }[]) => void;
}) {
  const [method, setMethod] = useState('CASH');
  const [second, setSecond] = useState('');
  const [split, setSplit] = useState(0);
  const paid = () =>
    onPay(
      second && split > 0
        ? [
            { method, amountMinor: split },
            { method: second, amountMinor: order.totalMinor - split },
          ]
        : [{ method, amountMinor: order.totalMinor }],
    );
  return (
    <div className="payment-row">
      <span>
        <b>{order.orderNumber}</b>
        <small>
          {order.createdBy} · {order.priceType} · {order.subtotalMinor} minor units
        </small>
      </span>
      <strong>{order.totalMinor}</strong>
      <select aria-label={copy.paymentMethod} value={method} onChange={(e) => setMethod(e.target.value)}>
        <option value="CASH">{copy.cash}</option>
        <option value="CARD">{copy.card}</option>
        <option value="TRANSFER">{copy.transfer}</option>
      </select>
      <select aria-label={copy.splitMethod} value={second} onChange={(e) => setSecond(e.target.value)}>
        <option value="">{copy.singleTender}</option>
        <option value="CASH">{copy.cash}</option>
        <option value="CARD">{copy.card}</option>
        <option value="TRANSFER">{copy.transfer}</option>
      </select>
      {second && (
        <input
          aria-label={copy.firstTender}
          type="number"
          min="1"
          max={order.totalMinor - 1}
          value={split || ''}
          onChange={(e) => setSplit(Number(e.target.value))}
        />
      )}
      <button className="primary" disabled={!!second && (!split || split >= order.totalMinor)} onClick={paid}>
        {copy.takePayment}
      </button>
    </div>
  );
}
