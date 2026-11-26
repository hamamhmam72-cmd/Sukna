---
name: Sukna upload retention
description: The user-approved retention period and safety boundary for abandoned guest uploads.
---

Use a 30-day grace period after upload expiry for unclaimed guest receipt and room uploads. Never remove product images or any object path referenced anywhere in an order payload.

**Why:** The user recommended a 30-day grace period for unclaimed receipts when approving the cleanup policy.

**How to apply:** Cleanup stays manual and dry-run by default. Destructive runs require explicit grace-period and production-deletion approval; never schedule cleanup without the user's approval.
