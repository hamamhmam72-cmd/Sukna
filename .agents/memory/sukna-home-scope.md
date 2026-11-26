---
name: Sukna Home scope
description: User-confirmed product scope and database choice, distinct from the selected NORV cafe skills.
---

Sukna Home is an Arabic RTL furniture and custom-carpentry application, not the NORV
cafe operational platform. Its five categories are beds, office desks, bedroom sets,
wardrobes, and shoe cabinets. The current persistence decision is Replit-managed
PostgreSQL with Replit App Storage and no runtime dependency on Supabase keys; this
supersedes the earlier Supabase selection.

**Why:** The user explicitly requested moving the app's database and authentication
away from Supabase so the app works without external Supabase credentials.

**How to apply:** Preserve Sukna branding, Arabic RTL, furniture requirements, and
existing external Supabase data untouched. Use Replit PostgreSQL and App Storage for
new app runtime behavior. Apply general security and type-safety guidance without
importing cafe dashboards, Monk AI, or loyalty features.
