import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  isNotNull,
} from "drizzle-orm";
import { Router, type IRouter, type Request } from "express";
import {
  CompleteUploadBody,
  CompleteUploadResponse,
  CreateOrderBody,
  CreateOrderResponse,
  CreateUploadUrlBody,
  CreateUploadUrlResponse,
  GetOrderTrackingBody,
  GetOrderTrackingResponse,
  GetProductParams,
  GetProductResponse,
  GetPublicConfigResponse,
  GetShowroomSummaryResponse,
  ListProductsQueryParams,
  ListProductsResponse,
  RecoverOrderBody,
  RecoverOrderResponse,
} from "@workspace/api-zod";
import {
  db,
  suknaOrderItems,
  suknaOrderCycles,
  suknaOrderStageHistory,
  suknaOrders,
  suknaProductImages,
  suknaProducts,
  suknaProductSwatches,
  suknaSettings,
  suknaUploads,
} from "@workspace/db";
import { randomUUID } from "node:crypto";
import { categories, defaultFinishSwatch, defaultSettings, findVariantImage, isCliqConfigured, normalizeWhatsappPhone, parseStandardDimensions, priceAfterDiscount, productThicknessOptions } from "../lib/sukna-catalog";
import { createUploadTarget, inspectStoredObject } from "../lib/app-storage";
import { getAdminSession } from "../lib/admin-auth";
import { mapOrderConfirmation } from "../lib/order-confirmation";
import { recoverOrderConfirmation } from "../lib/order-idempotency";
import {
  allocateDisplayOrderNumber,
  ensureActiveOrderCycle,
  formatDisplayOrderCode,
  lockOrderCycle,
  parseDisplayOrderCode,
} from "../lib/order-cycles";
import {
  applyApprovedCatalogDefaults,
  approvedCatalogDefaults,
  mergeApprovedVariantImages,
  normalizeApprovedDescription,
} from "../lib/approved-catalog-transfer";
import {
  databaseError,
  normalizePhone,
  previewUploadCleanup,
  publicImageUrl,
  requireAdmin,
  ShopError,
  validateUploadMetadata,
  verifyUpload,
} from "../lib/sukna-service";
import { rateLimit } from "../middlewares/shop-security";
import {
  getSuggestedFinish,
  resolveSuggestedFinishIds,
} from "@workspace/api-zod";

const router: IRouter = Router();

function mapProduct(
  row: typeof suknaProducts.$inferSelect,
  swatches: Array<typeof suknaProductSwatches.$inferSelect>,
  images: Array<typeof suknaProductImages.$inferSelect>,
) {
  const configuredImagePaths = [
    ...(row.imageUrl ? [row.imageUrl] : []),
    ...images.sort((a, b) => a.sortOrder - b.sortOrder).map((image) => image.objectPath),
  ];
  const defaults = applyApprovedCatalogDefaults({
    id: row.id,
    slug: row.slug,
    imagePaths: [...new Set(configuredImagePaths)],
    swatches: swatches.map(({ id, nameAr, hex, finish }) => ({ id, nameAr, hex, finish })),
    accessoryColors: row.accessoryColors,
    variantImages: row.variantImages,
  });
  return {
    id: row.id,
    slug: row.slug,
    nameAr: row.nameAr,
    category: row.category,
    descriptionAr: normalizeApprovedDescription(row.id, row.slug, row.descriptionAr),
    imageUrl: publicImageUrl(row.imageUrl),
    images: defaults.imagePaths.map((path) => publicImageUrl(path)).filter((path): path is string => Boolean(path)),
    basePriceJod: Number(row.basePriceJod),
    discountPercent: Number(row.discountPercent),
    standardDimensions: row.standardDimensions,
    woodTypeAr: row.woodTypeAr.replace(/لاتي+ه/g, "لاتيه"),
    accessoryColors: defaults.accessoryColors,
    suggestedFinishes: resolveSuggestedFinishIds(row.category, row.suggestedFinishes),
    thicknessMm: 18,
    thicknessOptionsMm: productThicknessOptions(row.thicknessOptionsMm, row.thicknessMm),
    available: row.available,
    visible: row.visible,
    stockQuantity: row.stockQuantity,
    featured: row.featured,
    swatches: [defaultFinishSwatch],
    variantImages: defaults.variantImages.map((image) => ({
      swatchId: image.swatchId,
      accessoryColorId: image.accessoryColorId,
      imageUrl: publicImageUrl(image.imagePath) ?? "",
    })),
    createdAt: row.createdAt.toISOString(),
  };
}

