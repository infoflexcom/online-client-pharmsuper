# Role and permission matrix

Server-side grants from `server/src/auth/permissions.ts` are authoritative. A dash means the permission is not granted.

| Capability | Admin | Account | User | Supervisor |
|---|:---:|:---:|:---:|:---:|
| users.manage | ✓ | — | — | — |
| stock.view | ✓ | — | — | ✓ |
| stock.edit | ✓ | — | — | — |
| prices.edit | ✓ | — | — | — |
| uploads.manage | ✓ | — | — | — |
| reports.view | ✓ | — | — | — |
| settings.manage | ✓ | — | — | — |
| licence.manage | ✓ | — | — | — |
| products.pick | ✓ | — | ✓ | — |
| orders.create | ✓ | — | ✓ | — |
| discounts.apply | ✓ | — | — | — |
| orderSlips.generate | ✓ | — | ✓ | — |
| payments.take | ✓ | ✓ | — | — |
| receipts.print | ✓ | ✓ | — | — |
| returns.process | ✓ | ✓ | — | — |
| dailyTotals.view | ✓ | ✓ | — | ✓ |
| accounts.audit | ✓ | — | — | ✓ |

Mobile-only API: Admin role and HTTPS are additionally required. Management and backup/restore functions are not all exposed through mobile.
