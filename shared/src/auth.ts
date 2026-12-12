import type { Edition, Role } from './contracts.js';

// The server owns the grants. Clients share identifiers and wire formats only.
export const permissions = [
  'users.manage', 'stock.view', 'stock.edit', 'prices.edit', 'uploads.manage',
  'reports.view', 'settings.manage', 'licence.manage', 'products.pick',
  'orders.create', 'discounts.apply', 'orderSlips.generate', 'payments.take', 'receipts.print',
  'returns.process', 'dailyTotals.view', 'accounts.audit',
] as const;
export type Permission = (typeof permissions)[number];

export interface StoreIdentity {
  storeName: string;
  edition: Edition;
  currencyCode: string;
  minorDigits: number;
}

export interface UserIdentity {
  id: number;
  username: string;
  displayName: string;
  role: Role;
}

export interface StaffAccount extends UserIdentity {
  isActive: boolean;
  lockedUntil: number | null;
  lastLogin: number | null;
}

export interface SessionInfo {
  user: UserIdentity;
  permissions: readonly Permission[];
  expiresAt: number;
}

export interface LoginResponse extends SessionInfo {
  token: string;
}
