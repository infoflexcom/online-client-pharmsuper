# Infoflex

Windows-first, installable point-of-sale and inventory for community pharmacies and supermarkets. The server owns the database and REST API; every client uses that API and never opens the database directly.

## Technology choice

Infoflex uses **Electron + Node.js/TypeScript** for one shared Windows desktop/web UI, API and domain model, and a local SQLite database on the Admin PC. SQLite is deliberately synchronous and stays behind the API boundary. React is built to static, same-origin assets. The desktop shell disables Node integration, isolates its context and rejects navigation outside the store server. This keeps the client consistent while allowing the Admin PC to remain the sole database host.

## Edition

Choose the edition at initial server installation: `PHARM` (batch, expiry, drug category, prescription-only and dosage form), `MART` (barcode, category, unit and weight/volume), or `PHARM_MART` (both). The store's edition and currency are persisted at first migration and are not changed by later environment overrides.

## Run on the Admin PC

Install Node.js **22.18+** with npm. In PowerShell at the repository root:

```powershell
Copy-Item .env.example .env
# Edit INFOFLEX_EDITION in .env if required; defaults to PHARM_MART.
npm ci
npm run db:migrate
npm run admin:init
npm start
```

`admin:init` is the one-time, local command-line first-run setup for direct server operation. When launched from the packaged desktop app, first-run store/Admin provisioning is instead presented in a GUI and accepted only from loopback. Both paths request store name, Admin display name, username and password; the password prompt is muted in the CLI and Argon2id-hashed by the server. Supply a strong, unique password (12–128 characters). No default credentials or public registration route exist. A second initialization is rejected. Do not put credentials in command arguments, scripts or `.env`. Account, User and Supervisor quantities are chosen by the Admin when adding accounts; there are no pre-created staff accounts.

The server listens on `0.0.0.0:4310` by default; other Windows PCs on the same trusted LAN can reach the Admin PC by hostname or IP after the firewall permits that port. Keep the database and sibling `backups/` directory protected. The server creates online SQLite snapshots at startup and UTC midnight; an Admin can create/download a manual snapshot. For restore, stop the server and use `npm run db:restore -- /absolute/path/to/backup.sqlite`. To configure another port, database path, timeout or edition, edit `.env` first. `npm start` runs migrations before listening; stop with Ctrl+C. Check local readiness at `http://127.0.0.1:4310/api/health`.

### TLS and desktop client

For a trusted LAN, configure a paired `INFOFLEX_TLS_CERT_PATH` and `INFOFLEX_TLS_KEY_PATH` before starting the server; never commit private keys. Put the certificate authority in the Windows trusted certificate store on clients. Without configured TLS, traffic is HTTP: use only on an isolated, trusted network. On a development PC use `npm run desktop`; on first launch select host mode or enter an existing server origin in the GUI. `INFOFLEX_SERVER_URL` can also preconfigure a remote server origin. Do not use `localhost` for a remote Admin PC. An Admin can also open the same-origin responsive UI in a browser. A Windows NSIS packaging/hosted smoke workflow is present but has not yet produced a validated Windows 10/11 release.

### Accounts, access and sessions

The API—not the UI—enforces roles. **Admin** has all permissions. **Account** handles payments, final receipts, returns and daily totals; it cannot edit stock or prices or create orders. **User** picks goods, creates retail/wholesale orders and generates order slips; it cannot print final receipts or edit stock/prices. **Supervisor** views stock, audits daily accounts and sees daily totals, but cannot create orders or modify stock/prices or take payments/print final receipts. Phase 3 order creation is limited to Admin/User; Account only finalises. The API enforces these restrictions server-side.

Only Admin may list, add, edit, disable, re-enable or reset staff accounts/passwords. There is no self-registration or password-recovery bypass; staff contact the Admin. Passwords are Argon2id PHC strings with random salt and never returned by the API. Five failed sign-in attempts lock an account for 15 minutes. Sessions use random opaque bearer tokens (only SHA-256 digests stored), 30-minute default sliding idle timeout and a 12-hour absolute limit. Adjust the idle timeout using `INFOFLEX_SESSION_MINUTES` (1–720). Role/access changes, password changes, disabling and resets revoke existing sessions. Authentication outcomes, lockouts, expiry, permission denials and sensitive account changes are audit logged without passwords or tokens.

### Optional demo data

On a **development database only**, `npm run db:seed` migrates and adds two demo products per applicable catalogue with example batches/prices/opening stock. Repeat runs skip existing SKUs. Do not seed a live store.

