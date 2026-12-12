# Infoflex User Manual

## Scope and support status

This manual covers the implemented desktop workflow and currently available mobile/dashboard and backup foundation. Packaged desktop first-run Admin setup is GUI-based; direct source server bootstrap remains command-line. Licensing/activation is not production-ready, and the mobile PWA does not yet provide all desktop operations. Do not use those incomplete components as if they were delivered production features.

## Sign in and accounts

Enter the username and password supplied by the Admin. The server locks repeated failed sign-in attempts. Sign out when leaving a shared device. Admins create staff accounts under Staff Accounts and assign only the needed role. Passwords are stored as salted Argon2id hashes; never share passwords or use a shared staff login.

## Roles

- **Admin:** configuration, user and stock management, reports, backup and all ordinary operations.
- **Account:** payment processing, receipts, returns, and daily totals.
- **User:** product lookup, orders, and order slips.
- **Supervisor:** stock viewing, audit access, and daily totals.

The server checks permissions for every API action. Full matrix: [Role permissions](role-permissions.md).

## Sales and orders

Search by product name, SKU, or barcode, select retail/wholesale pricing as allowed, add quantities, and save the order. Account users can complete supported payment flows and issue receipts. Existing pending orders are available to finish. Use returns only for goods and payments actually returned; maintain the physical records required by your business.

## Inventory and reports

Admins maintain products, prices, stock adjustments, and imports; follow the on-screen validation and review imports before committing. Supervisors can view stock and audit information but cannot edit stock. Reports use the selected dates and available ledger records; reconcile totals against the cash/bank statements at day end.

## Admin mobile dashboard

On a phone connected to the server over trusted HTTPS, open `https://<server-name>/mobile` and install/add to home screen. Only Admin credentials are accepted by the mobile API. The current PWA shows daily/month-to-date sales and the licence countdown only. It does not yet provide mobile stock, order, return, reporting, or user-management screens. Use a trusted TLS certificate; never enter credentials over plain HTTP.

## Backups and recovery

The server creates a SQLite snapshot at each start and once at UTC midnight. The 30 most recent are stored in the sibling `backups` directory. Admins can create a backup from the app; the browser downloads it. Copy backups to protected off-device storage. To restore, stop the server first, then run `npm run db:restore -- /path/to/backup.sqlite`; the tool validates SQLite integrity and creates a safety copy of the existing database. Start the server and verify the store before resuming transactions.

## Licence status

The app may display server-calculated expiry countdown information if a valid expiry is configured. In this build, the Renew/Activate action is a placeholder; signed vendor activation, customer activation and licence issuance are not yet implemented. Contact the authorized vendor rather than editing the database.

## Troubleshooting

- **Cannot connect:** confirm the server is running, the URL/port is correct, and the firewall permits the configured network. Mobile requires HTTPS.
- **Sign-in blocked:** wait for the lockout interval or ask an Admin to review the account.
- **Backup error:** check free disk space, directory permissions, and that the database volume is healthy.
- **Expired licence or clock warning:** contact the authorized Admin/vendor; do not change the PC date to bypass licensing.
