import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  or,
} from "drizzle-orm";
import { Router, type IRouter, type Request } from "express";
import {
  CreateProductBody,
  CreateProductResponse,
  DeleteProductParams,
  GetAdminDashboardResponse,
  GetAdminSettingsResponse,
  GetAdminSessionResponse,
  ListAdminOrdersQueryParams,
  ListAdminOrdersResponse,
  ListAdminProductsResponse,
  LoginAdminBody,
  LoginAdminResponse,
  LogoutAdminResponse,
  UpdateAdminSettingsBody,
  UpdateAdminSettingsResponse,
  UpdateOrderStageBody,
  UpdateOrderStageParams,
  UpdateOrderStageResponse,
  UpdateProductBody,
  UpdateProductParams,
  UpdateProductResponse,
  TransferApprovedCatalogBody,
  TransferApprovedCatalogResponse,
} from "@workspace/api-zod";
import {
  db,
  suknaOrderItems,
  suknaOrderStageHistory,
  suknaOrders,
  suknaProductImages,
  suknaProducts,
  suknaProductSwatches,
  suknaSettings,
} from "@workspace/db";
import { randomUUID } from "node:crypto";
import { normalizeWhatsappPhone, productThicknessOptions, stages } from "../lib/sukna-catalog";
import {
  approvedCatalogProducts,
  partitionApprovedCatalog,
} from "../lib/approved-catalog-transfer";
import { inspectStoredObject } from "../lib/app-storage";
import {
  authenticateAdmin,
  clearAdminSessionCookie,
  getAdminSession,
  revokeAdminSession,
  setAdminSessionCookie,
} from "../lib/admin-auth";
import {
  databaseError,
  privateFileUrl,
  publicImageUrl,
  requireAdmin,
  safeImagePath,
  ShopError,
} from "../lib/sukna-service";
import { rateLimit } from "../middlewares/shop-security";

const router: IRouter = Router();

function productResponse(
  row: typeof suknaProducts.$inferSelect,
  swatches: Array<typeof suknaProductSwatches.$inferSelect>,
  images: Array<typeof suknaProductImages.$inferSelect>,
) {
  const imagePaths = [...new Set([
    ...(row.imageUrl ? [row.imageUrl] : []),
    ...images.sort((a, b) => a.sortOrder - b.sortOrder).map((image) => image.objectPath),
  ])];
  return {
    id: row.id,
    slug: row.slug,
    nameAr: row.nameAr,
    category: row.category,
    descriptionAr: row.descriptionAr,
    imageUrl: publicImageUrl(row.imageUrl),
    images: imagePaths.map((path) => publicImageUrl(path)).filter((path): path is string => Boolean(path)),
    basePriceJod: Number(row.basePriceJod),
    discountPercent: Number(row.discountPercent),
    standardDimensions: row.standardDimensions,
    woodTypeAr: row.woodTypeAr,
    thicknessMm: row.thicknessMm,
    thicknessOptionsMm: productThicknessOptions(row.thicknessOptionsMm, row.thicknessMm),
    available: row.available,
    visible: row.visible,
    stockQuantity: row.stockQuantity,
    featured: row.featured,
    swatches: swatches.map(({ id, nameAr, hex, finish }) => ({ id, nameAr, hex, finish })),
    createdAt: row.createdAt.toISOString(),
  };
}

