# Store database

## Ownership, durability and backups

Only the server on the Admin PC opens SQLite. Desktop clients and the responsive Admin UI call the API; they never access the DB file or a network share. Keep the file and its `-wal`/`-shm` sidecars on a protected local disk. Back up before upgrading; stop the server and close all connections before copying the database. Do not copy a live `.sqlite` file by itself. The server enables foreign keys, WAL, full synchronous commits and a five-second busy timeout. SQLite serialises writers. Transactions stay synchronous and contain no network calls, Argon2 work or `await`.

## Schema and ledgers

All application tables are `STRICT`. UTC timestamps and ISO calendar expiry dates (`YYYY-MM-DD`) are used.

| Migration                | Purpose                                                                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `001_store.sql`          | Singleton store settings and licence state, roles, users and registered devices.                                                                                 |
| `002_catalog.sql`        | Edition-aware goods, pharmacy batches, retail/wholesale price lists.                                                                                             |
| `003_sales.sql`          | Customers, orders and price snapshots, invoices, split payments, returns and return items.                                                                       |
| `004_ledgers.sql`        | Append-only stock movements, the `stock_on_hand` view and append-only audit events.                                                                              |
| `005_authentication.sql` | Argon2id account state, lockout counters, hashed bearer sessions and revocation rules.                                                                           |
| `006_core_pos.sql`       | Reorder levels, request-idempotency keys, order discounts, supplier receipts and purchase lines, return reason/refund method/restock choices. |
| `007_receipts_settings.sql` | Store contact/tax/footer details and tax rate, invoice tax and immutable receipt-branding/currency snapshots. |
| `008_daily_audit.sql` | Immutable per-business-date cash count and Supervisor/Admin audit sign-off. |

`stock_on_hand` sums signed movement rows per product/batch; it is not an editable quantity. Receipts/openings and restocked returns add stock, sales consume stock, and adjustments encode corrections or write-offs. Each completed sale, supplier receipt, return, write-off and adjustment is represented in the ledger. Pharmacy receipts require an expiry-dated batch; checkout allocates positive, unexpired batches in expiry-first (FEFO) order and fails atomically when there is insufficient stock. Existing `001`–`005` files are immutable; apply the next migration with `npm run db:migrate`.

## Money, discounts and credentials

All prices, costs, invoice/payment/refund totals use integer minor units—never floating-point values. Product price changes do not change saved order-line snapshots. Invoice subtotal and discount are recorded; partial returns refund the proportional net amount for the returned quantity, rounding cumulatively to minor units. Split tenders store one payment row per method. Tax is calculated from the discounted subtotal using integer basis points and rounded to the nearest minor unit. Each invoice snapshots the store name, contact details, tax number, footer, currency and tax settings so reprints remain faithful after later settings changes. Reporting aggregates paid invoice/payment rows and return/refund rows directly; daily cash expected is cash tender received less cash refunds. `daily_audits` stores one immutable counted-cash sign-off per business date. Repositories and SQLite bounds prevent values beyond JavaScript's exact safe-integer range.

Only the server stores salted Argon2id PHC password verifiers. Session tokens are random opaque bearer credentials; only SHA-256 digests are stored. API projections do not return hashes or tokens. See the root README for initial Admin setup, lockouts, timeout and LAN/TLS guidance.

## Imports and migration procedure

Product imports accept CSV or XLSX. Uploads are limited to 3 MB and 2,000 data rows. Preview validates the entire file (required product identity/category/unit, supported edition, non-negative integer retail/wholesale minor-unit prices and reorder level, unique SKU, and pharmacy/mart fields) before the Admin confirms a transactional import. Column headers are case/space/underscore insensitive. Supported columns:

`sku, kind, name, category, unit, barcode, retailPriceMinor, wholesalePriceMinor, reorderLevel, drugCategory, dosageForm, prescriptionOnly, weightG, volumeMl`.

Money and quantity fields are whole numbers in minor units and stock units. `kind` is `PHARM` or `MART`; leave optional fields blank. Imports do not create opening stock; use a purchase/stock-in receipt for that.

Migrations are ordered, checksummed and applied as one transaction. Add a contiguous `NNN_description.sql` file, never edit released SQL, and run `npm test` (including upgrade-from-previous and fresh-database tests). `npm run db:seed` is development-only and explicitly opt-in.
