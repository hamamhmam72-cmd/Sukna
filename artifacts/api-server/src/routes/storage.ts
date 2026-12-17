import { and, eq, isNull, or } from "drizzle-orm";
import { Router, type IRouter, type RequestHandler } from "express";
import {
  db,
  suknaOrderItems,
  suknaOrders,
  suknaProductImages,
  suknaProducts,
  suknaSettings,
  suknaUploads,
} from "@workspace/db";
import { getObjectReadUrl } from "../lib/app-storage";
import { privateFileUrl, requireAdmin, ShopError } from "../lib/sukna-service";
import { rateLimit } from "../middlewares/shop-security";

const router: IRouter = Router();
const objectPathPattern = /^\/objects\/uploads\/[0-9a-f-]{36}$/i;
const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024;
const adminOnly: RequestHandler = requireAdmin;

function pathFromWildcard(value: string | string[] | undefined): string {
  const parts = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const relative = parts.join("/");
  const objectPath = `/objects/${relative}`;
  if (!objectPathPattern.test(objectPath)) throw new ShopError(404, "الملف غير موجود.");
  return objectPath;
}

router.get(
  "/storage/products/*path",
  rateLimit("product-images", 300),
  async (req, res): Promise<void> => {
    const objectPath = pathFromWildcard(req.params.path);
    const [activeProductImage] = await db
      .select({ id: suknaProductImages.id })
      .from(suknaProductImages)
      .innerJoin(suknaProducts, eq(suknaProductImages.productId, suknaProducts.id))
      .where(and(eq(suknaProductImages.objectPath, objectPath), eq(suknaProductImages.active, true)))
      .limit(1);
    if (!activeProductImage) {
      const [historicOrderImage] = await db.select({ id: suknaOrderItems.id })
        .from(suknaOrderItems)
        .where(eq(suknaOrderItems.imageUrl, objectPath))
        .limit(1);
      const [currentProductImage] = await db.select({ id: suknaProducts.id })
        .from(suknaProducts)
        .where(eq(suknaProducts.imageUrl, objectPath))
        .limit(1);
      const [heroImage] = await db.select({ id: suknaSettings.id })
        .from(suknaSettings)
        .where(eq(suknaSettings.heroImagePath, objectPath))
        .limit(1);
      if (!historicOrderImage && !currentProductImage && !heroImage) throw new ShopError(404, "الملف غير موجود.");
    }
    const signedUrl = await getObjectReadUrl(objectPath);
    let upstream: Response;
    try {
      upstream = await fetch(signedUrl, { signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new ShopError(503, "تعذر تحميل صورة المنتج حالياً.");
    }
    if (upstream.status === 404) throw new ShopError(404, "الملف غير موجود.");
    if (!upstream.ok) throw new ShopError(503, "تعذر تحميل صورة المنتج حالياً.");
    const contentType = upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const declaredSize = Number(upstream.headers.get("content-length"));
    if (!contentType || !["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
      throw new ShopError(415, "نوع صورة المنتج غير مدعوم.");
    }
    if (Number.isFinite(declaredSize) && declaredSize > MAX_PRODUCT_IMAGE_BYTES) {
      throw new ShopError(413, "حجم صورة المنتج يتجاوز الحد المسموح.");
    }
    let imageBytes: Buffer;
    try {
      imageBytes = Buffer.from(await upstream.arrayBuffer());
    } catch {
      throw new ShopError(503, "تعذر تحميل صورة المنتج حالياً.");
    }
    if (!imageBytes.length || imageBytes.length > MAX_PRODUCT_IMAGE_BYTES) {
      throw new ShopError(413, "حجم صورة المنتج يتجاوز الحد المسموح.");
    }
    res
      .status(200)
      .set("Content-Type", contentType)
      .set("Content-Length", String(imageBytes.length))
      .set("Content-Disposition", 'inline; filename="product-image"')
      .set("X-Content-Type-Options", "nosniff")
      .set("Cache-Control", "public, max-age=60")
      .send(imageBytes);
  },
);

router.get(
  "/storage/private/*path",
  rateLimit("admin-private-files", 120),
  adminOnly,
  async (req, res): Promise<void> => {
    const objectPath = pathFromWildcard(req.params.path);
    const [upload] = await db
      .select({ objectPath: suknaUploads.objectPath })
      .from(suknaUploads)
      .where(and(
        eq(suknaUploads.objectPath, objectPath),
        isNull(suknaUploads.uploadedAt),
      ))
      .limit(1);
    if (upload) throw new ShopError(404, "الملف غير موجود.");
    const [reference] = await db
      .select({ id: suknaOrders.id })
      .from(suknaOrders)
      .where(or(eq(suknaOrders.receiptPath, objectPath), eq(suknaOrders.roomPhotoPath, objectPath)))
      .limit(1);
    let itemReference: { id: string } | undefined;
    if (!reference) {
      [itemReference] = await db
        .select({ id: suknaOrderItems.id })
        .from(suknaOrderItems)
        .where(eq(suknaOrderItems.roomPhotoPath, objectPath))
        .limit(1);
    }
    if (!reference && !itemReference) throw new ShopError(404, "الملف غير موجود.");
    const signedUrl = await getObjectReadUrl(objectPath);
    res.set("Cache-Control", "private, no-store");
    res.redirect(302, signedUrl);
  },
);

export function privateUploadUrl(objectPath: string | null): string | null {
  return privateFileUrl(objectPath);
}

export default router;
