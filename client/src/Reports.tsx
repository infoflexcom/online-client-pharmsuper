import { useEffect, useMemo, useState, type FormEvent } from 'react';
import writeExcelFile from 'write-excel-file/browser';
import type { Auth } from './session.js';
import text from '../resources/en.json' with { type: 'json' };

const copy = text.reports;
const today = () => new Date().toISOString().slice(0, 10);
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const monthEnd = (day: string) => `${day.slice(0, 7)}-${new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate().toString().padStart(2, '0')}`;
const csvCell = (value: unknown) => {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  return `"${str.replaceAll('"', '""')}"`;
};
function download(blob: Blob, file: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = file; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Reports({ auth }: { auth: Auth }) {
  const permissions = auth.session!.permissions;
  const inventoryAccess = permissions.includes('reports.view');
  const auditAccess = permissions.includes('accounts.audit');
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [report, setReport] = useState<any>(null);
  const [inventory, setInventory] = useState<any>(null);
  const [identity, setIdentity] = useState({ currencyCode: 'NGN', minorDigits: 2 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState('');
  const money = (value: number | null) => value === null ? '—' : new Intl.NumberFormat('en-NG', {
    style: 'currency', currency: identity.currencyCode, minimumFractionDigits: identity.minorDigits,
    maximumFractionDigits: identity.minorDigits,
  }).format(value / 10 ** identity.minorDigits);
  const load = async () => {
    setLoading(true); setError('');
    try {
      const [summary, store, stock] = await Promise.all([
        auth.request<any>(`reports/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
        auth.request<any>('store'),
        inventoryAccess ? auth.request<any>(`reports/inventory?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`) : Promise.resolve(null),
      ]);
      setReport(summary); setIdentity({ currencyCode: store.currencyCode, minorDigits: store.minorDigits });
      setInventory(stock);
      if (auditAccess) {
        const audit = await auth.request<any>(`reports/audit?date=${encodeURIComponent(to)}`);
        setCounted(audit.countedCashMinor === null ? '' : String(audit.countedCashMinor));
      }
    } catch (err) { setError(err instanceof Error ? err.message : copy.loadFailed); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const exportRows = useMemo(() => {
    if (!report) return [] as (string | number)[][];
    const rows: (string | number)[][] = [[copy.metric, copy.value],
      [copy.sales, report.salesMinor], [copy.retail, report.retailSalesMinor], [copy.wholesale, report.wholesaleSalesMinor],
      [copy.returns, report.returnsMinor], [copy.discounts, report.discountsMinor], [copy.tax, report.taxMinor],
      [copy.netTotal, report.netTotalMinor], [copy.cashExpected, report.cashExpectedMinor], [copy.cashCounted, report.countedCashMinor ?? ''],
      [copy.cashVariance, report.cashVarianceMinor ?? ''], ['', ''], [copy.paymentMethod, copy.amount],
      ...report.paymentMethods.map((p: any) => [p.method, p.amountMinor] as (string | number)[]), ['', ''],
      [copy.refundMethods, copy.amount], ...report.refundMethods.map((p: any) => [p.method, p.amountMinor] as (string | number)[]), ['', ''],
      [copy.date, copy.netTotal], ...report.byDay.map((d: any) => [d.date, d.netTotalMinor] as (string | number)[]), ['', ''],
      [copy.cashier, copy.sales, copy.returns, copy.discounts, copy.tax],
      ...report.perCashier.map((c: any) => [c.cashier, c.salesMinor, c.returnsMinor, c.discountsMinor, c.taxMinor] as (string | number)[])];
    if (inventory) rows.push(['', ''], [copy.stockValuation, copy.value], ...inventory.valuation.map((p: any) => [p.sku, p.name, p.quantity, p.valueMinor] as (string | number)[]),
      ['', ''], [copy.topSellers, copy.quantitySold, copy.sales], ...inventory.topSellers.map((p: any) => [p.sku, p.name, p.quantitySold, p.grossSalesMinor] as (string | number)[]));
    return rows;
  }, [report, inventory]);
  const exportCsv = () => download(new Blob([exportRows.map((row) => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `infoflex-report-${from}-${to}.csv`);
  const exportExcel = async () => {
    const workbook = await writeExcelFile(exportRows, { sheet: 'Infoflex Report' });
    download(await workbook.toBlob(), `infoflex-report-${from}-${to}.xlsx`);
  };
  const signOff = async (e: FormEvent) => {
    e.preventDefault(); setNotice('');
    try {
      await auth.request('reports/audit', 'POST', { date: to, countedCashMinor: Number(counted), note });
      setNotice(copy.auditedNotice); await load();
    } catch (err) { setError(err instanceof Error ? err.message : copy.auditFailed); }
  };
  const max = Math.max(1, ...(report?.byDay ?? []).map((day: any) => day.netTotalMinor));
  const auditDay = report?.byDay?.find((day: any) => day.date === to);
  return <section className="reports">
    <header className="accounts-heading"><div><h1>{copy.heading}</h1><p>{copy.subtitle}</p></div></header>
    <div className="report-filters">
      <label>{copy.from}<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
      <label>{copy.to}<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
      <button className="secondary" onClick={() => { setFrom(today()); setTo(today()); }}>{copy.today}</button>
      <button className="secondary" onClick={() => { const d = today(); setFrom(monthStart(d)); setTo(monthEnd(d)); }}>{copy.thisMonth}</button>
      <button className="primary" disabled={loading} onClick={() => void load()}>{loading ? copy.loading : copy.apply}</button>
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}{notice && <p className="notice success" role="status">{notice}</p>}
    {report && <div className="report-print-area">
      <h2>{copy.summaryTitle}: {report.from} – {report.to}</h2>
      <div className="report-cards">
        {[[copy.sales,report.salesMinor],[copy.retail,report.retailSalesMinor],[copy.wholesale,report.wholesaleSalesMinor],
          [copy.returns,report.returnsMinor],[copy.discounts,report.discountsMinor],[copy.tax,report.taxMinor],[copy.netTotal,report.netTotalMinor],
          [copy.cashExpected,report.cashExpectedMinor],[copy.cashCounted,report.countedCashMinor],[copy.cashVariance,report.cashVarianceMinor]].map(([label,value]: any) =>
          <article className="report-card" key={label}><small>{label}</small><strong>{money(value)}</strong></article>)}
      </div>
      <div className="report-columns">
        <section><h3>{copy.paymentMethods}</h3><table><tbody>{report.paymentMethods.map((p: any) => <tr key={p.method}><th>{p.method}</th><td>{money(p.amountMinor)}</td></tr>)}</tbody></table>
          <h3>{copy.refundMethods}</h3><table><tbody>{report.refundMethods.map((p: any) => <tr key={p.method}><th>{p.method}</th><td>{money(p.amountMinor)}</td></tr>)}</tbody></table></section>
        <section><h3>{copy.dailyChart}</h3><div className="report-chart">{report.byDay.map((d: any) => <div className="chart-row" key={d.date}><small>{d.date.slice(5)}</small><div className="bar-track"><i style={{ width: `${Math.max(0, d.netTotalMinor) / max * 100}%` }} /></div><small>{money(d.netTotalMinor)}</small></div>)}</div></section>
      </div>
      <h3>{copy.dayByDay}</h3><div className="report-table-wrap"><table><thead><tr><th>{copy.date}</th><th>{copy.sales}</th><th>{copy.returns}</th><th>{copy.discounts}</th><th>{copy.tax}</th><th>{copy.netTotal}</th><th>{copy.cashExpected}</th><th>{copy.cashCounted}</th></tr></thead>
        <tbody>{report.byDay.map((d: any) => <tr key={d.date}><td>{d.date}</td><td>{money(d.salesMinor)}</td><td>{money(d.returnsMinor)}</td><td>{money(d.discountsMinor)}</td><td>{money(d.taxMinor)}</td><td>{money(d.netTotalMinor)}</td><td>{money(d.cashExpectedMinor)}</td><td>{money(d.countedCashMinor)}</td></tr>)}</tbody></table></div>
      <h3>{copy.perCashier}</h3><div className="report-table-wrap"><table><thead><tr><th>{copy.cashier}</th><th>{copy.sales}</th><th>{copy.returns}</th><th>{copy.discounts}</th><th>{copy.tax}</th></tr></thead><tbody>
        {report.perCashier.map((c: any) => <tr key={c.userId}><td>{c.cashier}</td><td>{money(c.salesMinor)}</td><td>{money(c.returnsMinor)}</td><td>{money(c.discountsMinor)}</td><td>{money(c.taxMinor)}</td></tr>)}</tbody></table></div>
      {auditAccess && <section className="audit-panel"><h3>{copy.auditHeading}: {to}</h3>{auditDay?.audited ? <p>{copy.signedOffBy} {auditDay.audited.auditedBy} · {auditDay.audited.auditedAt}</p> : <form onSubmit={signOff} className="audit-form">
        <label>{copy.cashCounted}<input type="number" min="0" step="1" value={counted} onChange={(e) => setCounted(e.target.value)} required /></label>
        <label>{copy.auditNote}<input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button className="primary">{copy.signOff}</button></form>}</section>}
      {inventory && <><h2>{copy.inventoryHeading}</h2><h3>{copy.stockValuation}</h3><div className="report-table-wrap"><table><thead><tr><th>{copy.sku}</th><th>{copy.item}</th><th>{copy.quantity}</th><th>{copy.value}</th><th>{copy.uncosted}</th></tr></thead><tbody>{inventory.valuation.map((p: any) => <tr key={p.id}><td>{p.sku}</td><td>{p.name}</td><td>{p.quantity} {p.unit}</td><td>{money(p.valueMinor)}</td><td>{p.uncostedQuantity}</td></tr>)}</tbody></table></div>
        <h3>{copy.topSellers}</h3><div className="report-table-wrap"><table><thead><tr><th>{copy.sku}</th><th>{copy.item}</th><th>{copy.quantitySold}</th><th>{copy.returns}</th><th>{copy.sales}</th></tr></thead><tbody>{inventory.topSellers.map((p: any) => <tr key={p.id}><td>{p.sku}</td><td>{p.name}</td><td>{p.quantitySold}</td><td>{p.returnedQuantity}</td><td>{money(p.grossSalesMinor)}</td></tr>)}</tbody></table></div>
        <div className="report-columns"><section><h3>{copy.lowStock}</h3>{inventory.lowStock.map((p: any) => <p key={p.id}>{p.name} · {p.quantity} / {p.reorderLevel}</p>)}</section><section><h3>{copy.expiry}</h3>{inventory.expiry.map((p: any) => <p key={`${p.id}-${p.batchNo}`}>{p.name} · {p.batchNo} · {p.expiryDate} · {p.quantity}</p>)}</section></div></>}
    </div>}
    {report && <div className="report-export"><button className="secondary" onClick={() => window.print()}>{copy.exportPdf}</button><button className="secondary" onClick={exportExcel}>{copy.exportExcel}</button><button className="secondary" onClick={exportCsv}>{copy.exportCsv}</button></div>}
  </section>;
}
