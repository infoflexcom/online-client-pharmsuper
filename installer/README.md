# Windows installation and packaging

Build the x64 interactive Setup.exe on a Windows runner with `npm run package:win`. The Windows Actions workflow builds it, silently installs the package on its clean hosted Windows runner, starts the installed desktop app in server mode, probes local API readiness and first-run status, then silently uninstalls it. Run that workflow manually or push a `v*` tag. The artifact is `Infoflex-Setup-<version>.exe`.

The installer is per-machine, allows choosing its installation directory, derives the executable icon from `logo-source.png`, creates Start Menu/desktop shortcuts, and offers to launch after installation. The first launch presents a GUI choice: host the store on this PC or connect to an existing HTTP/HTTPS server origin. In host mode, the Electron desktop app launches the bundled local Node/Electron server with a per-user data directory. The app's first-run screen creates the store name and first Admin account through a one-time loopback-only setup endpoint; credentials are Argon2id-hashed. No terminal interaction is needed for that app bootstrap.

## Operational limits

The local server process currently runs while the desktop app is open; this package does **not** install a Windows background service. Do not treat a closed Admin desktop as a continuously available LAN server. A remote/client installation can select its server origin at first launch, but online/offline activation, license setup, network discovery, installer prerequisite flows, service/firewall setup, and the production-grade installer/license master-password pages are not implemented. Configure HTTPS for any untrusted network; plain HTTP is suitable only for isolated trusted LAN use. The first-run web bootstrap is loopback-restricted, but there is no packaged Windows service manager or service recovery policy.

The workflow's hosted runner smoke is not a Windows 10/11 VM matrix, and this Linux workspace cannot compile or inspect the `.exe` itself. Authenticode signing is not configured. Do not distribute as a production multi-PC server service until those controls and Windows 10/11 manual/upgrade tests are completed.
