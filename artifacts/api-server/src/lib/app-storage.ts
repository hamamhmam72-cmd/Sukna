import { randomUUID } from "node:crypto";
import { ShopError } from "./errors";

const SIDECAR_ENDPOINT = "http://127.0.0.1:1106";
const OBJECT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type StoredUploadPurpose = "receipt" | "room-photo" | "product-image";
export type UploadTarget = { signedUrl: string; objectPath: string };
export type StoredObjectMetadata = { sizeBytes: number; contentType: string };

function privateDirectory(): string {
  const directory = process.env.PRIVATE_OBJECT_DIR?.trim();
  if (!directory) throw new ShopError(503, "مساحة رفع الملفات غير متاحة حالياً.");
  return directory.replace(/\/+$/, "");
}

function splitStoragePath(fullPath: string): { bucketName: string; objectName: string } {
  const normalized = fullPath.startsWith("/") ? fullPath : `/${fullPath}`;
  const [, bucketName, ...objectParts] = normalized.split("/");
  const objectName = objectParts.join("/");
  if (!bucketName || !objectName) throw new ShopError(503, "تعذر تجهيز مساحة رفع الملفات.");
  return { bucketName, objectName };
}

function resolveObjectPath(objectPath: string): { bucketName: string; objectName: string } {
  const match = /^\/objects\/uploads\/([0-9a-f-]{36})$/i.exec(objectPath);
  if (!match || !OBJECT_ID_PATTERN.test(match[1])) throw new ShopError(400, "مرجع الملف غير صالح.");
  return splitStoragePath(`${privateDirectory()}/uploads/${match[1]}`);
}

async function signObjectUrl(
  path: { bucketName: string; objectName: string },
  method: "PUT" | "GET" | "HEAD" | "DELETE",
  ttlSeconds: number,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${SIDECAR_ENDPOINT}/object-storage/signed-object-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bucket_name: path.bucketName,
        object_name: path.objectName,
        method,
        expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ShopError(503, "تعذر الاتصال بمساحة الملفات. يرجى المحاولة لاحقاً.");
  }
  if (!response.ok) throw new ShopError(503, "تعذر تجهيز رابط الملف. يرجى المحاولة لاحقاً.");
  const result = await response.json() as { signed_url?: unknown };
  if (typeof result.signed_url !== "string") throw new ShopError(503, "تعذر تجهيز رابط الملف.");
  let signed: URL;
  try {
    signed = new URL(result.signed_url);
  } catch {
    throw new ShopError(503, "تعذر التحقق من رابط الملف.");
  }
  if (signed.protocol !== "https:" || signed.hostname !== "storage.googleapis.com") {
    throw new ShopError(503, "تعذر التحقق من رابط الملف.");
  }
  return signed.toString();
}

export async function createUploadTarget(): Promise<UploadTarget> {
  const id = randomUUID();
  const objectPath = `/objects/uploads/${id}`;
  const storagePath = resolveObjectPath(objectPath);
  const signedUrl = await signObjectUrl(storagePath, "PUT", 15 * 60);
  return { signedUrl, objectPath };
}

export async function getObjectReadUrl(objectPath: string, ttlSeconds = 5 * 60): Promise<string> {
  const boundedTtlSeconds = Math.max(60, Math.min(7 * 24 * 60 * 60, Math.floor(ttlSeconds)));
  return signObjectUrl(resolveObjectPath(objectPath), "GET", boundedTtlSeconds);
}

export async function deleteStoredObject(objectPath: string): Promise<void> {
  const signedUrl = await signObjectUrl(resolveObjectPath(objectPath), "DELETE", 60);
  const response = await fetch(signedUrl, { method: "DELETE", signal: AbortSignal.timeout(10_000) });
  if (!response.ok && response.status !== 404) {
    throw new ShopError(503, "تعذر حذف الملف من مساحة التخزين.");
  }
}

export async function inspectStoredObject(objectPath: string): Promise<StoredObjectMetadata | null> {
  const signedUrl = await signObjectUrl(resolveObjectPath(objectPath), "HEAD", 60);
  let response: Response;
  try {
    response = await fetch(signedUrl, { method: "HEAD", signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ShopError(503, "تعذر التحقق من الملف المرفوع.");
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new ShopError(503, "تعذر التحقق من الملف المرفوع.");
  const sizeBytes = Number(response.headers.get("content-length"));
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || !contentType) return null;
  return { sizeBytes, contentType };
}
