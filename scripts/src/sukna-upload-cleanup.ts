import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import pg from "pg";

const DEFAULT_GRACE_DAYS = 30;
const APPROVED_GRACE_DAYS = 30;
const DEFAULT_BATCH_LIMIT = 25;
const MAX_BATCH_LIMIT = 100;
const OBJECT_PATH = /^\/objects\/uploads\/[a-f0-9-]{8}-[a-f0-9-]{4}-[1-8][a-f0-9-]{3}-[89ab][a-f0-9-]{3}-[a-f0-9-]{12}$/i;
const SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

export function isSafeCleanupObjectPath(path: string): boolean {
  return OBJECT_PATH.test(path);
}

export type CleanupOptions = {
  execute: boolean;
  graceDays: number;
  limit: number;
  approvedGraceDays: number | null;
  approveProductionDeletion: boolean;
};

function parseBoundedInteger(value: string, name: string, min: number, max: number): number {
  if (!/^\d+$/.test(value)) throw new Error(`${name} must be a whole number.`);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error(`${name} must be between ${min} and ${max}.`);
  }
  return number;
}

export function parseCleanupOptions(args: string[]): CleanupOptions {
  let execute = false;
  let sawDryRun = false;
  let graceDays = DEFAULT_GRACE_DAYS;
  let limit = DEFAULT_BATCH_LIMIT;
  let approvedGraceDays: number | null = null;
  let approveProductionDeletion = false;
  const seen = new Set<string>();

  for (const arg of args) {
    if (arg === "--help") {
      throw new Error("Usage: pnpm --filter @workspace/scripts run sukna:cleanup-uploads -- [--dry-run | --execute] [--grace-days=1..365] [--limit=1..100] [--approve-grace-days=N] [--approve-production-deletion]");
    }
    if (arg === "--dry-run" || arg === "--execute" || arg === "--approve-production-deletion") {
      if (seen.has(arg)) throw new Error(`Duplicate option: ${arg}`);
      seen.add(arg);
      if (arg === "--dry-run") sawDryRun = true;
      if (arg === "--execute") execute = true;
      if (arg === "--approve-production-deletion") approveProductionDeletion = true;
      continue;
    }
    const match = arg.match(/^--(grace-days|limit|approve-grace-days)=(.+)$/);
    if (!match) throw new Error(`Unknown cleanup option: ${arg}`);
    const [, name, value] = match;
    if (seen.has(name)) throw new Error(`Duplicate option: --${name}`);
    seen.add(name);
    if (name === "grace-days") graceDays = parseBoundedInteger(value, name, 1, 365);
    if (name === "limit") limit = parseBoundedInteger(value, name, 1, MAX_BATCH_LIMIT);
    if (name === "approve-grace-days") approvedGraceDays = parseBoundedInteger(value, name, 1, 365);
  }

  if (sawDryRun && execute) throw new Error("Choose either --dry-run or --execute, not both.");
  if (execute && graceDays !== APPROVED_GRACE_DAYS) {
    throw new Error(`Destructive cleanup is currently approved only for ${APPROVED_GRACE_DAYS} days.`);
  }
  if (execute && approvedGraceDays !== graceDays) {
    throw new Error("Deletion requires --approve-grace-days=N matching the selected grace period.");
  }
  if (execute && !approveProductionDeletion) {
    throw new Error("Deletion is disabled unless --approve-production-deletion is supplied after explicit approval.");
  }
  if (!execute && (approvedGraceDays !== null || approveProductionDeletion)) {
    throw new Error("Approval flags are only valid with --execute.");
  }
  return { execute, graceDays, limit, approvedGraceDays, approveProductionDeletion };
}

type CleanupCandidate = {
  objectPath: string;
  purpose: "receipt" | "room-photo";
  expiresAt: string;
  sizeBytes: number;
};