async function adminProducts() {
  const rows = await db.select().from(suknaProducts)
    .where(isNull(suknaProducts.deletedAt))
    .orderBy(desc(suknaProducts.createdAt))
    .limit(200);
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const [swatches, images] = await Promise.all([
    db.select().from(suknaProductSwatches).where(inArray(suknaProductSwatches.productId, ids)),
    db.select().from(suknaProductImages).where(inArray(suknaProductImages.productId, ids)).orderBy(asc(suknaProductImages.sortOrder)),
  ]);
  const swatchesByProduct = new Map<string, Array<typeof suknaProductSwatches.$inferSelect>>();
  const imagesByProduct = new Map<string, Array<typeof suknaProductImages.$inferSelect>>();
  for (const swatch of swatches) swatchesByProduct.set(swatch.productId, [...(swatchesByProduct.get(swatch.productId) ?? []), swatch]);
  for (const image of images) imagesByProduct.set(image.productId, [...(imagesByProduct.get(image.productId) ?? []), image]);
  return rows.map((row) => productResponse(
    row,
    swatchesByProduct.get(row.id) ?? [],
    imagesByProduct.get(row.id) ?? [],
  ));
}

async function mapAdminOrders(orders: Array<typeof suknaOrders.$inferSelect>) {
  if (!orders.length) return [];
  const ids = orders.map((order) => order.id);
  const items = await db.select().from(suknaOrderItems)
    .where(inArray(suknaOrderItems.orderId, ids))
    .orderBy(asc(suknaOrderItems.id));
  const itemsByOrder = new Map<string, Array<typeof suknaOrderItems.$inferSelect>>();
  for (const item of items) itemsByOrder.set(item.orderId, [...(itemsByOrder.get(item.orderId) ?? []), item]);
  return orders.map((order) => ({
    orderId: order.id,
    fullName: order.fullName,
    phone: order.phone,
    paymentMethod: order.paymentMethod,
    cliqReference: order.cliqReference,
    receiptPath: privateFileUrl(order.receiptPath),
    roomPhotoPath: privateFileUrl(order.roomPhotoPath),
    roomDimensions: order.roomDimensions,
    notes: order.notes,
    items: (itemsByOrder.get(order.id) ?? []).map((item) => ({
      productId: item.productId,
      productNameAr: item.productNameAr,
      colorNameAr: item.colorNameAr,
      colorHex: item.colorHex,
      dimensionsText: item.dimensionsText,
      dimensions: item.dimensions,
      roomDimensions: item.roomDimensions,
      roomPhotoPath: privateFileUrl(item.roomPhotoPath),
      notes: item.notes,
      priceJod: Number(item.priceJod),
      quantity: item.quantity,
      imageUrl: publicImageUrl(item.imageUrl),
      woodTypeAr: item.woodTypeAr,
      thicknessMm: item.thicknessMm,
    })),
    grandTotalJod: Number(order.grandTotalJod),
    stage: order.stage,
    createdAt: order.createdAt.toISOString(),
  }));
}

async function loadAdminOrders(stage?: string, limit = 200) {
  const orders = stage
    ? await db.select().from(suknaOrders).where(eq(suknaOrders.stage, stage as typeof suknaOrders.stage.enumValues[number]))
      .orderBy(desc(suknaOrders.createdAt)).limit(limit)
    : await db.select().from(suknaOrders).orderBy(desc(suknaOrders.createdAt)).limit(limit);
  return mapAdminOrders(orders);
}

router.post("/admin/login", rateLimit("admin-login", 8, 15 * 60 * 1000), async (req, res): Promise<void> => {
  const parsed = LoginAdminBody.safeParse(req.body);
  if (!parsed.success) {
    const submittedPassword = req.body && typeof req.body === "object" && "password" in req.body
      ? (req.body as { password?: unknown }).password
      : null;
    if (typeof submittedPassword === "string" && submittedPassword.length < 14) {
      throw new ShopError(400, "كلمة المرور المدخلة يجب ألا تقل عن 14 حرفاً.");
    }
    throw new ShopError(400, "أدخل بريداً إلكترونياً صالحاً وكلمة مرور لا تتجاوز 256 حرفاً.");
  }
  const result = await authenticateAdmin(parsed.data.email, parsed.data.password);
  setAdminSessionCookie(res, result.cookie);
  res.set("Cache-Control", "no-store").json(LoginAdminResponse.parse({ authenticated: true }));
});

