# Archived Supabase setup

Sukna Home no longer connects to Supabase. Its application database is Replit
PostgreSQL (`DATABASE_URL`), its product and order records use Drizzle, and file
uploads use Replit App Storage. No Supabase URL, key, or database password is
required by the running app.

The SQL file in this directory is retained only as historical reference. It is
not part of the current setup, is not applied by Replit, and must not be run as
part of the Replit PostgreSQL cutover. Existing Supabase data and files are left
untouched; this app does not copy, delete, or synchronize them.

For a new Replit development database, use:

```sh
pnpm --filter @workspace/db run push
pnpm --filter @workspace/scripts run sukna:seed
```

The seed is idempotent and inserts illustrative furniture designs only. Review
the sample prices and availability in `/admin-portal` before accepting real
orders. The admin login uses `ADMIN_EMAIL`, a new `ADMIN_PASSWORD` secret, and
the existing `SESSION_SECRET`.