async function loadProducts(options: { includeHidden?: boolean; category?: string } = {}) {
  const conditions = [isNull(suknaProducts.deletedAt)];
  if (!options.includeHidden) conditions.push(eq(suknaProducts.visible, true));
  if (options.category) conditions.push(eq(suknaProducts.category, options.category as typeof suknaProducts.category.enumValues[number]));
  const rows = await db
    .select()
    .from(suknaProducts)
    .where(and(...conditions))
    .orderBy(desc(suknaProducts.featured), desc(suknaProducts.createdAt))
    .limit(200);
  if (!rows.length) return [];

  const ids = rows.map((row) => row.id);
  const [swatches, images] = await Promise.all([
    db.select().from(suknaProductSwatches).where(inArray(suknaProductSwatches.productId, ids)).orderBy(asc(suknaProductSwatches.createdAt)),
    db.select().from(suknaProductImages).where(and(
      inArray(suknaProductImages.productId, ids),
      eq(suknaProductImages.active, true),
    )).orderBy(asc(suknaProductImages.sortOrder)),
  ]);
  const swatchesByProduct = new Map<string, Array<typeof suknaProductSwatches.$inferSelect>>();
  const imagesByProduct = new Map<string, Array<typeof suknaProductImages.$inferSelect>>();
  for (const swatch of swatches) swatchesByProduct.set(swatch.productId, [...(swatchesByProduct.get(swatch.productId) ?? []), swatch]);
  for (const image of images) imagesByProduct.set(image.productId, [...(imagesByProduct.get(image.productId) ?? []), image]);
  return rows.map((row) => mapProduct(
    row,
    swatchesByProduct.get(row.id) ?? [],
    imagesByProduct.get(row.id) ?? [],
  ));
}

async function orderConfirmation(orderId: string) {
  const [order] = await db.select().from(suknaOrders).where(eq(suknaOrders.id, orderId)).limit(1);
  if (!order) return null;
  const lineItems = await db
    .select()
    .from(suknaOrderItems)
    .where(eq(suknaOrderItems.orderId, order.id))
    .orderBy(asc(suknaOrderItems.id));
  return CreateOrderResponse.parse(mapOrderConfirmation(order, lineItems, publicImageUrl));
}

async function confirmationForAttempt(checkoutAttemptKey: string) {
  const [order] = await db
    .select({ id: suknaOrders.id })
    .from(suknaOrders)
    .where(eq(suknaOrders.checkoutAttemptKey, checkoutAttemptKey))
    .limit(1);
  return order ? orderConfirmation(order.id) : null;
}

router.get("/public/config", async (_req, res): Promise<void> => {
  const [row] = await db.select().from(suknaSettings).where(eq(suknaSettings.id, "shop")).limit(1);
  const settings = row
    ? {
      whatsappPhone: normalizeWhatsappPhone(row.whatsappPhone),
      cliqAlias: row.cliqAlias,
      cliqInstructionsAr: row.cliqInstructionsAr,
      cliqAvailable: isCliqConfigured(row.cliqAlias, row.cliqInstructionsAr),
      deliveryLeadTimeAr: row.deliveryLeadTimeAr,
      heroImageUrl: publicImageUrl(row.heroImagePath),
       seasonalTheme: row.seasonalTheme,
       winterSnowEnabled: row.winterSnowEnabled,
    }
    : defaultSettings;
  res.set("Cache-Control", "no-store").json(GetPublicConfigResponse.parse({
    backendReady: true,
    catalogPreview: false,
    setupMessage: "",
    ...settings,
    cliqAvailable: isCliqConfigured(settings.cliqAlias, settings.cliqInstructionsAr),
  }));
});

router.get("/products", rateLimit("catalog", 120), async (req, res): Promise<void> => {
  const parsed = ListProductsQueryParams.safeParse(req.query);
  if (!parsed.success) throw new ShopError(400, "خيارات البحث غير صحيحة.");
  let list = await loadProducts({ category: parsed.data.category });
  if (parsed.data.q) {
    const query = parsed.data.q.toLocaleLowerCase();
    list = list.filter((product) => `${product.nameAr} ${product.descriptionAr}`.toLocaleLowerCase().includes(query));
  }
  res.set("Cache-Control", "no-store").json(ListProductsResponse.parse(list));
});

