# Licence service boundary

A separate licence service is not yet implemented. The shop server keeps its local licence/device schema but has no public licence endpoint, keys or signing secrets in the repository. A future licensing service must never open a shop's SQLite file. No external licensing service is needed for the Phase 2 authentication and account-management features.
