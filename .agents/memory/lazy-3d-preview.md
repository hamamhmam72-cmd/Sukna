---
name: Lazy 3D preview loading
description: A development-preview discrepancy observed after adding lazy React Three Fiber dependencies.
---

An already-open proxied preview can report invalid-hook-call errors around a lazy
3D import while a fresh screenshot session renders normally. Do not assume either
observation alone represents every browser session. Avoid acquiring a WebGL context
only to probe support: an unreleased probe can consume the browser's limited
context slots when the viewer mounts repeatedly.

**Why:** Adding the 3D/PDF dependency graph during an active development session
produced this discrepancy. Eager dependency pre-optimization did not conclusively
remove invalid-hook errors from every existing preview session. A fresh browser
test on the actual proxied development URL passed the 3D finish, lighting,
customization and cart-reload journey. A later defensive pass also removed an
unreleased WebGL context probe and isolated scene errors with local fallbacks.

**How to apply:** Keep heavy lazy dependencies in the development dependency
pre-optimization list, do not allocate probe WebGL contexts, and isolate the Canvas
with its own error boundary and usable non-3D fallback. When the discrepancy
recurs, compare fresh proxied and already-open sessions and inspect module
generations before changing component hook logic. The original invalid-hook-call
cause was not conclusively isolated; do not state that every such error is a cache
problem.
