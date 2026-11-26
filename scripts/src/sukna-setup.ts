import { readFile } from "node:fs/promises";
import pg from "pg";

const connectionString = process.env.SUPABASE_DATABASE_URL;
if (!connectionString || !/^postgres(?:ql)?:\/\//.test(connectionString)) {
  throw new Error("A valid SUPABASE_DATABASE_URL must be configured in Secrets.");
}
const pool = new pg.Pool({
  connectionString, connectionTimeoutMillis: 10000,
  // Supabase provides TLS; use the system certificate trust store.
  ssl: { rejectUnauthorized: true },
});
try {
  const sql = await readFile(new URL("../../artifacts/api-server/supabase/schema.sql", import.meta.url), "utf8");
  await pool.query(sql);
  process.stdout.write("Sukna schema applied. Review the initial reference designs and prices in admin.\n");
} catch {
  process.stderr.write("Sukna setup failed. Check the project connection and database permissions; credentials were not logged.\n");
  process.exitCode = 1;
} finally { await pool.end(); }
