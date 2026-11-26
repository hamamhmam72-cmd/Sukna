import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export class ShopError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const configuredUrl = process.env.SUPABASE_URL ?? "";
export const validSupabaseUrl = (() => {
  try { const u = new URL(configuredUrl); return u.protocol === "https:" && /^[a-z0-9-]+\.supabase\.co$/.test(u.hostname); }
  catch { return false; }
})();
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
export const service: SupabaseClient | null = validSupabaseUrl && key.length > 30
  ? createClient(configuredUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(12000) }) },
  }) : null;

export function requireService(): SupabaseClient {
  if (!service) throw new ShopError(503, "الاتصال بقاعدة البيانات غير جاهز. لم يتم حفظ أي طلب؛ يرجى التواصل مع الورشة.");
  return service;
}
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

export async function previewUploadCleanup(graceDays: number, limit: number): Promise<UploadCleanupPreview> {
  const { data, error } = await requireService().rpc("sukna_upload_cleanup_preview", {
    p_grace_days: graceDays,
    p_limit: limit,
  });
  databaseError(error);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new ShopError(503, "تعذر تجهيز تقرير تنظيف الملفات. يرجى المحاولة لاحقاً.");
  }

  const report = data as Record<string, unknown>;
  const validCandidate = (candidate: unknown): candidate is UploadCleanupCandidate => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return false;
    const file = candidate as Record<string, unknown>;
    return typeof file.objectPath === "string"
      && /^(receipt|room-photo)\/[a-f0-9-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$/.test(file.objectPath)
      && file.purpose === file.objectPath.split("/")[0]
      && typeof file.expiresAt === "string"
      && Number.isFinite(Date.parse(file.expiresAt))
      && Number.isInteger(file.sizeBytes)
      && (file.sizeBytes as number) > 0
      && (file.sizeBytes as number) <= 10 * 1024 * 1024;
  };
  if (report.dryRun !== true
      || typeof report.runId !== "string"
      || !/^[a-f0-9-]{36}$/.test(report.runId)
      || typeof report.cutoffAt !== "string"
      || !Number.isFinite(Date.parse(report.cutoffAt))
      || typeof report.graceDays !== "number"
      || report.graceDays !== graceDays
      || typeof report.limit !== "number"
      || report.limit !== limit
      || typeof report.eligibleCount !== "number"
      || !Number.isInteger(report.eligibleCount)
      || typeof report.candidateCount !== "number"
      || !Number.isInteger(report.candidateCount)
      || typeof report.claimedSkippedCount !== "number"
      || !Number.isInteger(report.claimedSkippedCount)
      || typeof report.orderReferenceSkippedCount !== "number"
      || !Number.isInteger(report.orderReferenceSkippedCount)
      || typeof report.activeReservationSkippedCount !== "number"
      || !Number.isInteger(report.activeReservationSkippedCount)
      || typeof report.truncated !== "boolean"
      || report.eligibleCount < 0
      || report.candidateCount < 0
      || (report.claimedSkippedCount as number) < 0
      || (report.orderReferenceSkippedCount as number) < 0
      || (report.activeReservationSkippedCount as number) < 0
      || (report.candidateCount as number) > limit
      || !Array.isArray(report.candidates)
      || report.candidates.length > limit
      || report.candidateCount !== report.candidates.length
      || !report.candidates.every(validCandidate)) {
    throw new ShopError(503, "تعذر التحقق من تقرير تنظيف الملفات. لم يتم حذف أي ملف.");
  }
  return {
    runId: report.runId,
    dryRun: true,
    graceDays: report.graceDays as number,
    cutoffAt: report.cutoffAt,
    limit: report.limit as number,
    eligibleCount: report.eligibleCount as number,
    candidateCount: report.candidateCount as number,
    truncated: report.truncated,
    claimedSkippedCount: report.claimedSkippedCount as number,
    orderReferenceSkippedCount: report.orderReferenceSkippedCount as number,
    activeReservationSkippedCount: report.activeReservationSkippedCount as number,
    candidates: report.candidates as UploadCleanupCandidate[],
  };
}
export function databaseError(error: { code?: string } | null): void {
  if (!error) return;
  throw new ShopError(503, "تعذر الوصول إلى بيانات المتجر. يرجى المحاولة لاحقاً أو التواصل مع الورشة.");
}
export async function requireAdmin(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = req.headers.authorization?.match(/^Bearer (.{20,8192})$/)?.[1];
  if (!token) throw new ShopError(401, "يرجى تسجيل الدخول بحساب الإدارة.");
  const client = requireService();
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new ShopError(401, "انتهت الجلسة. يرجى تسجيل الدخول مجدداً.");
  const { data: admin, error: adminError } = await client.from("sukna_admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
  if (adminError || !admin) throw new ShopError(403, "هذا الحساب لا يملك صلاحية إدارة الورشة.");
  next();
}
export function normalizePhone(phone: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("07")) digits = "962" + digits.slice(1);
  if (!/^[1-9]\d{7,14}$/.test(digits)) throw new ShopError(400, "رقم الهاتف غير صحيح.");
  return digits;
}
export function safeImagePath(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^\/assets\/[a-zA-Z0-9_-]+\.(webp|png|jpg|jpeg)$/.test(path)) return path;
  try {
    const url = new URL(path);
    if (validSupabaseUrl && url.origin === new URL(configuredUrl).origin && url.pathname.startsWith("/storage/v1/object/public/sukna-products/")) return url.toString();
  } catch { /* Reject non-local and untrusted image sources. */ }
  throw new ShopError(400, "استخدم صورة مرفوعة إلى مساحة تخزين المتجر.");
}
export function uploadPath(purpose: string, type: string): string {
  const ext: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
  if (!ext[type] || (purpose === "product-image" && !type.startsWith("image/")) || (purpose === "receipt" && type.startsWith("video/"))) throw new ShopError(400, "نوع الملف غير مدعوم.");
  return `${purpose}/${randomUUID()}.${ext[type]}`;
}
export async function verifyUpload(path: string | null | undefined, purpose: string): Promise<void> {
  if (!path) return;
  if (!new RegExp(`^${purpose}/[a-f0-9-]{36}\\.(jpg|png|webp|pdf|mp4|mov|webm)$`).test(path)) throw new ShopError(400, "مرجع المرفق غير صالح.");
  const { data, error } = await requireService().from("sukna_uploads").select("object_path").eq("object_path", path).gt("expires_at", new Date().toISOString()).is("claimed_order_id", null).maybeSingle();
  if (error || !data) throw new ShopError(400, "انتهت صلاحية المرفق. يرجى رفعه مجدداً.");
}
