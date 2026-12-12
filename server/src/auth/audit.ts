import type { DatabaseSync } from 'node:sqlite';
type Action =
  | 'ADMIN_INITIALISED'
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'ACCOUNT_LOCKED'
  | 'LOGIN_LOCKED'
  | 'LOGOUT'
  | 'SESSION_EXPIRED'
  | 'ACCESS_DENIED'
  | 'USER_CREATED'
  | 'USER_EDITED'
  | 'USER_ROLE_CHANGED'
  | 'USER_DISABLED'
  | 'USER_ENABLED'
  | 'USER_PASSWORD_RESET'
  | 'PRODUCT_CREATED'
  | 'PRODUCT_UPDATED'
  | 'PRICE_UPDATED'
  | 'STOCK_ADJUSTED'
  | 'PURCHASE_RECEIVED'
  | 'ORDER_SAVED'
  | 'INVOICE_ISSUED'
  | 'PAYMENT_RECEIVED'
  | 'RETURN_PROCESSED'
  | 'BULK_IMPORT'
  | 'STORE_RECEIPT_SETTINGS_UPDATED'
  | 'DAILY_ACCOUNT_AUDITED';

// Only known actions, numerical user IDs and fixed permission codes go into the ledger.
export function audit(
  db: DatabaseSync,
  action: Action,
  actor: number | null,
  target: number | string | null = actor,
) {
  const isPermission =
    typeof target === 'string' &&
    (
      [
        'users.manage',
        'stock.view',
        'stock.edit',
        'prices.edit',
        'uploads.manage',
        'reports.view',
        'settings.manage',
        'licence.manage',
        'products.pick',
        'orders.create',
        'discounts.apply',
        'orderSlips.generate',
        'payments.take',
        'receipts.print',
        'returns.process',
        'dailyTotals.view',
        'accounts.audit',
      ] as string[]
    ).includes(target);
  db.prepare('INSERT INTO audit_logs (user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?)').run(
    actor,
    action,
    target === null ? 'USER' : isPermission ? 'PERMISSION' : typeof target === 'number' ? 'USER' : 'RECORD',
    target === null ? null : String(target),
  );
}
