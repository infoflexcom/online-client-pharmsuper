# Requirements traceability audit — Prompt 0 and Phases 1–9

**Audit date:** 2026-12-12. This audit is based on prompts still present in this conversation/session memory, repository docs, code, and tests. The exact original text of Prompt 0 and the full Phase 1–4 prompts is not available in the current conversation context. Their rows below are reconstructed from README/test coverage, not claimed as verbatim or exhaustive. Phase 6–9 rows use the retained request text. Phase 5 is summarized in retained session context and README. A complete audit of absent source text cannot be certified; supply those original prompts to close the source gap.

**Status rule:** `Done` only means implementation and listed automated check were actually run in this workspace. `Partial` means some code exists but the full acceptance criterion or proof is missing. `Missing` means no implementation/proof was found. “Fix every Partial/Missing” is not claimed: many rows require unavailable installer/activation services, Windows VMs, or original prompt text. The table intentionally preserves those gaps rather than fabricating completion.

## Traceability table

| Requirement | Phase | Status | Implemented location | Proof run / manual step |
|---|---:|---|---|---|
| Prompt 0: original baseline/product scope and acceptance criteria | Prompt 0 | Missing | Original Prompt 0 text is not in the available context; README describes Infoflex as a POS/inventory app | Cannot prove completeness without the exact prompt |
| Windows-first pharmacy/supermarket POS and inventory foundation | 1* | Partial | `README.md`; `client/`, `server/`, `shared/` | `npm run typecheck`, `npm test` passed; Windows release acceptance is unverified |
| Electron client, Node/TypeScript server, same-origin REST API, server-owned SQLite database | 1* | Done | `client/electron/main.cts`, `server/src/http/api.ts`, `server/src/db/connection.ts` | `npm test` passed; API and DB suites ran |
| Pharm, Mart and Pharm-Mart editions; currency/settings stored on first migration | 1* | Done | `server/migrations/001_store.sql`, `server/src/config.ts`, `server/src/db/settings.ts` | edition/settings tests in `npm test` passed |
| Versioned migration checksums, strict schema, foreign keys, WAL, no demo seed by default | 1* | Done | `server/src/db/migrate.ts`, `server/migrations/`, `server/src/db/connection.ts` | migration test suite passed in `npm test` |
| LAN client connects to server; desktop shell isolates renderer and rejects navigation | 1* | Partial | `client/electron/main.cts`, `client/src/session.ts`, `README.md` | build/typecheck passed; no LAN/Windows desktop smoke run in this audit |
| Admin first-run setup, no defaults/public registration, salted Argon2id passwords | 2* | Done | `server/src/auth/setup.ts`, `server/src/auth/users.ts`, `server/src/db/credentials.ts` | credential/auth tests passed in `npm test` |
| Roles and permissions enforced by API for all four roles | 2* | Done | `server/src/auth/permissions.ts`, `server/src/http/api.ts` | role × permission × endpoint matrix passed in `npm test` |
| Admin account lifecycle, staff password resets, session revocation, account lockouts, audit | 2* | Done | `server/src/auth/sessions.ts`, `server/src/auth/users.ts`, `server/src/auth/audit.ts` | auth tests passed in `npm test` |
| Product CRUD/search, prices, suppliers, stock adjustments, import preview/commit, batches/expiry | 3* | Done | `server/src/db/pos.ts`, `server/src/db/products.ts`, migrations, `client/src/Workbench.tsx` | catalog and POS test suites passed in `npm test` |
| Orders, idempotent retry, retail/wholesale, split tender, invoices, refunds/returns, FEFO | 3* | Done | `server/src/db/pos.ts`, `shared/src/`, `client/src/Workbench.tsx` | transaction/POS/record tests passed in `npm test` |
| Desktop workflow remains usable if UI actions match server permission grants | 3* | Partial | `client/src/Workbench.tsx`, `client/src/Accounts.tsx`, `client/src/main.tsx` | backend role tests passed; Playwright UI suite was not run here because Chrome is unavailable |
| Receipt identity/tax settings, currency rendering, print sizes, duplicate reprints | 4* | Done | `server/src/db/settings.ts`, `shared/src/receipt.ts`, `client/src/Workbench.tsx` | receipt tests passed in `npm test`; print dialog not manually exercised |
| Receipt printing to a thermal printer / PDF export via print dialog | 4* | Partial | `client/src/Workbench.tsx`, `client/src/styles.css` | renderer/receipt tests passed; physical printer and print-to-PDF were not run |
| Reporting: account totals, audit signoff, inventory valuation, charts/exports | 5 | Partial | `server/src/db/reports.ts`, `client/src/Reports.tsx`, README Phase 5 section | report summary/audit tests run in `npm test`; manual chart/export review not run in this audit |
| Phase 5 historical completion marker | 5 | Partial | Session history only | Historical marker is not an acceptance test; does not establish current Phase 9 completion |
| One-file Windows wizard, welcome and mandatory master-password gate with salted verification, retries/delay | 6 | Partial | `installer/electron-builder.yml`, `client/electron/startup.html`, `client/src/main.tsx`; first-run Admin password is hashed, but installer master-password gate/retry/delay is absent | Typecheck/backend tests passed; hosted Windows installer build/install/first-run health/uninstall smoke passed in run [48969411754](https://github.com/infoflexcom/online-client-pharmsuper/actions/runs/48969411754); missing master-password gate remains |
| Phase 6 prerequisite status/download/checksum/retry/offline installer workflow | 6 | Missing | No implementation found | No test |
| Phase 6 Server/Client mode, edition/store/Admin/currency/account/license pages | 6 | Missing | Basic NSIS packaging only; `installer/README.md` records gaps | No test |
| Phase 6 Windows server service install, consent firewall, shortcuts, launch and license summary | 6 | Missing | No service/bootstrap code; `installer/installer.nsh` lifecycle hook only | No Windows VM test |
| First-launch GUI host/client selection and server-origin validation | 6 | Partial | `client/electron/startup.html`, `client/electron/preload.cts`, `client/electron/main.cts` | Typecheck and build passed; no GUI/Windows interaction test run |
| GUI-safe first Admin provisioning, limited to local loopback and one-time only | 6 | Partial | `/api/setup/status` and `/api/setup/initialize` in `server/src/http/api.ts`; `FirstRunSetup` in `client/src/main.tsx` | HTTP API test verified local setup, Argon2-backed initialization and second-run rejection; no packaged Windows run |
| Phase 6 Client LAN discovery/IP test and server info retrieval | 6 | Missing | First-launch client selection accepts a manually typed HTTP/HTTPS server origin; no discovery or server info summary | No LAN discovery test |
| Phase 6 silent uninstall, repair, in-place upgrade preserving DB | 6 | Partial | NSIS config and uninstall data preservation settings in `installer/electron-builder.yml`; hosted smoke in `.github/workflows/tests.yml` builds, silently installs, starts packaged server, verifies health and first-run status, then silently uninstalls | Windows build/install/health/first-run/uninstall smoke passed on hosted runner in run [48969411754](https://github.com/infoflexcom/online-client-pharmsuper/actions/runs/48969411754); repair and in-place upgrade/data-preservation remain untested |
| Phase 6 logo app/installer icon | 6 | Partial | `tools/build-client.mjs`, `logo-source.png`, `installer/electron-builder.yml` | `npm run build` generated icon; Windows executable icon not inspected |
| Expiry countdown uses UTC server date and handles 30→0, expired, color breakpoints | 7 | Done | `server/src/db/licence.ts`, `client/src/main.tsx`, `client/pwa/mobile.js` | countdown tests for all days/colors/rollback passed in `npm test` |
| Persisted last-seen date rejects wall-clock rollback | 7 | Done | `server/src/db/licence.ts`, migration 009 | rollback unit test passed in `npm test` |
| Recompute at server startup and UTC midnight | 7 | Partial | `server/src/main.ts` | code inspected; no fake-clock scheduler integration test or midnight restart test run |
| Expiry blocks normal API operations while allowing narrow export/status/order-finalization paths | 7 | Partial | `server/src/http/api.ts` | no dedicated expiry-gate integration tests; existing countdown unit tests do not prove full route lock behavior |
| Let sale already in progress finish safely at expiry | 7 | Partial | finalization endpoint is exempted in `server/src/http/api.ts` | no test proving only checkout begun before expiry can finalize; the exemption may permit any pending order |
| Master-password vendor reactivation, validity range renewal, signed/encrypted token storage | 7 | Missing | no activation routes/keys; `licence-server/README.md` states service is absent | no test; renewal UI currently alerts that activation is not configured |
| Admin countdown banner and login popup; staff hidden unless notify_staff | 7 | Partial | `server/src/http/api.ts`, `client/src/main.tsx`, `server/migrations/009_licence_countdown.sql` | backend permission tests ran; no UI test for popup cadence, banner, or staff visibility configurations |
| Audit daily notification per channel; dashboard/mobile banner | 7 | Partial | `licence_notifications`, API dashboard/status, PWA | DB/API code exists; no test for once-per-day login/mobile notifications or audit channel completeness |
| Email/SMS/push, vendor details and renewal methods from seven days | 7 | Missing | No notification providers/settings/renewal data | no test |
| Signed online service, vendor web dashboard, activation issuance/extension/revocation | 7 | Missing | `licence-server/README.md` only | no implementation/test |
| Offline request/activation codes, Ed25519/RSA vendor tool, public key only in app | 7 | Missing | No signing or activation-code tool/key management | no test |
| max_client_pcs / max_concurrent_users enforcement and Admin device/session controls | 7 | Missing | schema has some licence/device fields, but no enforcement endpoints/UI | no enforcement test |
| Installable Admin PWA with logo icon, HTTPS-only mobile API and Admin-only mobile login | 8 | Partial | `client/pwa/`, `server/src/http/static.ts`, `/api/mobile/*` in `server/src/http/api.ts` | API role matrix rejects non-Admin mobile requests over HTTP; static PWA assets served; successful HTTPS session not tested |
| LAN QR pairing, internet tunnel/GUI steps, hotspot pairing flow | 8 | Partial | `docs/admin-mobile.md` describes manual URL and network options | no QR or hotspot automation; no connectivity test |
| Mobile daily/monthly dashboard | 8 | Partial | `GET /api/mobile/dashboard`, `client/pwa/mobile.js` | not directly integration-tested through HTTPS in this run |
| Mobile stock/prices/import/orders/returns/reports/users | 8 | Missing | PWA explicitly documents these as unavailable | no test |
| Mobile licence countdown banner and daily in-app notification, Renew screen shortcut | 8 | Partial | PWA dashboard reads server countdown and writes MOBILE notice; Renew alerts placeholder | no mobile UI cadence test; activation screen absent |
| Mobile TLS, short-lived JWT+refresh, optional 2FA, device revoke, API rate limit | 8 | Partial | HTTPS guard, opaque server session, in-memory login rate limiter | code path tests include HTTP rejection; JWT refresh/2FA/device registration absent; rate-limit boundary not explicitly tested |
| Full automated unit/API/role/licence tests | 9 | Partial | `server/test/*.test.ts`, GitHub workflow | `npm test`: **38 passed, 0 failed**; coverage remains incomplete for activation/expiry routes/mobile HTTPS |
| Windows installer smoke on clean Windows 10/11 VM, Server and Client | 9 | Missing | `.github/workflows/tests.yml` runs a hosted Windows installer build/install/first-run/health/uninstall smoke and uploads diagnostic artifacts | hosted Windows smoke passed in run [48969411754](https://github.com/infoflexcom/online-client-pharmsuper/actions/runs/48969411754); this is not a Windows 10/11 VM matrix, and no separate Server installer exists |
| Daily automatic and manual backup/restore | 9 | Partial | `server/src/db/backup.ts`, `server/src/db/restore.ts`, API, `server/src/main.ts`, Admin backup button | backup and offline restore tests passed in `npm test`; restore is CLI, not GUI, and daily scheduler was not clock-tested |
| Load test: 50,000 products / 25 clients and >1s response point | 9 | Done | `tools/seed-load-test.mjs`, `tools/load-test.mjs`, `docs/load-test-report.md` | executed in sandbox; 25 clients p95 349 ms/max 542 ms, 0 failures; first >1s at 75 clients in this synthetic setup |
| Deliver Server + Client `Setup.exe` | 9 | Missing | CI packaging config only; client-only packaging | no executable built or hosted artifact retrieved; server service packaging absent |
| Licence server and vendor activation-code tool | 9 | Missing | `licence-server/README.md` | no software/test |
| User manual PDF | 9 | Done | `docs/user-manual.md`, `docs/user-manual.pdf`, `tools/build-user-manual-pdf.py` | PDF generator ran successfully; PDF exists |
| Admin quick-start and role/permission table | 9 | Done | `docs/admin-quick-start.md`, `docs/role-permissions.md` | content generated from source role grants; no external review conducted |
| Final security review checklist (secrets, logs, hash-only master password, TLS) | 9 | Partial | `docs/security-review.md` | checklist created; explicitly lists unresolved TLS/licensing/mobile controls; not an independent security audit |
| Dependency vulnerability review | 9 | Partial | `package-lock.json`, `docs/security-review.md` | `npm audit --omit=dev`: 0 vulnerabilities; full `npm audit`: 12 dev/build tool advisories (11 moderate, 1 high) |

\* Phase 1–4 labels are inferred from repository documentation because their exact original prompt text is not present in this context. Prompt 0 and Phase 1–4 cannot be certified complete or exhaustive until their exact original requirements are supplied.

## Placeholder, TODO, stub, mock, and hard-coded-value inventory

Repository scan performed with `grep -RniE 'TODO|FIXME|placeholder|not implemented|stub|mock|not configured|coming soon|future work|window\.alert|hard.?coded'` (excluding dependencies/build output/PDF). No `TODO`, `FIXME`, `mock` implementation, or `stub` function token was found in executable source. The following explicit incomplete/placeholder behavior was found:

| Location | Item | Impact |
|---|---|---|
| `client/src/main.tsx` | Renew/Activate and Renew now buttons call `window.alert` saying activation is not configured | Phase 7 renew cannot activate a license |
| `client/pwa/mobile.js` | Mobile Renew button calls `alert('Licence renewal is not configured yet.')` | No mobile renewal flow |
| `installer/installer.nsh` | Only custom uninstall lifecycle hook; no server setup wizard/bootstrap logic | Phase 6 server installation incomplete |
| `licence-server/README.md` | Explicit separate licence-server boundary placeholder | no online activation/vendor dashboard |
| `client/pwa/mobile.html` and `client/pwa/mobile.js` | Mobile-tools card documents missing management flows | PWA only dashboard/countdown |
| `docs/*` and `installer/README.md` | Incomplete scope warnings and placeholders described above | Documentation accurately marks gaps; not implementations |

Hard-coded/default values found in application policy, demo data, build tooling, and PWA configuration (not necessarily defects):

| Location | Values / constants | Context |
|---|---|---|
| `server/src/config.ts`, `.env.example`, `client/electron/main.cts` | edition `PHARM_MART`, currency `NGN`, port `4310`, session idle `30` minutes; local client default server is machine hostname and port `4310` | server defaults can be environment-configured; currency fallback in PWA is display-only |
| `server/src/auth/sessions.ts`, `server/src/auth/validation.ts` | lock at 5 failures for 15 minutes; absolute session cap 12 hours; refresh-write threshold 60 seconds; bearer is 32 random bytes/43 base64url chars; username 3–40, display name max 80, password 12–128 chars | fixed security policy/validation values |
| `server/src/db/credentials.ts` | Argon2id random 16-byte salt, memory 65,536 KiB, time cost 3, parallelism 1 | fixed password-hash cost parameters |
| `server/src/db/connection.ts` | SQLite busy timeout 5,000 ms | fixed DB policy |
| `server/src/http/api.ts` | JSON request body max 3,000,000 bytes; mobile login throttle 8 failures/IP/60 seconds; IDs max 16 digits; backup filename max 100 chars | fixed request/security limits; mobile throttle stored in process memory and resets on restart |
| `server/src/db/pos.ts` | search query max 80 chars and result limit 100; order max 200 lines; import max 2,000 rows; supplier/order text limits; FEFO/date checks; invoice prefixes and random 4-byte suffix | fixed domain validation and numbering rules |
| `server/src/db/reports.ts`, `server/src/http/api.ts` | report range maximum 3,660 days; top sellers limit 20; near-expiry window 90 days; JSON/XLSX upload limits | fixed report/query policy |
| `server/src/db/settings.ts` and migrations | names/address/phone/tax/footer limits; tax 0–10,000 basis points; edition, currency and minor-digit enum/ranges | fixed schema and validation constraints |
| `server/src/db/backup.ts` | 30 backups retained; backup folder name and filename prefix | fixed retention policy |
| `server/src/db/licence.ts` | warning boundaries 30/14/7/0 days; UTC midnight/calendar-day arithmetic | matches the supplied countdown rule; not configuration-driven |
| `client/pwa/mobile.js` | fallback currency `NGN`, 2 minor digits, 60-second refresh interval | fallback is replaced by server response; polling interval fixed |
| `client/pwa/manifest.webmanifest`, `client/pwa/mobile.css` | display name, colors, root scope, responsive breakpoints, spacing, dimensions | product branding and layout constants |
| `server/src/db/seed.ts` | four sample product names/SKUs, dates, prices, quantities and barcode examples | opt-in demo fixtures only; do not use as production data |
| `tools/build-client.mjs` | logo crop coordinates, chroma/alpha thresholds, icon dimensions | deterministic conversion based on `logo-source.png` |
| `tools/seed-load-test.mjs`, `tools/load-test.mjs` | 50,000 synthetic products, 25 default clients, 60-second default run, 15-second per-request timeout | opt-in load-test harness; client count and duration may be overridden |
| UI CSS and chart/receipt code | layout pixel/rem values, chart geometry, receipt paper widths, color values | presentational design constants, not stored business configuration; enumerated throughout `client/src/styles.css` and `client/pwa/mobile.css` |

The preceding table enumerates configuration/security/business/build values surfaced by the source scan; it does not reproduce every CSS declaration, date-format regex, HTTP status code, SQL literal, color component, or test fixture integer as a separate row. Those remain literal source constants and are discoverable by searching the listed modules. Thus an exhaustive token-by-token hard-coded literal catalogue is not represented as complete.
## Remediation disposition

This audit did not silently change any `Missing` or `Partial` requirement to `Done`. The missing Windows tools/VM, absent exact earlier prompts, licensing private-key governance and server deployment constraints make a safe, verified completion impossible in this audit turn. Activation placeholders and feature gaps remain explicitly listed above; removing their warning dialogs without implementing activation would hide, not fix, the requirement. See `docs/phase9-status.md` and `docs/security-review.md` for deployment risks.