## Build and test

```powershell
npm ci
npm run typecheck
npm test
npm run build
```

`npm test` builds the TypeScript server and runs SQLite migration, ledger, catalog, configuration, credential, authentication, POS workflow, report reconciliation and CSV/XLSX import tests. The independent role × permission matrix explicitly tests all 17 permissions for all four roles and every declared HTTP endpoint, including public, authenticated, Admin-only and per-permission routes. A Chromium desktop UI smoke suite exercises staff management, product create/edit, stock-in, offline order retry and split-tender checkout. It runs via `npm run test:ui` when a compatible Chrome/Chromium is installed; set `INFOFLEX_TEST_BROWSER` to the browser executable path if needed. Run `npm run admin:init` only against a disposable or new database when practicing provisioning.

## Phase 3 POS and inventory

Admin can add/edit products and retail/wholesale prices, reorder levels, receive supplier stock, adjust stock, and preview/import CSV or XLSX product files. CSV/Excel import headers are case/space/underscore insensitive: `sku, kind, name, category, unit, barcode, retailPriceMinor, wholesalePriceMinor, reorderLevel, drugCategory, dosageForm, prescriptionOnly, weightG, volumeMl`. Prices are integer minor units. The preview rejects invalid rows, duplicate SKUs and incomplete required fields before a transactional import; imports never invent opening stock. Products are searchable by name, SKU or barcode. Pharmacy stock-in requires batch and expiry; sale checkout allocates available, unexpired lots FEFO. Stock screens show reorder/near-expiry alerts. A movement ledger row records every completed sale, purchase, return, write-off and adjustment.

Admin and User can save retail/wholesale orders; Account cannot create orders and instead finalises them, while Supervisor remains read-only for orders. Admin-only discounts require the `discounts.apply` permission. Payment supports cash, card, transfer and split tender. A successful tender atomically issues an invoice and deducts stock; receipts are available to Admin/Account. Account/Admin can process full or partial returns against an invoice, select a reason and refund method, and restock or write off the items.

If the server drops during order submission, the renderer retains a queued order on the device and retries on reconnect/periodically. Each order carries a random client idempotency key; the server stores its canonical request digest and replays the original saved-order response for an identical retry, rejecting a changed payload for that key. This tolerates a brief disconnection; it is not a durable offline database, payment queue, cross-device sync or long-term offline mode. Keep the client connected and signed in to sync.

## Phase 5 reporting and accounting

Admin, Account and Supervisor can view date-filtered daily/monthly account summaries: sales by retail/wholesale, payment and refund methods, returns, discounts, tax, net totals, expected/counted cash and cashier breakdowns. Monthly ranges include day-by-day tables and charts. Admin and Supervisor can record a one-time, immutable daily audit sign-off with cash counted and a note. Admin additionally sees current stock valuation, top sellers, low-stock and expiry reports. Reports export as CSV or XLSX, and the print dialog can save report pages as PDF.

Report totals are aggregated from invoices, payments, returns and return items. Cash expected is cash tendered minus cash refunds. Pharmacy valuation uses batch costs; Mart valuation uses weighted average purchase cost and flags stock without cost records.

## Scope and security notes

Phase 3 includes core product/pricing, stock, supplier receipt, saved-order, checkout/invoice and return workflows. Phase 4 adds Admin-managed receipt branding and tax settings, thermal/A4 print layouts, PDF-through-print-dialog export and duplicate-marked reprints. Purchase order approval, production Windows server packaging/installer, LAN discovery, offline payments and end-to-end signed licensing remain future work. Basic automatic/manual SQLite backups and an initial Admin mobile dashboard PWA are implemented; see `docs/phase9-status.md` for limitations. Do not expose unauthenticated HTTP to an untrusted network; configure/trust TLS for wider networks. SQLite capacity guidance is an estimate, not a measured benchmark.

## Repository map

| Path               | Purpose                                                                       |
| ------------------ | ----------------------------------------------------------------------------- |
| `shared/`          | Wire DTOs, role/permission contracts and shared English resources.            |
| `server/`          | API, session/auth logic, migrations, SQLite repositories and tests.           |
| `client/`          | Static React renderer, Electron shell and UI resources.                       |
| `tools/`           | Build steps for static assets and migration SQL.                              |
| `docs/database.md` | Schema, currency, migrations and operational constraints.                     |
| `logo-source.png`  | Supplied original brand artwork for login backdrop, logo and executable icon. |
