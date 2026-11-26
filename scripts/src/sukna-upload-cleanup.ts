import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import pg from "pg";

const DEFAULT_GRACE_DAYS = 30;
const APPROVED_GRACE_DAYS = 30;
const DEFAULT_BATCH_LIMIT = 25;
const MAX_BATCH_LIMIT = 100;
const OBJECT_PATH = /^(receipt|room-photo)\/[a-f0-9-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$/;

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
  // This flag is required for every destructive run. The script cannot reliably
  // infer whether a supplied database URL points to a production project.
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

function parseReport(value: unknown): CleanupReport {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Database returned an invalid cleanup report.");
  const report = value as Record<string, unknown>;
  if (typeof report.runId !== "string" || !/^[a-f0-9-]{36}$/.test(report.runId)
      || typeof report.dryRun !== "boolean"
      || typeof report.graceDays !== "number"
      || !Number.isFinite(report.graceDays)
      || typeof report.cutoffAt !== "string"
      || !Number.isFinite(Date.parse(report.cutoffAt))
      || typeof report.limit !== "number"
      || typeof report.eligibleCount !== "number"
      || !Number.isSafeInteger(report.eligibleCount)
      || report.eligibleCount < 0
      || typeof report.candidateCount !== "number"
      || !Number.isSafeInteger(report.candidateCount)
      || report.candidateCount < 0
      || typeof report.truncated !== "boolean"
      || typeof report.claimedSkippedCount !== "number"
      || !Number.isSafeInteger(report.claimedSkippedCount)
      || typeof report.orderReferenceSkippedCount !== "number"
      || !Number.isSafeInteger(report.orderReferenceSkippedCount)
      || typeof report.activeReservationSkippedCount !== "number"
      || !Number.isSafeInteger(report.activeReservationSkippedCount)
      || !Array.isArray(report.candidates)
      || report.candidates.length > MAX_BATCH_LIMIT
      || report.candidateCount !== report.candidates.length) {
    throw new Error("Database returned an invalid cleanup report.");
  }
  const candidates = report.candidates.map((candidate): CleanupCandidate => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) throw new Error("Database returned an invalid file reference.");
    const file = candidate as Record<string, unknown>;
    const purpose = typeof file.objectPath === "string" ? file.objectPath.split("/")[0] : null;
    if (typeof file.objectPath !== "string" || !isSafeCleanupObjectPath(file.objectPath)
        || (purpose !== "receipt" && purpose !== "room-photo")
        || file.purpose !== purpose
        || typeof file.expiresAt !== "string" || !Number.isFinite(Date.parse(file.expiresAt))
        || !Number.isInteger(file.sizeBytes) || (file.sizeBytes as number) < 1 || (file.sizeBytes as number) > 10 * 1024 * 1024) {
      throw new Error("Database returned an invalid file reference.");
    }
    return {
      objectPath: file.objectPath,
      purpose,
      expiresAt: file.expiresAt,
      sizeBytes: file.sizeBytes as number,
    };
  });
  return { ...report, candidates } as CleanupReport;
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured through workspace Secrets.`);
  return value;
}

function getSupabaseUrl(): URL {
  const url = new URL(requiredEnv("SUPABASE_URL"));
  if (url.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname)) {
    throw new Error("SUPABASE_URL must be a valid HTTPS Supabase project URL.");
  }
  return url;
}

async function removeStorageObject(baseUrl: URL, serviceKey: string, objectPath: string): Promise<void> {
  if (!isSafeCleanupObjectPath(objectPath)) throw new Error("Invalid reserved object path.");
  const response = await fetch(new URL("/storage/v1/object/sukna-private", baseUrl), {
    method: "DELETE",
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ prefixes: [objectPath] }),
    signal: AbortSignal.timeout(15000),
  });
  // Retrying an interrupted run can encounter an object already removed by the
  // previous attempt; a missing object is safe to reconcile from metadata.
  if (!response.ok && response.status !== 404) throw new Error(`storage_http_${response.status}`);
}

function safeErrorCode(error: unknown): string {
  const candidate = error && typeof error === "object" && "code" in error
    ? (error as { code?: unknown }).code : null;
  return typeof candidate === "string" && /^[A-Z0-9_]{1,24}$/.test(candidate)
    ? candidate
    : error instanceof Error && /^storage_http_\d{3}$/.test(error.message)
      ? error.message
      : "operation_failed";
}

async function runCleanup(): Promise<void> {
  const options = parseCleanupOptions(process.argv.slice(2));
  const databaseUrl = requiredEnv("SUPABASE_DATABASE_URL");
  if (!/^postgres(?:ql)?:\/\//.test(databaseUrl)) throw new Error("SUPABASE_DATABASE_URL must be a PostgreSQL URL.");

  const pool = new pg.Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10000,
    statement_timeout: 20000,
    idleTimeoutMillis: 10000,
    max: 2,
    ssl: { rejectUnauthorized: true },
  });
  try {
    if (!options.execute) {
      const result = await pool.query(
        "select public.sukna_upload_cleanup_preview($1, $2) as report",
        [options.graceDays, options.limit],
      );
      process.stdout.write(`${JSON.stringify(parseReport(result.rows[0]?.report), null, 2)}\n`);
      return;
    }

    const serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (serviceKey.length < 30) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured correctly.");
    const baseUrl = getSupabaseUrl();
    const runId = randomUUID();
    const result = await pool.query(
      "select public.sukna_upload_cleanup_reserve($1::uuid, $2, $3) as report",
      [runId, options.graceDays, options.limit],
    );
    const report = parseReport(result.rows[0]?.report);
    if (report.candidateCount === 0) {
      process.stdout.write(`${JSON.stringify({ ...report, state: "complete", deletedCount: 0, failedCount: 0 }, null, 2)}\n`);
      return;
    }
    const deletedPaths: string[] = [];
    const failedPaths: string[] = [];
    let skippedClaimedCount = 0;
    let skippedReferenceCount = 0;

    for (const candidate of report.candidates) {
      const { objectPath } = candidate;
      const stillReserved = await pool.query(
        `select u.object_path
         from public.sukna_uploads u
         where u.object_path = $1
           and u.cleanup_run_id = $2::uuid
           and u.claimed_order_id is null
           and not public.sukna_upload_is_order_referenced(u.object_path)`,
        [objectPath, runId],
      );
      if (stillReserved.rowCount !== 1) {
        const status = await pool.query(
          `select u.claimed_order_id, public.sukna_upload_is_order_referenced(u.object_path) as referenced
           from public.sukna_uploads u where u.object_path = $1 and u.cleanup_run_id = $2::uuid`,
          [objectPath, runId],
        );
        if (status.rows[0]?.claimed_order_id) skippedClaimedCount++;
        else if (status.rows[0]?.referenced) skippedReferenceCount++;
        await pool.query(
          `update public.sukna_uploads
           set cleanup_run_id = null, cleanup_reserved_at = null
           where object_path = $1 and cleanup_run_id = $2::uuid`,
          [objectPath, runId],
        );
        continue;
      }

      try {
        await removeStorageObject(baseUrl, serviceKey, objectPath);
        const deleted = await pool.query(
          `delete from public.sukna_uploads u
           where u.object_path = $1
             and u.cleanup_run_id = $2::uuid
             and u.claimed_order_id is null
             and not public.sukna_upload_is_order_referenced(u.object_path)
           returning u.object_path`,
          [objectPath, runId],
        );
        if (deleted.rowCount === 1) {
          deletedPaths.push(objectPath);
        } else {
          // The object is already gone, but retain any metadata that became
          // claimed or referenced rather than risking an order attachment.
          skippedReferenceCount++;
          await pool.query(
            `update public.sukna_uploads
             set cleanup_run_id = null, cleanup_reserved_at = null
             where object_path = $1 and cleanup_run_id = $2::uuid and claimed_order_id is null`,
            [objectPath, runId],
          );
        }
      } catch (error) {
        failedPaths.push(objectPath);
        await pool.query(
          `update public.sukna_uploads
           set cleanup_run_id = null, cleanup_reserved_at = null
           where object_path = $1 and cleanup_run_id = $2::uuid and claimed_order_id is null`,
          [objectPath, runId],
        );
        process.stderr.write(`A reserved file was not removed (${safeErrorCode(error)}).\n`);
      }
    }

    const state = failedPaths.length > 0 || skippedClaimedCount > 0 || skippedReferenceCount > 0 ? "partial" : "complete";
    const finished = await pool.query(
      `update public.sukna_upload_cleanup_runs
       set finished_at = now(), state = $2,
           deleted_count = $3, failed_count = $4,
           deleted_paths = $5::text[], failed_paths = $6::text[],
           claimed_skipped_count = claimed_skipped_count + $7,
           order_reference_skipped_count = order_reference_skipped_count + $8
       where id = $1::uuid and state = 'running'
       returning id`,
      [runId, state, deletedPaths.length, failedPaths.length, deletedPaths, failedPaths, skippedClaimedCount, skippedReferenceCount],
    );
    if (finished.rowCount !== 1) throw new Error("Cleanup audit record could not be finalized.");
    process.stdout.write(`${JSON.stringify({
      runId, dryRun: false, graceDays: report.graceDays, limit: report.limit,
      eligibleCount: report.eligibleCount, candidateCount: report.candidateCount,
      deletedCount: deletedPaths.length, failedCount: failedPaths.length,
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
