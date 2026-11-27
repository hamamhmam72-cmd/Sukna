---
name: Showroom preference scope
description: Persistence scope for selected finishes and furniture dimensions.
---

Keep the customer's most recently chosen showroom finish as a global preference, but store customized furniture dimensions per product.

**Why:** Measurements chosen for one furniture item should not unexpectedly prefill another product with different sizing.

**How to apply:** Use the stable product identifier as the dimension-preference scope; do not reuse one product's custom measurements for another.
