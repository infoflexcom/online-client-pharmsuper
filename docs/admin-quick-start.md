# Admin quick start

## First use

1. Install the server on a dedicated, backed-up PC and configure HTTPS before allowing LAN or mobile access. See `.env.example` and `docs/admin-mobile.md`.
2. In the packaged desktop app, choose “This PC hosts my store” and complete the GUI first-run Admin setup on the server PC. For direct server operation from source, create the first Admin with `npm run admin:init`. Both routes hash the password; there are no default credentials.
3. Start the service/app, sign in as Admin, then create named staff accounts with least-privilege roles and unique strong passwords.
4. Configure the store identity and receipt details. Verify the currency and tax settings before taking sales.
5. Create a manual backup from the Admin home header. Automatic backups run at server start and UTC midnight and are retained in `data/backups` (30 newest snapshots).
6. Test restoration only during a planned maintenance window with the server stopped. Run `npm run db:restore -- /absolute/path/to/backup.sqlite`; a pre-restore safety copy is retained alongside the live DB. Verify sign-in, reports, and a test transaction after restore.
7. Review the licence status and configure signed activation and renewal only when those Phase 7 activation services are deployed. Those routes are not implemented in this build.

## Recovery / security

- Keep backups on a separate protected volume or copy them off-site; local backups do not protect against disk failure, theft, or ransomware.
- Never email databases, credentials, TLS private keys, or session tokens in plain text.
- Revoke/rotate TLS certificates and Admin credentials after suspected exposure.
- Do not expose the service directly to the internet. Use a controlled VPN/private tunnel with HTTPS and firewall rules.
- See [role-permission matrix](role-permissions.md) before creating staff accounts.