router.get("/products/:productId", async (req, res): Promise<void> => {
  const parsed = GetProductParams.safeParse(req.params);
  if (!parsed.success) throw new ShopError(400, "مرجع القطعة غير صحيح.");
  const product = (await loadProducts()).find((entry) => entry.id === parsed.data.productId);
  if (!product) throw new ShopError(404, "القطعة غير موجودة.");
  res.set("Cache-Control", "no-store").json(GetProductResponse.parse(product));
});

router.get("/showroom/summary", async (_req, res): Promise<void> => {
  const list = await loadProducts();
  res.set("Cache-Control", "no-store").json(GetShowroomSummaryResponse.parse({
    productCount: list.length,
    categoryCounts: categories.map((category) => ({
      category,
      count: list.filter((product) => product.category === category).length,
    })),
    featuredProducts: list.filter((product) => product.featured).slice(0, 6),
  }));
});

router.post("/orders/recover", rateLimit("order-recovery", 10, 10 * 60 * 1000), async (req, res): Promise<void> => {
  const parsed = RecoverOrderBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "مرجع محاولة الطلب غير صالح.");
  const result = await recoverOrderConfirmation(() => confirmationForAttempt(parsed.data.checkoutAttemptKey));
  res.set("Cache-Control", "no-store").json(RecoverOrderResponse.parse(result));
});

