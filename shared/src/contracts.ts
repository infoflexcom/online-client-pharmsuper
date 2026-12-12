// Wire contracts and stable codes only. No server or SQLite imports here.
export const editions = ['PHARM', 'MART', 'PHARM_MART'] as const;
export type Edition = (typeof editions)[number];
export type ProductKind = Exclude<Edition, 'PHARM_MART'>;
export const roles = ['ADMIN', 'ACCOUNT', 'USER', 'SUPERVISOR'] as const;
export type Role = (typeof roles)[number];
export type PriceType = 'RETAIL' | 'WHOLESALE';

export interface StoreSettings {
  edition: Edition;
  currencyCode: string;
  minorDigits: number;
}

export interface ReceiptSettings {
  storeName: string;
  address: string;
  phone: string;
  taxNumber: string;
  footer: string;
  taxRateBps: number;
  currencyCode: string;
  minorDigits: number;
}

export interface ReceiptLine {
  name: string;
  quantity: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
}

export interface ReceiptDocument {
  settings: ReceiptSettings;
  invoiceNumber: string;
  dateTime: string;
  cashier: string;
  items: ReceiptLine[];
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
  amountPaidMinor: number;
  changeMinor: number;
  duplicate: boolean;
}

export interface ProductInput {
  sku: string;
  kind: ProductKind;
  name: string;
  category: string;
  unit: string;
  barcode?: string | null;
  weightG?: number | null;
  volumeMl?: number | null;
  drugCategory?: string | null;
  dosageForm?: string | null;
  prescriptionOnly?: boolean;
}

export interface Product extends ProductInput {
  id: number;
  isActive: boolean;
}

export type HealthResponse = { status: 'ok' };
export type ErrorResponse = { error: { code: string; message: string } };