router.get("/admin/session", requireAdmin, async (req, res): Promise<void> => {
  await getAdminSession(req);
  res.set("Cache-Control", "no-store").json(GetAdminSessionResponse.parse({ authenticated: true }));
});

router.post("/admin/logout", async (req, res): Promise<void> => {
  try {
    await revokeAdminSession(req);
  } finally {
    clearAdminSessionCookie(res);
  }
  res.status(204).end();
});

router.use("/admin", rateLimit("admin", 180), requireAdmin);

router.get("/admin/orders", async (req: Request, res): Promise<void> => {
  const parsed = ListAdminOrdersQueryParams.safeParse(req.query);
  if (!parsed.success) throw new ShopError(400, "مرحلة غير صالحة.");
  res.set("Cache-Control", "no-store").json(ListAdminOrdersResponse.parse(await loadAdminOrders(parsed.data.stage)));
});

router.get("/admin/dashboard", async (_req, res): Promise<void> => {
  const [[orderCount], [productCount], stageRows, recentOrders] = await Promise.all([
    db.select({ value: count() }).from(suknaOrders),
    db.select({ value: count() }).from(suknaProducts).where(isNull(suknaProducts.deletedAt)),
    db.select({ stage: suknaOrders.stage, value: count() }).from(suknaOrders).groupBy(suknaOrders.stage),
    loadAdminOrders(undefined, 5),
  ]);
  const byStage = new Map(stageRows.map((row) => [row.stage, row.value]));
  res.set("Cache-Control", "no-store").json(GetAdminDashboardResponse.parse({
    totalOrders: orderCount.value,
    pendingOrders: Math.max(0, orderCount.value - (byStage.get("delivered") ?? 0)),
    totalProducts: productCount.value,
    stages: stages.map((stage) => ({ stage, count: byStage.get(stage) ?? 0 })),
    recentOrders: recentOrders.slice(0, 5),
  }));
});

router.patch("/admin/orders/:orderId/stage", async (req, res): Promise<void> => {
  const params = UpdateOrderStageParams.safeParse(req.params);
  const body = UpdateOrderStageBody.safeParse(req.body);
  if (!params.success || !body.success) throw new ShopError(400, "مرحلة أو رقم طلب غير صالح.");
  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [order] = await tx.select({ id: suknaOrders.id })
      .from(suknaOrders)
      .where(eq(suknaOrders.id, params.data.orderId))
      .for("update")
      .limit(1);
    if (!order) return false;
    await tx.update(suknaOrders)
      .set({ stage: body.data.stage, updatedAt: now })
      .where(eq(suknaOrders.id, order.id));
    await tx.insert(suknaOrderStageHistory).values({
      orderId: order.id,
      stage: body.data.stage,
      changedBy: "admin",
      changedAt: now,
    });
    return true;
  });
  if (!updated) throw new ShopError(404, "الطلب غير موجود.");
  req.log.info({ orderId: params.data.orderId, stage: body.data.stage }, "Order stage updated");
  const [order] = await db.select().from(suknaOrders).where(eq(suknaOrders.id, params.data.orderId)).limit(1);
  if (!order) throw new ShopError(404, "الطلب غير موجود.");
  const [mapped] = await mapAdminOrders([order]);
  res.json(UpdateOrderStageResponse.parse(mapped));
});

router.get("/admin/products", async (_req, res): Promise<void> => {
  res.set("Cache-Control", "no-store").json(ListAdminProductsResponse.parse(await adminProducts()));
});