type CleanupReport = {
  runId: string;
  dryRun: boolean;
  graceDays: number;
  cutoffAt: string;
  limit: number;
  eligibleCount: number;
  candidateCount: number;
  truncated: boolean;
  claimedSkippedCount: number;
  orderReferenceSkippedCount: number;
  activeReservationSkippedCount: number;
  candidates: CleanupCandidate[];
};

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured for the Sukna service.`);
  return value;
}

function storageObjectPath(objectPath: string): { bucketName: string; objectName: string } {
  if (!isSafeCleanupObjectPath(objectPath)) throw new Error("Invalid object path.");
  const privateDir = requiredEnv("PRIVATE_OBJECT_DIR").replace(/\/+$/, "");
  const id = objectPath.split("/").at(-1);
  const normalized = privateDir.startsWith("/") ? privateDir : `/${privateDir}`;
  const [, bucketName, ...prefixParts] = `${normalized}/uploads/${id}`.split("/");
  const objectName = prefixParts.join("/");
  if (!bucketName || !objectName) throw new Error("Invalid private storage location.");
  return { bucketName, objectName };
}

async function signStorageUrl(
  objectPath: string,
  method: "DELETE",
): Promise<string> {
  const storage = storageObjectPath(objectPath);
  const response = await fetch(`${SIDECAR_ENDPOINT}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: storage.bucketName,
      object_name: storage.objectName,
      method,
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`storage_http_${response.status}`);
  const result = await response.json() as { signed_url?: unknown };
  if (typeof result.signed_url !== "string") throw new Error("storage_url_invalid");
  const url = new URL(result.signed_url);
  if (url.protocol !== "https:" || url.hostname !== "storage.googleapis.com") throw new Error("storage_host_invalid");
  return url.toString();
}

