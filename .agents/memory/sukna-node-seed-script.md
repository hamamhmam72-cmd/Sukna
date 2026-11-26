---
name: Sukna Node seed scripts
description: Running maintenance scripts that import workspace TypeScript packages under Node 24.
---

Run workspace maintenance scripts that import `@workspace` TypeScript packages through `tsx`, not `node --experimental-strip-types`, when package source uses extensionless relative imports.

**Why:** Node's strip-types mode did not resolve the workspace's extensionless directory and TypeScript imports; adding `.ts` extensions instead conflicted with the library's TypeScript build configuration.

**How to apply:** Put the script in the workspace package that owns its dependencies and run it with `tsx`. Keep shared library import paths compatible with the normal TypeScript build.
