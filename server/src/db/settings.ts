import type { DatabaseSync } from 'node:sqlite';
import { editions, type ReceiptSettings, type StoreSettings } from '../../../shared/src/contracts.js';
import { AppError } from '../errors.js';
import { transaction } from './connection.js';
import { audit } from '../auth/audit.js';

// Explicit allowlist: the server-only credential verifier is never a setting DTO.
export function readSettings(db: DatabaseSync): StoreSettings {
  const row = db.prepare('SELECT edition, currency_code, minor_digits FROM store_settings WHERE id = 1').get();
  const edition = editions.find((value) => value === row?.edition);
  if (!edition || typeof row?.currency_code !== 'string' || typeof row.minor_digits !== 'number') {
    throw new AppError('DB_UNAVAILABLE');
  }
  return { edition, currencyCode: row.currency_code, minorDigits: row.minor_digits };
}

// Public login branding needs no other settings or user/installation details.
export function storeIdentity(db: DatabaseSync) {
  const row = db.prepare('SELECT store_name AS storeName, edition,currency_code AS currencyCode,minor_digits AS minorDigits FROM store_settings WHERE id = 1').get();
  if (!row) throw new AppError('DB_UNAVAILABLE');
  return row;
}

export function receiptSettings(db: DatabaseSync): ReceiptSettings {
  const row = db.prepare(`SELECT store_name AS storeName,address,phone,tax_number AS taxNumber,
    receipt_footer AS footer,tax_rate_bps AS taxRateBps,currency_code AS currencyCode,minor_digits AS minorDigits
    FROM store_settings WHERE id=1`).get() as ReceiptSettings | undefined;
  if (!row) throw new AppError('DB_UNAVAILABLE');
  return row;
}

export function updateReceiptSettings(db: DatabaseSync, input: unknown, actor: number) {
  const v = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const bounded = (value: unknown, max: number) => typeof value === 'string' && value.trim().length <= max;
  if (!bounded(v.storeName, 80) || !String(v.storeName).trim() || !bounded(v.address, 240) ||
      !bounded(v.phone, 40) || !bounded(v.taxNumber, 80) || !bounded(v.footer, 240) ||
      typeof v.taxRateBps !== 'number' || !Number.isSafeInteger(v.taxRateBps) || v.taxRateBps < 0 || v.taxRateBps > 10000) {
    throw new AppError('INVALID_SETTINGS');
  }
  const values = {
    storeName: v.storeName as string, address: v.address as string, phone: v.phone as string,
    taxNumber: v.taxNumber as string, footer: v.footer as string, taxRateBps: v.taxRateBps as number,
  };
  return transaction(db, () => {
    db.prepare(`UPDATE store_settings SET store_name=?,address=?,phone=?,tax_number=?,receipt_footer=?,tax_rate_bps=? WHERE id=1`)
      .run(values.storeName.trim(), values.address.trim(), values.phone.trim(), values.taxNumber.trim(), values.footer.trim(), values.taxRateBps);
    audit(db, 'STORE_RECEIPT_SETTINGS_UPDATED', actor, 'store_settings');
    return receiptSettings(db);
  });
}