router.post(
  "/admin/catalog/transfer-approved",
  rateLimit("approved-catalog-transfer", 3),
  async (req, res): Promise<void> => {
    const parsed = TransferApprovedCatalogBody.safeParse(req.body);
    if (!parsed.success || parsed.data.confirm !== true) {
      throw new ShopError(400, "أكّد نقل المنتجات قبل المتابعة.");
    }

    const ids = approvedCatalogProducts.map((product) => product.id);
    const slugs = approvedCatalogProducts.map((product) => product.slug);
    const existing = await db.select({
      id: suknaProducts.id,
      slug: suknaProducts.slug,
    }).from(suknaProducts).where(or(
      inArray(suknaProducts.id, ids),
      inArray(suknaProducts.slug, slugs),
    ));
    const { pending, skippedProductIds } = partitionApprovedCatalog(existing);

    if (pending.length) {
      const imagesToVerify = pending.flatMap((product) => product.imagePaths);
      const metadata = await Promise.all(imagesToVerify.map(async (path) => {
        if (safeImagePath(path) !== path) {
          throw new ShopError(503, "مسارات صور المنتجات غير صالحة في إعداد النقل.");
        }
        return { path, metadata: await inspectStoredObject(path) };
      }));
      const invalidImage = metadata.find(({ metadata: image }) =>
        !image
        || image.sizeBytes > 10 * 1024 * 1024
        || !["image/jpeg", "image/png", "image/webp"].includes(image.contentType));
      if (invalidImage) {
        throw new ShopError(503, "صور المنتجات غير متاحة في مساحة التخزين الحالية؛ لم تُضف أي قطعة.");
      }
    }

    const insertedProducts: Array<{ id: string; nameAr: string; imageCount: number }> = [];
    const skippedDuringInsert: string[] = [];
    await db.transaction(async (tx) => {
      for (const product of pending) {
        const now = new Date();
        const [row] = await tx.insert(suknaProducts).values({
          id: product.id,
          slug: product.slug,
          nameAr: product.nameAr,
          category: product.category,
          descriptionAr: product.descriptionAr,
          imageUrl: product.imagePaths[0],
          basePriceJod: product.basePriceJod.toFixed(2),
          discountPercent: "0.00",
          standardDimensions: product.standardDimensions,
          woodTypeAr: product.woodTypeAr,
          thicknessMm: product.thicknessOptionsMm[0] ?? 18,
          thicknessOptionsMm: [...product.thicknessOptionsMm],
          available: true,
          visible: true,
          stockQuantity: null,
          featured: product.featured,
          createdAt: now,
          updatedAt: now,
        }).onConflictDoNothing().returning();

        if (!row) {
          skippedDuringInsert.push(product.id);
          continue;
        }

        await tx.insert(suknaProductSwatches).values(product.swatches.map((swatch) => ({
          ...swatch,
          productId: product.id,
          createdAt: now,
        })));
        await tx.insert(suknaProductImages).values(product.imagePaths.map((objectPath, sortOrder) => ({
          productId: product.id,
          objectPath,
          sortOrder,
        })));
        insertedProducts.push({
          id: product.id,
          nameAr: product.nameAr,
          imageCount: product.imagePaths.length,
        });
      }
    });

    const result = TransferApprovedCatalogResponse.parse({
      insertedProducts,
      skippedProductIds: [...new Set([...skippedProductIds, ...skippedDuringInsert])],
    });
    req.log.info({
      insertedCount: result.insertedProducts.length,
      skippedCount: result.skippedProductIds.length,
    }, "Approved product catalog transferred");
    res.set("Cache-Control", "no-store").json(result);
  },
);