router.post("/orders", rateLimit("orders", 5, 60 * 60 * 1000), async (req, res): Promise<void> => {
  const parsed = CreateOrderBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "يرجى مراجعة بيانات الطلب والمنتجات.");
  const input = parsed.data;
  const existing = await confirmationForAttempt(input.checkoutAttemptKey);
  if (existing) {
    res.set("Cache-Control", "no-store").status(200).json(existing);
    return;
  }
  if (input.paymentMethod === "cliq") {
    const [settings] = await db.select({
      cliqAlias: suknaSettings.cliqAlias,
      cliqInstructionsAr: suknaSettings.cliqInstructionsAr,
    }).from(suknaSettings).where(eq(suknaSettings.id, "shop")).limit(1);
    if (!isCliqConfigured(settings?.cliqAlias, settings?.cliqInstructionsAr)) {
      throw new ShopError(409, "الدفع عبر كليك غير متاح حالياً. اختر الدفع عند الاستلام.");
    }
  }

  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  if (fullName.split(" ").length < 3) throw new ShopError(400, "يرجى إدخال الاسم الثلاثي.");
  await verifyUpload(input.receiptPath, "receipt");
  const phone = normalizePhone(input.phone);
  const productQuantities = new Map<string, number>();
  for (const item of input.items) {
    productQuantities.set(item.productId, (productQuantities.get(item.productId) ?? 0) + item.quantity);
  }

  const orderId = `SK-${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`;
  const now = new Date();
  try {
    const createdOrderId = await db.transaction(async (tx) => {
      const productIds = [...productQuantities.keys()];
      const productRows = await tx
        .select()
        .from(suknaProducts)
        .where(and(inArray(suknaProducts.id, productIds), isNull(suknaProducts.deletedAt)))
        .for("update");
      const productById = new Map(productRows.map((product) => [product.id, product]));
      const swatches = await tx
        .select()
        .from(suknaProductSwatches)
        .where(inArray(suknaProductSwatches.productId, productIds));
      const swatchesByProduct = new Map<string, Array<typeof suknaProductSwatches.$inferSelect>>();
      for (const swatch of swatches) {
        swatchesByProduct.set(swatch.productId, [...(swatchesByProduct.get(swatch.productId) ?? []), swatch]);
      }
      const items = input.items.map((item) => {
        const product = productById.get(item.productId);
        const requestedQuantity = productQuantities.get(item.productId) ?? item.quantity;
        if (
          !product
          || !product.visible
          || !product.available
          || (product.stockQuantity !== null && product.stockQuantity < requestedQuantity)
        ) {
          throw new ShopError(409, "إحدى القطع غير متاحة بالكمية المطلوبة. حدّث السلة أو تواصل مع الورشة.");
        }
        const defaults = approvedCatalogDefaults(product.id, product.slug);
        const databaseSwatch = (swatchesByProduct.get(product.id) ?? []).find((entry) =>
          entry.hex.toLowerCase() === item.colorHex.toLowerCase() && entry.nameAr === item.colorNameAr,
        );
        const fallbackSwatch = defaults?.latteSwatch ?? defaultFinishSwatch;
        const swatch = databaseSwatch ?? (fallbackSwatch
          && fallbackSwatch.hex.toLowerCase() === item.colorHex.toLowerCase()
          && fallbackSwatch.nameAr === item.colorNameAr
          ? fallbackSwatch
          : undefined);
        if (!swatch) throw new ShopError(400, "لون غير متاح للقطعة المختارة.");
        const hasAccessories = product.accessoryColors.length > 0;
        const handleColor = hasAccessories
          ? product.accessoryColors.find((entry) => entry.id === item.handleColorId)
            ?? defaults?.accessoryColors.find((entry) => entry.id === item.handleColorId)
          : null;
        if (hasAccessories && !handleColor) throw new ShopError(400, "لون الإكسسوارات غير متاح للقطعة المختارة.");
        if (!hasAccessories && item.handleColorId) throw new ShopError(400, "هذه القطعة لا تحتوي على إكسسوارات.");
        const suggestedFinishIds = resolveSuggestedFinishIds(product.category, product.suggestedFinishes);
        if (item.suggestedFinishId && !suggestedFinishIds.includes(item.suggestedFinishId as (typeof suggestedFinishIds)[number])) {
          throw new ShopError(400, "اللون المقترح غير متاح للقطعة المختارة.");
        }
        const suggestedFinishId = item.suggestedFinishId ?? suggestedFinishIds[0] ?? null;
        const suggestedFinish = getSuggestedFinish(suggestedFinishId);
        if (suggestedFinishId && !suggestedFinish) {
          throw new ShopError(400, "اللون المقترح غير صالح.");
        }
        const dimensions = parseStandardDimensions(product.standardDimensions);
        if (!dimensions) throw new ShopError(409, "أبعاد هذه القطعة الثابتة تحتاج إلى مراجعة من الإدارة.");
        const thicknessMm = item.thicknessMm ?? 18;
        if (thicknessMm !== 18) {
          throw new ShopError(400, "سماكة الخشب المختارة غير متاحة لهذه القطعة.");
        }
        return {
          productId: product.id,
          productNameAr: product.nameAr,
          colorNameAr: swatch.nameAr,
          colorHex: swatch.hex,
          handleColorNameAr: handleColor?.nameAr ?? null,
          handleColorHex: handleColor?.hex ?? null,
          suggestedFinishId: suggestedFinish?.id ?? null,
          suggestedFinishNameAr: suggestedFinish?.nameAr ?? null,
          suggestedFinishHex: suggestedFinish?.hex ?? null,
          dimensionsText: `${dimensions.lengthCm} × ${dimensions.widthCm} × ${dimensions.heightCm} سم`,
          dimensions,
          notes: item.notes ?? "",
          quantity: item.quantity,
          priceJod: priceAfterDiscount(Number(product.basePriceJod), Number(product.discountPercent)),
          imageUrl: publicImageUrl(findVariantImage(
            mergeApprovedVariantImages(product.variantImages, defaults?.variantImages ?? []),
            swatch.id,
            handleColor?.id ?? "",
          )) ?? publicImageUrl(product.imageUrl),
          woodTypeAr: product.woodTypeAr,
          thicknessMm,
        };
      });
      const total = Math.round(items.reduce((sum, item) => sum + item.priceJod * item.quantity, 0) * 100) / 100;
      const { cycleId, displayNumber } = await allocateDisplayOrderNumber(tx, now);
      await tx.insert(suknaOrders).values({
        id: orderId,
        cycleId,
        displayNumber,
        checkoutAttemptKey: input.checkoutAttemptKey,
        fullName,
        phone,
        paymentMethod: input.paymentMethod,
        cliqReference: input.cliqReference?.trim() || null,
        receiptPath: input.receiptPath ?? null,
        notes: input.notes?.trim() || null,
        grandTotalJod: total.toFixed(2),
        stage: "received",
        createdAt: now,
        updatedAt: now,
      });
      const uploadPaths = [...new Set([
        input.receiptPath,
      ].filter((path): path is string => Boolean(path)))];
      if (uploadPaths.length) {
        const claimed = await tx.update(suknaUploads)
          .set({ claimedOrderId: orderId })
          .where(and(
            inArray(suknaUploads.objectPath, uploadPaths),
            gt(suknaUploads.expiresAt, now),
            isNotNull(suknaUploads.uploadedAt),
            isNull(suknaUploads.claimedOrderId),
            isNull(suknaUploads.cleanupRunId),
          ))
          .returning({ objectPath: suknaUploads.objectPath });
        if (claimed.length !== uploadPaths.length) {
          throw new ShopError(400, "انتهت صلاحية أحد المرفقات أو جرى استخدامه في طلب آخر. يرجى رفعه مجدداً.");
        }
      }
      await tx.insert(suknaOrderItems).values(items.map((item) => ({
        ...item,
        orderId,
        priceJod: item.priceJod.toFixed(2),
      })));
      await tx.insert(suknaOrderStageHistory).values({ orderId, stage: "received", changedBy: "customer", changedAt: now });
      for (const [productId, quantity] of productQuantities) {
        const product = productById.get(productId);
        if (product?.stockQuantity !== null && product?.stockQuantity !== undefined) {
          await tx.update(suknaProducts)
            .set({ stockQuantity: Math.max(0, product.stockQuantity - quantity), updatedAt: now })
            .where(eq(suknaProducts.id, productId));
        }
      }
      return orderId;
    });
    const confirmation = await orderConfirmation(createdOrderId);
    if (!confirmation) throw new ShopError(500, "تعذر تجهيز تأكيد الطلب.");
    req.log.info({ orderId }, "Furniture order persisted");
    res.set("Cache-Control", "no-store").status(201).json(confirmation);
  } catch (error) {
    const replay = await confirmationForAttempt(input.checkoutAttemptKey);
    if (replay) {
      res.set("Cache-Control", "no-store").status(200).json(replay);
      return;
    }
    if (error instanceof ShopError) throw error;
    databaseError(error);
  }
});

