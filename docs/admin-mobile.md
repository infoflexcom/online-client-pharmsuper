# Admin mobile access (Phase 8 status)

## Current implementation

The server serves an installable PWA at `/mobile` with a logo icon, responsive sign-in and a live daily/month-to-date sales dashboard. The dedicated `/api/mobile/login` and `/api/mobile/dashboard` endpoints require TLS; login permits only the `ADMIN` role and immediately revokes the newly created session if another role tries. Dashboard access repeats the role check at the API boundary. Login attempts are rate-limited by remote address, and bearer tokens stay in tab session storage. API responses are not service-worker cached. The mobile dashboard consumes the Phase 7 server-calculated licence countdown and records a daily MOBILE notification ledger entry.

This is an initial mobile foundation, **not** the full feature set requested. Inventory/price/goods management, mobile order entry, returns approval, reports and user management are not implemented in the PWA. The Renew button is informational only. Refresh-token JWT rotation, optional 2FA, mobile-device registration/revocation, QR provisioning, push notifications, and a phone-hotspot pairing mode are also not implemented. The existing server session bearer is short-lived/idle-expiring but is not a JWT and has no refresh flow.

## TLS and connectivity

PWA installation and credential entry are blocked by the mobile API unless served over HTTPS. Configure the existing server TLS certificate/key settings (`INFOFLEX_TLS_CERT_PATH` and `INFOFLEX_TLS_KEY_PATH`) for a trusted certificate; do not send credentials over plain HTTP. For internet access, prefer a managed private overlay such as Tailscale or a properly configured Cloudflare Tunnel with access policy; do not expose the database or an unauthenticated API directly. HTTPS port-forwarding requires a trusted domain certificate, router/firewall configuration, and a security review; it is not automatically configured by this app.

For LAN access, place the phone and server on the same trusted Wi-Fi and browse to the server's HTTPS origin followed by `/mobile`. QR display/pairing is not yet implemented, so the URL must currently be entered manually. A phone hotspot could be a fallback only if the server PC joins the phone's hotspot and the phone browser can reach the server's hotspot-assigned IP; captive/NAT/firewall behavior varies by device. Bluetooth PAN is not practical for this web app: it requires OS-level pairing/network support and does not provide a dependable browser-accessible IP path. No hotspot pairing automation is included yet.

## Installing

Open the HTTPS `/mobile` URL in Safari (iOS) or Chrome (Android), then use the browser's Add to Home Screen / Install action. The service worker caches only the PWA shell and icon; it never caches API responses or credentials. The PWA requires a secure browser context (HTTPS, except localhost).
