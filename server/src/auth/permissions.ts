import { permissions, type Permission } from '../../../shared/src/auth.js';
import type { Role } from '../../../shared/src/contracts.js';

// Phase 3 order creation is limited to Admin and User. Account only finalises
// saved orders; Supervisor retains stock/audit read access.
export const grants: Record<Role, readonly Permission[]> = {
  ADMIN: permissions,
  ACCOUNT: ['payments.take', 'receipts.print', 'returns.process', 'dailyTotals.view'],
  USER: ['products.pick', 'orders.create', 'orderSlips.generate'],
  SUPERVISOR: ['stock.view', 'accounts.audit', 'dailyTotals.view'],
};
