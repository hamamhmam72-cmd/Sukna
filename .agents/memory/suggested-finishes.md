---
name: Suggested product finishes
description: Canonical finish IDs, category defaults, and safe legacy behavior for product color suggestions.
---

Use the shared allowlisted finish palette for both storefront and server validation. Persist only finish IDs; derive the Arabic name and HEX on the server. Treat a missing/null product list as category defaults for older or imported products, while an explicit empty list means no suggested finishes.

**Why:** existing and imported products must keep useful options, while admins still need to intentionally clear suggestions and orders must not trust client-provided names or colors.

**How to apply:** preserve this distinction when changing product forms, catalog imports, order snapshots, or migrations.
