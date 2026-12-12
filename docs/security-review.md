# Security review checklist

Review before any production deployment; checked items describe implemented controls, not a third-party security certification.

- [x] Master and staff passwords use salted Argon2id hashes; there are no built-in default credentials.
- [x] Logs use allowlisted event codes and suppress raw exception data/credentials.
- [x] API permissions are enforced server-side; mobile routes separately require Admin role and HTTPS.
- [x] Mobile PWA service worker does not cache `/api/` responses; mobile bearer remains tab session scoped.
- [x] Database uses SQLite foreign keys, WAL, strict tables, full synchronous mode, trusted schema off, and extension loading disabled.
- [x] Backups use SQLite online backup API, restrictive directory mode where supported, and a 30-snapshot retention cap.
- [ ] TLS is optional for the main API; production must configure trusted TLS and disable untrusted plaintext LAN access.
- [ ] Mobile auth still uses the existing opaque session token; JWT refresh/rotation and optional 2FA are not implemented.
- [ ] Licence tokens are not yet signed/encrypted/activated end-to-end; vendor private-key lifecycle and revocation service are not deployed.
- [ ] There is no independent penetration test, Windows 10/11 clean-VM install test, signing certificate, or formal threat model.
- [ ] Backups are local by default and must be copied to encrypted off-device storage with tested recovery procedures.
- [ ] Full `npm audit` reports 12 development/build-tool advisories (11 moderate, 1 high, in the electron-builder/tooling dependency tree); `npm audit --omit=dev` reports 0 production dependency vulnerabilities. Reassess/fix the build-tool advisories before publishing installers.
- [ ] Mobile feature APIs beyond dashboard are not available; no device-registration/revocation flow exists.

## Secret handling

Keep TLS keys, signing keys, deployment secrets, and database snapshots outside the Git repository. Do not put secrets in `.env.example`, source maps, app bundles, command-line arguments, or logs. Only a vendor public verification key may ever ship in a client; no vendor signing private key should be packaged. Rotate credentials and keys after exposure.