async function removeStorageObject(objectPath: string): Promise<void> {
  const signedUrl = await signStorageUrl(objectPath, "DELETE");
  const response = await fetch(signedUrl, {
    method: "DELETE",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok && response.status !== 404) throw new Error(`storage_http_${response.status}`);
}

function safeErrorCode(error: unknown): string {
  const candidate = error && typeof error === "object" && "code" in error
    ? (error as { code?: unknown }).code : null;
  return typeof candidate === "string" && /^[A-Z0-9_]{1,24}$/.test(candidate)
    ? candidate
    : error instanceof Error && /^storage_(?:http_\d{3}|url_invalid|host_invalid)$/.test(error.message)
      ? error.message
      : "operation_failed";
}

async function queryPreview(
  pool: pg.Pool,
  graceDays: number,
  limit: number,
  runId: string,
): Promise<CleanupReport> {
  const cutoff = new Date(Date.now() - graceDays * 24 * 60 * 60 * 1000);
  const result = await pool.query(
    `select object_path, purpose, expires_at, size_bytes, claimed_order_id,
            cleanup_run_id, cleanup_reserved_at
     from sukna_uploads
     where purpose in ('receipt', 'room-photo')
       and expires_at <= now()
       and created_at <= $1
     order by created_at asc
     limit 5001`,
    [cutoff],
  );
  const rows = result.rows as Array<{
    object_path: string;
    purpose: "receipt" | "room-photo";
    expires_at: Date;
    size_bytes: number;
    claimed_order_id: string | null;
    cleanup_run_id: string | null;
    cleanup_reserved_at: Date | null;
  }>;
  const paths = rows.map((row) => row.object_path).filter(isSafeCleanupObjectPath);
  const referencedPaths = new Set<string>();
  if (paths.length) {
    const references = await pool.query(
      `select receipt_path, room_photo_path from sukna_orders
       where receipt_path = any($1::text[]) or room_photo_path = any($1::text[])`,
      [paths],
    );
    for (const row of references.rows as Array<{ receipt_path: string | null; room_photo_path: string | null }>) {
      if (row.receipt_path) referencedPaths.add(row.receipt_path);
      if (row.room_photo_path) referencedPaths.add(row.room_photo_path);
    }
  }
  const activeReservationCutoff = new Date(Date.now() - 2 * 60 * 60 * 1000);
  const claimedSkippedCount = rows.filter((row) => Boolean(row.claimed_order_id)).length;
  const activeReservationSkippedCount = rows.filter((row) =>
    !row.claimed_order_id && row.cleanup_reserved_at && row.cleanup_reserved_at > activeReservationCutoff,
  ).length;
  const orderReferenceSkippedCount = rows.filter((row) =>
    !row.claimed_order_id
    && !(row.cleanup_reserved_at && row.cleanup_reserved_at > activeReservationCutoff)
    && referencedPaths.has(row.object_path),
  ).length;
  const eligible = rows.filter((row) =>
    isSafeCleanupObjectPath(row.object_path)
    && !row.claimed_order_id
    && !(row.cleanup_reserved_at && row.cleanup_reserved_at > activeReservationCutoff)
    && !referencedPaths.has(row.object_path),
  );
  const candidates = eligible.slice(0, limit).map((row) => ({
    objectPath: row.object_path,
    purpose: row.purpose,
    expiresAt: new Date(row.expires_at).toISOString(),
    sizeBytes: Number(row.size_bytes),
  }));
  return {
    runId,
    dryRun: true,
    graceDays,
    cutoffAt: cutoff.toISOString(),
    limit,
    eligibleCount: eligible.length,
    candidateCount: candidates.length,
    truncated: eligible.length > limit || rows.length > 5000,
    claimedSkippedCount,
    orderReferenceSkippedCount,
    activeReservationSkippedCount,
    candidates,
  };
}

function validateReport(report: CleanupReport): void {
  if (!Array.isArray(report.candidates) || report.candidates.length > MAX_BATCH_LIMIT) {
    throw new Error("Cleanup preview returned an invalid batch.");
  }
  for (const candidate of report.candidates) {
    if (!isSafeCleanupObjectPath(candidate.objectPath)
      || !["receipt", "room-photo"].includes(candidate.purpose)
      || !Number.isInteger(candidate.sizeBytes)
      || candidate.sizeBytes < 1
      || candidate.sizeBytes > 10 * 1024 * 1024) {
      throw new Error("Cleanup preview returned an unsafe file reference.");
    }
  }
}

async function saveRun(pool: pg.Pool, report: CleanupReport, dryRun: boolean): Promise<void> {
  await pool.query(
    `insert into sukna_upload_cleanup_runs
       (id, dry_run, state, grace_days, "limit", cutoff_at, eligible_count,
        candidate_count, truncated, claimed_skipped_count,
        order_reference_skipped_count, active_reservation_skipped_count,
        candidates, started_at, finished_at)
     values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, now(), now())`,
    [
      report.runId,
      dryRun,
      "preview",
      report.graceDays,
      report.limit,
      report.cutoffAt,
      report.eligibleCount,
      report.candidateCount,
      report.truncated,
      report.claimedSkippedCount,
      report.orderReferenceSkippedCount,
      report.activeReservationSkippedCount,
      JSON.stringify(report.candidates),
    ],
  );
}

async function reserveCandidates(pool: pg.Pool, report: CleanupReport): Promise<CleanupCandidate[]> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await client.query(
      `select u.object_path, u.purpose, u.expires_at, u.size_bytes
       from sukna_uploads u
       where u.purpose in ('receipt', 'room-photo')
         and u.expires_at <= now()
         and u.created_at <= $1
         and u.claimed_order_id is null
         and (u.cleanup_run_id is null or u.cleanup_reserved_at < now() - interval '2 hours')
         and not exists (
           select 1 from sukna_orders o
           where o.receipt_path = u.object_path or o.room_photo_path = u.object_path
         )
       order by u.created_at asc
       for update skip locked
       limit $2`,
      [report.cutoffAt, report.limit],
    );
    const rows = result.rows as Array<{
      object_path: string;
      purpose: "receipt" | "room-photo";
      expires_at: Date;
      size_bytes: number;
    }>;
    const paths = rows.map((row) => row.object_path).filter(isSafeCleanupObjectPath);
    if (paths.length !== rows.length) throw new Error("Cleanup found an invalid file path.");
    await client.query(
      `update sukna_uploads
       set cleanup_run_id = $1::uuid, cleanup_reserved_at = now()
       where object_path = any($2::text[]) and claimed_order_id is null`,
      [report.runId, paths],
    );
    await client.query(
      `insert into sukna_upload_cleanup_runs
       (id, dry_run, state, grace_days, "limit", cutoff_at, eligible_count,
        candidate_count, truncated, claimed_skipped_count,
        order_reference_skipped_count, active_reservation_skipped_count,
        candidates, started_at)
       values ($1::uuid, false, 'running', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, now())`,
      [
        report.runId,
        report.graceDays,
        report.limit,
        report.cutoffAt,
        report.eligibleCount,
        paths.length,
        report.truncated,
        report.claimedSkippedCount,
        report.orderReferenceSkippedCount,
        report.activeReservationSkippedCount,
        JSON.stringify(rows),
      ],
    );
    await client.query("commit");
    return rows.map((row) => ({
      objectPath: row.object_path,
      purpose: row.purpose,
      expiresAt: new Date(row.expires_at).toISOString(),
      sizeBytes: Number(row.size_bytes),
    }));
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function finalizeRun(
  pool: pg.Pool,
  runId: string,
  state: "complete" | "partial",
  deletedPaths: string[],
  failedPaths: string[],
  claimedSkippedCount: number,
  orderReferenceSkippedCount: number,
): Promise<void> {
  await pool.query(
    `update sukna_upload_cleanup_runs
     set finished_at = now(), state = $2, deleted_count = $3, failed_count = $4,
         deleted_paths = $5::text[], failed_paths = $6::text[],
         claimed_skipped_count = claimed_skipped_count + $7,
         order_reference_skipped_count = order_reference_skipped_count + $8
     where id = $1::uuid and state = 'running'`,
    [runId, state, deletedPaths.length, failedPaths.length, deletedPaths, failedPaths, claimedSkippedCount, orderReferenceSkippedCount],
  );
}

async function runCleanup(): Promise<void> {
  const options = parseCleanupOptions(process.argv.slice(2));
  const databaseUrl = requiredEnv("DATABASE_URL");
  if (!/^postgres(?:ql)?:\/\//.test(databaseUrl)) throw new Error("DATABASE_URL is not a PostgreSQL URL.");
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 20_000,
    idleTimeoutMillis: 10_000,
    max: 2,
  });
  try {
    const runId = randomUUID();
    const report = await queryPreview(pool, options.graceDays, options.limit, runId);
    validateReport(report);
    if (!options.execute) {
      await saveRun(pool, report, true);
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }

    const candidates = await reserveCandidates(pool, report);
    const deletedPaths: string[] = [];
    const failedPaths: string[] = [];
    let skippedClaimedCount = 0;
    let skippedReferenceCount = 0;

    for (const candidate of candidates) {
      const client = await pool.connect();
      let stillReserved = false;
      try {
        const check = await client.query(
          `select u.object_path
           from sukna_uploads u
           where u.object_path = $1 and u.cleanup_run_id = $2::uuid
             and u.claimed_order_id is null
             and not exists (
               select 1 from sukna_orders o
               where o.receipt_path = u.object_path or o.room_photo_path = u.object_path
             )`,
          [candidate.objectPath, runId],
        );
        stillReserved = check.rowCount === 1;
        if (!stillReserved) {
          const status = await client.query(
            "select claimed_order_id from sukna_uploads where object_path = $1 and cleanup_run_id = $2::uuid",
            [candidate.objectPath, runId],
          );
          if (status.rows[0]?.claimed_order_id) skippedClaimedCount++;
          else skippedReferenceCount++;
          await client.query(
            "update sukna_uploads set cleanup_run_id = null, cleanup_reserved_at = null where object_path = $1 and cleanup_run_id = $2::uuid",
            [candidate.objectPath, runId],
          );
          continue;
        }
      } finally {
        client.release();
      }

      try {
        await removeStorageObject(candidate.objectPath);
        const deleted = await pool.query(
          `delete from sukna_uploads u
           where u.object_path = $1 and u.cleanup_run_id = $2::uuid
             and u.claimed_order_id is null
             and not exists (
               select 1 from sukna_orders o
               where o.receipt_path = u.object_path or o.room_photo_path = u.object_path
             )
           returning u.object_path`,
          [candidate.objectPath, runId],
        );
        if (deleted.rowCount === 1) deletedPaths.push(candidate.objectPath);
        else {
          skippedReferenceCount++;
          await pool.query(
            "update sukna_uploads set cleanup_run_id = null, cleanup_reserved_at = null where object_path = $1 and cleanup_run_id = $2::uuid",
            [candidate.objectPath, runId],
          );
        }
      } catch (error) {
        failedPaths.push(candidate.objectPath);
        await pool.query(
          "update sukna_uploads set cleanup_run_id = null, cleanup_reserved_at = null where object_path = $1 and cleanup_run_id = $2::uuid",
          [candidate.objectPath, runId],
        );
        process.stderr.write(`A reserved file was not removed (${safeErrorCode(error)}).\n`);
      }
    }

    const state = failedPaths.length || skippedClaimedCount || skippedReferenceCount ? "partial" : "complete";
    await finalizeRun(pool, runId, state, deletedPaths, failedPaths, skippedClaimedCount, skippedReferenceCount);
    process.stdout.write(`${JSON.stringify({
      runId,
      dryRun: false,
      graceDays: report.graceDays,
      limit: report.limit,
      eligibleCount: report.eligibleCount,
      candidateCount: candidates.length,
      deletedCount: deletedPaths.length,
      failedCount: failedPaths.length,
      claimedSkippedCount: report.claimedSkippedCount + skippedClaimedCount,
      orderReferenceSkippedCount: report.orderReferenceSkippedCount + skippedReferenceCount,
      state,
    }, null, 2)}\n`);
  } finally {
    await pool.end();
  }
}

const invokedDirectly = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invokedDirectly) {
  runCleanup().catch((error: unknown) => {
    process.stderr.write(`Sukna upload cleanup stopped safely (${safeErrorCode(error)}). Check the database connection and audit record; credentials and customer details were not printed.\n`);
    process.exitCode = 1;
  });
}
