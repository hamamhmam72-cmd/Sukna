import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { db, suknaOrderItems, suknaOrders, suknaUploadCleanupRuns, suknaUploads } from "@workspace/db";
import { logger } from "./logger";
import { ShopError } from "./errors";
import { requireAdmin } from "./admin-auth";

export { ShopError, requireAdmin };

export type UploadCleanupCandidate = {
  objectPath: string;
  purpose: "receipt" | "room-photo";
  expiresAt: string;
  sizeBytes: number;
};

export type UploadCleanupPreview = {
  runId: string;
  dryRun: true;
  graceDays: number;
  cutoffAt: string;
  limit: number;
  eligibleCount: number;
  candidateCount: number;
  truncated: boolean;
  claimedSkippedCount: number;
  orderReferenceSkippedCount: number;
  activeReservationSkippedCount: number;
  candidates: UploadCleanupCandidate[];
};

const objectPathPattern = /^\/objects\/uploads\/[0-9a-f-]{36}$/i;
const productRoutePathPattern = /^\/api\/storage\/products\/uploads\/([0-9a-f-]{36})$/i;
const productUploadTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const privateUploadTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "video/mp4",
  "video/quicktime",
  "video/webm",
]);

export async function previewUploadCleanup(graceDays: number, limit: number): Promise<UploadCleanupPreview> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - graceDays * 24 * 60 * 60 * 1000);
  const oldRows = await db
    .select()
    .from(suknaUploads)
    .where(and(
      inArray(suknaUploads.purpose, ["receipt", "room-photo"]),
      lte(suknaUploads.expiresAt, now),
      lte(suknaUploads.createdAt, cutoff),
    ))
    .orderBy(asc(suknaUploads.createdAt))
    .limit(5001);

  const objectPaths = oldRows.map((row) => row.objectPath);
  const referencedPaths = new Set<string>();
  if (objectPaths.length) {
    const references = await db
      .select({ receiptPath: suknaOrders.receiptPath, roomPhotoPath: suknaOrders.roomPhotoPath })
      .from(suknaOrders)
      .where(or(
        inArray(suknaOrders.receiptPath, objectPaths),
        inArray(suknaOrders.roomPhotoPath, objectPaths),
      ));
    for (const reference of references) {
      if (reference.receiptPath) referencedPaths.add(reference.receiptPath);
      if (reference.roomPhotoPath) referencedPaths.add(reference.roomPhotoPath);
    }
    const itemReferences = await db
      .select({ roomPhotoPath: suknaOrderItems.roomPhotoPath })
      .from(suknaOrderItems)
      .where(inArray(suknaOrderItems.roomPhotoPath, objectPaths));
    for (const reference of itemReferences) {
      if (reference.roomPhotoPath) referencedPaths.add(reference.roomPhotoPath);
    }
  }

  const activeReservationCutoff = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const claimedSkippedCount = oldRows.filter((row) => Boolean(row.claimedOrderId)).length;
  const activeReservationSkippedCount = oldRows.filter((row) =>
    !row.claimedOrderId && row.cleanupReservedAt && row.cleanupReservedAt > activeReservationCutoff,
  ).length;
  const orderReferenceSkippedCount = oldRows.filter((row) =>
    !row.claimedOrderId
    && !(row.cleanupReservedAt && row.cleanupReservedAt > activeReservationCutoff)
    && referencedPaths.has(row.objectPath),
  ).length;
  const eligible = oldRows.filter((row) =>
    !row.claimedOrderId
    && !(row.cleanupReservedAt && row.cleanupReservedAt > activeReservationCutoff)
    && !referencedPaths.has(row.objectPath),
  );
  const candidates = eligible.slice(0, limit).map((row) => ({
    objectPath: row.objectPath,
    purpose: row.purpose as "receipt" | "room-photo",
    expiresAt: row.expiresAt.toISOString(),
    sizeBytes: row.sizeBytes,
  }));
  const runId = randomUUID();
  const report: UploadCleanupPreview = {
    runId,
    dryRun: true,
    graceDays,
    cutoffAt: cutoff.toISOString(),
    limit,
    eligibleCount: eligible.length,
    candidateCount: candidates.length,
    truncated: eligible.length > limit || oldRows.length > 5000,
    claimedSkippedCount,
    orderReferenceSkippedCount,
    activeReservationSkippedCount,
    candidates,
  };
  await db.insert(suknaUploadCleanupRuns).values({
    id: runId,
    dryRun: true,
    state: "preview",
    graceDays,
    limit,
    cutoffAt: cutoff,
    eligibleCount: report.eligibleCount,
    candidateCount: report.candidateCount,
    truncated: report.truncated,
    claimedSkippedCount,
    orderReferenceSkippedCount,
    activeReservationSkippedCount,
    candidates,
    finishedAt: now,
  });
  return report;
}

