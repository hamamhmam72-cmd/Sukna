# Sukna Home Supabase setup

The app deliberately refuses order submission when Supabase is unconfigured.
The public API returns explicitly labelled reference designs until a valid project
is connected. These are illustrative designs and prices, not real stock or orders.

## One-time setup

1. Supply `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   and `SUPABASE_DATABASE_URL` through Replit Secrets. Never paste them into code.
2. Confirm the database is the intended Sukna Home Supabase project.
3. Apply `schema.sql` using that project's SQL editor, or run
   `pnpm --filter @workspace/scripts run sukna:setup` with the direct/session-pooler
   URI available in Secrets. The script creates only prefixed Sukna tables and its
   two storage buckets. It seeds example products only into an empty Sukna catalog.
4. Create the workshop user's email/password account in Supabase Authentication.
   Add that account's UUID to `public.sukna_admins(user_id)` using a trusted database
   administrator session. There is no public admin registration, default password,
   or automatic promotion of ordinary authenticated users.
5. Sign in at `/admin-portal`, review the sample products/prices, and configure the
   real CliQ alias and delivery notice. An empty CliQ alias disables CliQ checkout.

## Security boundaries

- Service role and database credentials are server-only.
- The anon key is a public client identifier used only for Supabase Auth.
- RLS denies direct customer/admin access to orders, membership, and upload metadata.
  The server verifies Supabase tokens and explicit admin membership for all admin
  APIs. Public tracking requires both the unguessable order ID and matching phone.
- Private receipt/room files are exposed to administrators only through expiring
  signed download URLs; product images alone are public.
- Public uploads are intentionally guest-capable for checkout, limited per IP,
  capped at 10 MB, restricted by MIME type and purpose, with random object names.
  Uploaded bytes travel directly to Supabase Storage, never through Express.
- Configure Supabase Auth's own email/password attempt limits, password rules,
  CAPTCHA and signup policy before publishing.
- In-process request quotas are a first-build limit, not a distributed rate limiter.
  Add a shared limiter before scaling to multiple server instances.
- A production retention process should delete unclaimed expired upload records
  and files; there is no automatic destructive cleanup job in this first build.
- Customer PII is limited to order name, phone, notes and optional room/receipt
  attachments. It is not placed in logs. Admin exports/deletions and a published
  retention/privacy policy still need a workshop-approved retention policy.

## Migrations

Supabase is an external database. Replit Publish does not apply this schema.
Apply reviewed changes to the intended Supabase environment explicitly; do not
silently switch the app to the provisioned Replit database.