router.post("/admin/products", async (req, res): Promise<void> => {
  const parsed = CreateProductBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "راجع اسم القطعة وسعرها ومواصفاتها.");
  const input = parsed.data;
  const now = new Date();
  const productId = randomUUID();
  const safeImages = [...new Set((input.images ?? []).map((path) => safeImagePath(path)).filter((path): path is string => Boolean(path)))];
  const imageUrl = safeImagePath(input.imageUrl) ?? safeImages[0] ?? null;
  const images = [...new Set([...safeImages, ...(imageUrl ? [imageUrl] : [])])];
  const product = await db.transaction(async (tx) => {
    const [row] = await tx.insert(suknaProducts).values({
      id: productId,
      slug: input.slug,
      nameAr: input.nameAr.trim(),
      category: input.category,
      descriptionAr: input.descriptionAr.trim(),
      imageUrl,
      basePriceJod: input.basePriceJod.toFixed(2),
      discountPercent: input.discountPercent.toFixed(2),
      standardDimensions: input.standardDimensions.trim(),
      woodTypeAr: input.woodTypeAr.trim(),
      thicknessMm: input.thicknessMm ?? null,
      thicknessOptionsMm: input.thicknessOptionsMm,
      available: input.available,
      visible: input.visible,
      stockQuantity: input.stockQuantity,
      featured: input.featured,
      createdAt: now,
      updatedAt: now,
    }).returning();
    if (input.swatches.length) await tx.insert(suknaProductSwatches).values(input.swatches.map((swatch) => ({ ...swatch, productId })));
    if (images.length) await tx.insert(suknaProductImages).values(images.map((objectPath, sortOrder) => ({ productId, objectPath, sortOrder })));
    return { row, swatches: input.swatches.map((swatch) => ({ ...swatch, productId, createdAt: now })), images: images.map((objectPath, sortOrder) => ({ id: randomUUID(), productId, objectPath, sortOrder, createdAt: now })) };
  });
  res.status(201).json(CreateProductResponse.parse(productResponse(product.row, product.swatches, product.images)));
});

router.patch("/admin/products/:productId", async (req, res): Promise<void> => {
  const params = UpdateProductParams.safeParse(req.params);
  const body = UpdateProductBody.safeParse(req.body);
  if (!params.success || !body.success) throw new ShopError(400, "بيانات القطعة غير صالحة.");
  const update = body.data;
  const now = new Date();
  const result = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(suknaProducts)
      .where(and(eq(suknaProducts.id, params.data.productId), isNull(suknaProducts.deletedAt)))
      .for("update")
      .limit(1);
    if (!current) return null;
    const currentSwatches = update.swatches === undefined
      ? await tx.select().from(suknaProductSwatches).where(eq(suknaProductSwatches.productId, current.id))
      : update.swatches.map((swatch) => ({ ...swatch, productId: current.id, createdAt: now }));
    const currentImages = update.images === undefined
      ? await tx.select().from(suknaProductImages).where(eq(suknaProductImages.productId, current.id)).orderBy(asc(suknaProductImages.sortOrder))
      : [];
    const safeImages = update.images === undefined
      ? currentImages.map((image) => image.objectPath)
      : [...new Set(update.images.map((path) => safeImagePath(path)).filter((path): path is string => Boolean(path)))];
    const nextImageUrl = update.imageUrl === undefined ? current.imageUrl : safeImagePath(update.imageUrl);
    const imageUrl = nextImageUrl ?? safeImages[0] ?? null;
    const images = [...new Set([...safeImages, ...(imageUrl ? [imageUrl] : [])])];
    const [row] = await tx.update(suknaProducts).set({
      ...(update.slug !== undefined ? { slug: update.slug } : {}),
      ...(update.nameAr !== undefined ? { nameAr: update.nameAr.trim() } : {}),
      ...(update.category !== undefined ? { category: update.category } : {}),
      ...(update.descriptionAr !== undefined ? { descriptionAr: update.descriptionAr.trim() } : {}),
      imageUrl,
      ...(update.basePriceJod !== undefined ? { basePriceJod: update.basePriceJod.toFixed(2) } : {}),
      ...(update.discountPercent !== undefined ? { discountPercent: update.discountPercent.toFixed(2) } : {}),
      ...(update.standardDimensions !== undefined ? { standardDimensions: update.standardDimensions.trim() } : {}),
      ...(update.woodTypeAr !== undefined ? { woodTypeAr: update.woodTypeAr.trim() } : {}),
      ...(update.thicknessMm !== undefined ? { thicknessMm: update.thicknessMm } : {}),
      ...(update.thicknessOptionsMm !== undefined ? { thicknessOptionsMm: update.thicknessOptionsMm } : {}),
      ...(update.available !== undefined ? { available: update.available } : {}),
      ...(update.visible !== undefined ? { visible: update.visible } : {}),
      ...(update.stockQuantity !== undefined ? { stockQuantity: update.stockQuantity } : {}),
      ...(update.featured !== undefined ? { featured: update.featured } : {}),
      updatedAt: now,
    }).where(eq(suknaProducts.id, current.id)).returning();
    if (update.swatches !== undefined) {
      await tx.delete(suknaProductSwatches).where(eq(suknaProductSwatches.productId, current.id));
      if (update.swatches.length) await tx.insert(suknaProductSwatches).values(update.swatches.map((swatch) => ({ ...swatch, productId: current.id })));
    }
    if (update.images !== undefined || update.imageUrl !== undefined) {
      await tx.delete(suknaProductImages).where(eq(suknaProductImages.productId, current.id));
      if (images.length) await tx.insert(suknaProductImages).values(images.map((objectPath, sortOrder) => ({ productId: current.id, objectPath, sortOrder })));
    }
    const swatches = update.swatches === undefined ? currentSwatches : update.swatches.map((swatch) => ({ ...swatch, productId: current.id, createdAt: now }));
    const mappedImages = update.images === undefined && update.imageUrl === undefined
      ? currentImages
      : images.map((objectPath, sortOrder) => ({ id: randomUUID(), productId: current.id, objectPath, sortOrder, createdAt: now }));
    return { row, swatches, images: mappedImages };
  });
  if (!result) throw new ShopError(404, "القطعة غير موجودة.");
  res.json(UpdateProductResponse.parse(productResponse(result.row, result.swatches, result.images)));
});