export const requireAdminHandler: RequestHandler = requireAdmin;

export function databaseError(error: unknown): void {
  if (!error) return;
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "unknown")
    : "unknown";
  logger.error({ code }, "Sukna database operation failed");
  if (code === "23505") throw new ShopError(409, "توجد بيانات مطابقة مسبقاً. تحقق من المعرّف وحاول مجدداً.");
  throw new ShopError(503, "تعذر الوصول إلى بيانات المتجر. يرجى المحاولة لاحقاً.");
}

export function normalizePhone(phone: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("07")) digits = `962${digits.slice(1)}`;
  if (!/^[1-9]\d{7,14}$/.test(digits)) throw new ShopError(400, "رقم الهاتف غير صحيح.");
  return digits;
}

export function safeImagePath(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^\/assets\/[a-zA-Z0-9_-]+\.(webp|png|jpg|jpeg)$/.test(path)) return path;
  const productRoute = productRoutePathPattern.exec(path);
  if (productRoute) return `/objects/uploads/${productRoute[1]}`;
  if (objectPathPattern.test(path)) return path;
  throw new ShopError(400, "استخدم صورة مرفوعة إلى مساحة تخزين المتجر.");
}

export function publicImageUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (objectPathPattern.test(path)) return `/api/storage/products/${path.slice("/objects/".length)}`;
  return path;
}

export function privateFileUrl(path: string | null | undefined): string | null {
  if (!path || !objectPathPattern.test(path)) return null;
  return `/api/storage/private/${path.slice("/objects/".length)}`;
}

export function validateUploadMetadata(purpose: string, contentType: string, sizeBytes: number): void {
  const normalizedType = contentType.trim().toLowerCase();
  const supported = purpose === "product-image"
    ? productUploadTypes.has(normalizedType)
    : (purpose === "receipt" || purpose === "room-photo") && privateUploadTypes.has(normalizedType);
  if (!supported || !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 10 * 1024 * 1024) {
    throw new ShopError(400, "نوع الملف أو حجمه غير صالح. الحد الأقصى 10 ميغابايت.");
  }
}

export async function verifyUpload(path: string | null | undefined, purpose: "receipt" | "room-photo"): Promise<void> {
  if (!path) return;
  if (!objectPathPattern.test(path)) throw new ShopError(400, "مرجع المرفق غير صالح.");
  const now = new Date();
  const [upload] = await db
    .select({ objectPath: suknaUploads.objectPath })
    .from(suknaUploads)
    .where(and(
      eq(suknaUploads.objectPath, path),
      eq(suknaUploads.purpose, purpose),
      gt(suknaUploads.expiresAt, now),
      isNotNull(suknaUploads.uploadedAt),
      isNull(suknaUploads.claimedOrderId),
      isNull(suknaUploads.cleanupRunId),
    ))
    .limit(1);
  if (!upload) throw new ShopError(400, "انتهت صلاحية المرفق أو لم يكتمل رفعه. يرجى رفعه مجدداً.");
}
