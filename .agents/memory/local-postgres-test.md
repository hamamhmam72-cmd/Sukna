---
name: Local PostgreSQL tests
description: Environment-specific note for running temporary PostgreSQL instances in this Replit workspace.
---

When starting a local PostgreSQL server in this Replit environment, specify a private Unix socket directory such as `/tmp` with `-k /tmp`; the default `/run/postgresql` directory may not exist.

**Why:** PostgreSQL startup can fail before accepting test connections if its default socket lock-file directory is missing.

**How to apply:** For isolated database integration tests, use a temporary cluster and explicitly set both the loopback TCP host and a writable socket directory.
