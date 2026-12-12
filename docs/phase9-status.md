# Phase 9 deliverables and validation status

## Implemented in this phase

- Backend regression suite includes unit/integration tests, API tests and full role/permission matrix; licence countdown and rollback tests persist from Phase 7.
- Consistent daily-at-start/UTC-midnight SQLite online snapshots, 30-generation retention, Admin manual backup/download and offline validated restore command with a safety copy.
- 50k-product / concurrent-client load harness, query/session write optimizations, and observed benchmark in `load-test-report.md`.
- Admin quick-start, user manual source/PDF, permission matrix, and security checklist.
- Windows Actions workflow now builds the NSIS client package and runs a silent install/uninstall smoke check on a clean hosted Windows runner.

## Not delivered / limitations

- The hosted Windows workflow now attempts to install, launch the packaged app in server mode, probe local health and first-run status, and uninstall. It is not a clean Windows 10/11 VM matrix, and the workflow has not run for these changes yet; no `.exe` has been validated in this turn. The packaged server runs only while the desktop app remains open; there is no Windows service installer.
- The package is not code-signed. A production Windows 10/11 interactive install/upgrade/uninstall test is outstanding.
- The licence-server README remains a boundary placeholder; no online licensing server/dashboard or vendor activation-code utility exists. Phase 7 activation is incomplete.
- The load run is short, synthetic, sandbox-specific and not a 25-client soak test on target Windows hardware; no production capacity guarantee follows from it.
- Backup restore is a documented offline CLI operation, not a restore wizard in the GUI. Verify restore and off-device backup policy in the deployment environment.

This status document deliberately distinguishes deliverables built here from requested acceptance checks that remain open.
