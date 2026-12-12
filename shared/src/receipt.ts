import type { ReceiptDocument } from './contracts.js';

export type ReceiptWidth = '58mm' | '80mm' | 'A4';
export type ReceiptLabels = {
  duplicate: string;
  invoice: string;
  date: string;
  cashier: string;
  item: string;
  quantity: string;
  unitPrice: string;
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
  amountPaid: string;
  change: string;
  taxNumber: string;
};
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]!));

export function formatMinor(minor: number, currencyCode: string, minorDigits: number) {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new RangeError('Invalid minor amount');
  return new Intl.NumberFormat('en-NG', {
    style: 'currency', currency: currencyCode, minimumFractionDigits: minorDigits,
    maximumFractionDigits: minorDigits,
  }).format(minor / 10 ** minorDigits);
}

export function renderReceiptHtml(receipt: ReceiptDocument, width: ReceiptWidth, labels: ReceiptLabels) {
  const { settings: s } = receipt;
  const money = (value: number) => escape(formatMinor(value, s.currencyCode, s.minorDigits));
  const rows = receipt.items.map((line) => `<tr><td>${escape(line.name)}<small>${escape(labels.unitPrice)}: ${money(line.unitPriceMinor)}</small></td><td class="qty">${escape(line.quantity)}</td><td class="amount">${money(line.lineTotalMinor)}</td></tr>`).join('');
  return `<article class="receipt receipt--${width === 'A4' ? 'a4' : width.replace('mm', '')}">
    ${receipt.duplicate ? `<div class="duplicate">${escape(labels.duplicate)}</div>` : ''}
    <header><h1>${escape(s.storeName)}</h1>${s.address ? `<p>${escape(s.address)}</p>` : ''}${s.phone ? `<p>${escape(s.phone)}</p>` : ''}${s.taxNumber ? `<p>${escape(labels.taxNumber)}: ${escape(s.taxNumber)}</p>` : ''}</header>
    <hr><div>${escape(labels.invoice)}: ${escape(receipt.invoiceNumber)}</div><div>${escape(labels.date)}: ${escape(receipt.dateTime)}</div><div>${escape(labels.cashier)}: ${escape(receipt.cashier)}</div><hr>
    <table><thead><tr><th>${escape(labels.item)}</th><th>${escape(labels.quantity)}</th><th class="amount">${escape(labels.total)}</th></tr></thead><tbody>${rows}</tbody></table><hr>
    <dl><dt>${escape(labels.subtotal)}</dt><dd>${money(receipt.subtotalMinor)}</dd><dt>${escape(labels.discount)}</dt><dd>−${money(receipt.discountMinor)}</dd><dt>${escape(labels.tax)}</dt><dd>${money(receipt.taxMinor)}</dd><dt class="grand">${escape(labels.total)}</dt><dd class="grand">${money(receipt.totalMinor)}</dd><dt>${escape(labels.amountPaid)}</dt><dd>${money(receipt.amountPaidMinor)}</dd><dt>${escape(labels.change)}</dt><dd>${money(receipt.changeMinor)}</dd></dl>
    ${s.footer ? `<footer>${escape(s.footer)}</footer>` : ''}</article>`;
}
