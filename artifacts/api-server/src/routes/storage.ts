import { and, eq, isNull, or } from "drizzle-orm";
import { Router, type IRouter, type RequestHandler } from "express";
import {
  db,
  suknaOrders,
  suknaProductImages,
  suknaProducts,
  suknaUploads,
} from "@workspace/db";
import { getObjectReadUrl } from "../lib/app-storage";
import { privateFileUrl, requireAdmin, ShopError } from "../lib/sukna-service";
import { rateLimit } from "../middlewares/shop-security";

const router: IRouter = Router();
const objectPathPattern = /^\/objects\/uploads\/[0-9a-f-]{36}$/i;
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
    const [image] = await db
      .select({ id: suknaProductImages.id })
      .from(suknaProductImages)
      .innerJoin(suknaProducts, eq(suknaProductImages.productId, suknaProducts.id))
      .where(eq(suknaProductImages.objectPath, objectPath))
      .limit(1);
    if (!image) throw new ShopError(404, "الملف غير موجود.");
    const signedUrl = await getObjectReadUrl(objectPath);
    res.set("Cache-Control", "public, max-age=60");
    res.redirect(302, signedUrl);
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
    if (!reference) throw new ShopError(404, "الملف غير موجود.");
    const signedUrl = await getObjectReadUrl(objectPath);
    res.set("Cache-Control", "private, no-store");
    res.redirect(302, signedUrl);
  },
);

export function privateUploadUrl(objectPath: string | null): string | null {
  return privateFileUrl(objectPath);
}

export default router;
