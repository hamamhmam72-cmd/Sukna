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

Product prices are fixed per piece. An optional discount percentage is applied by
the server when an order is accepted. Leave stock quantity blank for made-to-order
items; a tracked quantity is checked and decremented atomically with each accepted
order. Visibility in the public catalog is separate from order availability.
Workshop staff can define up to ten wood-thickness options per product; the chosen
thickness is validated and saved with the order for the printable workshop sheet.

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
- Unclaimed guest receipt and room uploads use a 30-day grace period after their
  upload expiry, based on the workshop recommendation. Destructive execution is
  fixed to 30 days; previews can compare other windows. Product images and any
  path referenced by an order are never cleanup candidates.
- `POST /api/admin/uploads/cleanup-preview` is a protected, rate-limited dry run.
  It records an audit row and reports only random object paths, file purpose,
  expiry, size and counts—never customer names or phone numbers.
- The operator CLI defaults to dry-run and caps each batch at 100 files. A dry
  run leaves Storage objects untouched:

  ```sh
  pnpm --filter @workspace/scripts run sukna:cleanup-uploads -- --dry-run --grace-days=30 --limit=25
  ```

- Review recorded reports in `public.sukna_upload_cleanup_runs`. The audit stores
  only run metadata, aggregate counts and random object paths; it never stores
  customer names or phone numbers.
- Destructive cleanup is a manual operation only. After review and explicit
  workshop approval of the grace period and production deletion, invoke:

  ```sh
  pnpm --filter @workspace/scripts run sukna:cleanup-uploads -- --execute --grace-days=30 --limit=25 --approve-grace-days=30 --approve-production-deletion
  ```

  The script requires the approval flags even when the target environment is
  uncertain. There is no scheduled cleanup workflow, and deploying the API does
  not delete files.
- Order insertion claims referenced uploads atomically in PostgreSQL. Cleanup
  reserves candidates before calling Storage, and checks the claim and all order
  payload references again before removing metadata. Apply the schema change
  before running either preview or cleanup.
- Customer PII is limited to order name, phone, notes and optional room/receipt
  attachments. It is not placed in logs. Admin exports/deletions and a published
  retention/privacy policy still need a workshop-approved retention policy.

## Migrations

Supabase is an external database. Replit Publish does not apply this schema.
Apply reviewed changes to the intended Supabase environment explicitly; do not
silently switch the app to the provisioned Replit database. Apply this schema
before deploying the updated API, because checkout claim guards and cleanup
preview depend on the added columns, tables and functions. Applying the schema
does not delete any Storage objects.