router.post("/orders/tracking", rateLimit("tracking", 30, 10 * 60 * 1000), async (req, res): Promise<void> => {
  const parsed = GetOrderTrackingBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "أدخل رقم الطلب ورقم الهاتف الصحيحين.");
  const cycle = await db.transaction(async (tx) => {
    await lockOrderCycle(tx);
    return ensureActiveOrderCycle(tx);
  });
  const normalizedPhone = normalizePhone(parsed.data.phone);
  const displayNumber = parseDisplayOrderCode(parsed.data.orderId);
  const match = and(
    eq(suknaOrders.cycleId, cycle.id),
    eq(suknaOrders.phone, normalizedPhone),
    displayNumber === null
      ? eq(suknaOrders.id, parsed.data.orderId.trim().toUpperCase())
      : eq(suknaOrders.displayNumber, displayNumber),
  );
  const [order] = await db
    .select({ id: suknaOrders.id, displayNumber: suknaOrders.displayNumber, stage: suknaOrders.stage, updatedAt: suknaOrders.updatedAt })
    .from(suknaOrders)
    .innerJoin(suknaOrderCycles, eq(suknaOrders.cycleId, suknaOrderCycles.id))
    .where(and(match, eq(suknaOrderCycles.active, true)))
    .limit(1);
  if (!order) throw new ShopError(404, "لم نعثر على طلب مطابق.");
  const items = await db.select({
    productNameAr: suknaOrderItems.productNameAr,
    suggestedFinishId: suknaOrderItems.suggestedFinishId,
    suggestedFinishNameAr: suknaOrderItems.suggestedFinishNameAr,
    suggestedFinishHex: suknaOrderItems.suggestedFinishHex,
    quantity: suknaOrderItems.quantity,
  }).from(suknaOrderItems)
    .where(eq(suknaOrderItems.orderId, order.id))
    .orderBy(asc(suknaOrderItems.id));
  res.set("Cache-Control", "no-store").json(GetOrderTrackingResponse.parse({
    orderId: formatDisplayOrderCode(order.displayNumber, order.id),
    currentStage: order.stage,
    updatedAt: order.updatedAt.toISOString(),
    items,
  }));
});

router.post("/uploads/presign", rateLimit("uploads", 20, 60 * 60 * 1000), async (req, res): Promise<void> => {
  const parsed = CreateUploadUrlBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "نوع الملف أو حجمه غير صالح. الحد الأقصى 10 ميغابايت.");
  const { purpose, contentType, sizeBytes } = parsed.data;
  validateUploadMetadata(purpose, contentType, sizeBytes);
  if (purpose === "product-image") await getAdminSession(req);

  let target: Awaited<ReturnType<typeof createUploadTarget>>;
  try {
    target = await createUploadTarget();
  } catch (error) {
    req.log.error({
      purpose,
      operation: "create-upload-target",
      statusCode: error instanceof ShopError ? error.status : 500,
      errorType: error instanceof Error ? error.name : "UnknownError",
    }, "Sukna upload target creation failed");
    throw error;
  }
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
  try {
    await db.insert(suknaUploads).values({
      objectPath: target.objectPath,
      purpose,
      contentType: contentType.toLowerCase(),
      sizeBytes,
      expiresAt,
    });
  } catch (error) {
    req.log.error({
      purpose,
      operation: "persist-upload-metadata",
      errorType: error instanceof Error ? error.name : "UnknownError",
    }, "Sukna upload metadata could not be saved");
    throw error;
  }
  res.status(201).json(CreateUploadUrlResponse.parse(target));
});

