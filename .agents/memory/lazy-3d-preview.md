---
name: Lazy 3D preview loading
description: A development-preview discrepancy observed after adding lazy React Three Fiber dependencies.
---

An already-open proxied preview can report invalid-hook-call errors around a lazy
3D import while a fresh screenshot session renders normally. Do not assume either
observation alone represents every browser session.

**Why:** Adding the 3D/PDF dependency graph during an active development session
produced this discrepancy. After eager dependency pre-optimization was configured,
a fresh browser test on the actual proxied development URL passed the 3D finish,
lighting, customization and cart-reload journey without the error.

**How to apply:** Keep heavy lazy dependencies in the development dependency
pre-optimization list. When the discrepancy recurs, compare fresh proxied and
already-open sessions and inspect module generations before changing component
hook logic. The initial cause was not conclusively isolated; do not state that
every invalid-hook-call is a cache problem.