router.delete("/admin/products/:productId", async (req, res): Promise<void> => {
  const params = DeleteProductParams.safeParse(req.params);
  if (!params.success) throw new ShopError(400, "مرجع قطعة غير صالح.");
  const [product] = await db.update(suknaProducts)
    .set({ visible: false, deletedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(suknaProducts.id, params.data.productId), isNull(suknaProducts.deletedAt)))
    .returning({ id: suknaProducts.id });
  if (!product) throw new ShopError(404, "القطعة غير موجودة.");
  res.status(204).end();
});

router.get("/admin/settings", async (_req, res): Promise<void> => {
  const [settings] = await db.select().from(suknaSettings).where(eq(suknaSettings.id, "shop")).limit(1);
  if (!settings) throw new ShopError(503, "إعدادات الورشة غير جاهزة.");
  res.json(GetAdminSettingsResponse.parse({
    whatsappPhone: settings.whatsappPhone,
    cliqAlias: settings.cliqAlias,
    cliqInstructionsAr: settings.cliqInstructionsAr,
    deliveryLeadTimeAr: settings.deliveryLeadTimeAr,
  }));
});

router.put("/admin/settings", async (req, res): Promise<void> => {
  const parsed = UpdateAdminSettingsBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "بيانات الإعدادات غير صالحة.");
  let whatsappPhone: string;
  try {
    whatsappPhone = normalizeWhatsappPhone(parsed.data.whatsappPhone);
  } catch {
    throw new ShopError(400, "أدخل رقم واتساب دولياً صحيحاً من 8 إلى 15 رقماً.");
  }
  const [settings] = await db.insert(suknaSettings).values({
    id: "shop",
    ...parsed.data,
    whatsappPhone,
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: suknaSettings.id,
    set: { ...parsed.data, whatsappPhone, updatedAt: new Date() },
  }).returning();
  res.json(UpdateAdminSettingsResponse.parse({
    whatsappPhone: settings.whatsappPhone,
    cliqAlias: settings.cliqAlias,
    cliqInstructionsAr: settings.cliqInstructionsAr,
    deliveryLeadTimeAr: settings.deliveryLeadTimeAr,
  }));
});

export default router;