router.post("/uploads/complete", rateLimit("upload-complete", 20, 60 * 60 * 1000), async (req, res): Promise<void> => {
  const parsed = CompleteUploadBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "مرجع الملف أو نوعه غير صالح.");
  const { purpose, objectPath } = parsed.data;
  if (purpose === "product-image") await getAdminSession(req);
  const now = new Date();
  const [upload] = await db
    .select()
    .from(suknaUploads)
    .where(and(
      eq(suknaUploads.objectPath, objectPath),
      eq(suknaUploads.purpose, purpose),
      gt(suknaUploads.expiresAt, now),
      isNull(suknaUploads.uploadedAt),
      isNull(suknaUploads.claimedOrderId),
    ))
    .limit(1);
  if (!upload) throw new ShopError(400, "انتهت صلاحية رابط الرفع. ابدأ رفع الملف من جديد.");
  let metadata: Awaited<ReturnType<typeof inspectStoredObject>>;
  try {
    metadata = await inspectStoredObject(objectPath);
  } catch (error) {
    req.log.error({
      purpose,
      operation: "verify-uploaded-object",
      statusCode: error instanceof ShopError ? error.status : 500,
      errorType: error instanceof Error ? error.name : "UnknownError",
    }, "Sukna uploaded object verification failed");
    throw error;
  }
  if (
    !metadata
    || metadata.sizeBytes !== upload.sizeBytes
    || metadata.contentType !== upload.contentType
  ) {
    req.log.warn({
      purpose,
      operation: "verify-uploaded-object",
      expectedSizeBytes: upload.sizeBytes,
      actualSizeBytes: metadata?.sizeBytes ?? null,
      expectedContentType: upload.contentType,
      actualContentType: metadata?.contentType ?? null,
    }, "Sukna uploaded object did not match its upload reservation");
    throw new ShopError(400, "لم يكتمل رفع الملف أو أن نوعه وحجمه لا يطابقان الطلب.");
  }
  let updated: { objectPath: string } | undefined;
  try {
    [updated] = await db.update(suknaUploads)
      .set({ uploadedAt: now })
      .where(and(
        eq(suknaUploads.objectPath, objectPath),
        isNull(suknaUploads.uploadedAt),
        isNull(suknaUploads.claimedOrderId),
      ))
      .returning({ objectPath: suknaUploads.objectPath });
  } catch (error) {
    req.log.error({
      purpose,
      operation: "persist-upload-completion",
      errorType: error instanceof Error ? error.name : "UnknownError",
    }, "Sukna upload completion could not be saved");
    throw error;
  }
  if (!updated) throw new ShopError(409, "اكتمل هذا الرفع مسبقاً.");
  res.json(CompleteUploadResponse.parse({ purpose, objectPath }));
});

router.post(
  "/admin/uploads/cleanup-preview",
  rateLimit("upload-cleanup-preview", 5, 60 * 60 * 1000),
  requireAdmin,
  async (req: Request, res): Promise<void> => {
    const body = req.body as { graceDays?: unknown; limit?: unknown } | null;
    const graceDays = body?.graceDays ?? 30;
    const limit = body?.limit ?? 25;
    if (
      !Number.isInteger(graceDays) || (graceDays as number) < 1 || (graceDays as number) > 365
      || !Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > 100
    ) {
      throw new ShopError(400, "مدة الاحتفاظ يجب أن تكون بين يوم و365 يوماً، والدفعة بين ملف و100 ملف.");
    }
    const report = await previewUploadCleanup(graceDays as number, limit as number);
    req.log.info({
      runId: report.runId,
      graceDays: report.graceDays,
      eligibleCount: report.eligibleCount,
      candidateCount: report.candidateCount,
      claimedSkippedCount: report.claimedSkippedCount,
      orderReferenceSkippedCount: report.orderReferenceSkippedCount,
      activeReservationSkippedCount: report.activeReservationSkippedCount,
    }, "Sukna upload cleanup dry run recorded");
    res.set("Cache-Control", "no-store").json(report);
  },
);

export default router;
