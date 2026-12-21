import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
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
  ArchiveOrderCycleBody,
  ArchiveOrderCycleResponse,
  GetCurrentOrderCycleResponse,
  ListAdminOrderArchivesResponse,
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
  PreviewOrderCycleArchiveResponse,
} from "@workspace/api-zod";
import {
  db,
  suknaOrderArchives,
  suknaOrderCycles,
  suknaOrderItems,
  suknaOrderStageHistory,
  suknaOrders,
  suknaProductImages,
  suknaProducts,
  suknaProductSwatches,
  suknaSettings,
} from "@workspace/db";
import { randomUUID } from "node:crypto";
import { hasUniqueAccessoryColors, hasValidVariantImages, normalizeWhatsappPhone, parseStandardDimensions, productThicknessOptions, stages } from "../lib/sukna-catalog";
import {
  approvedCatalogProducts,
  approvedAccessoryRepairs,
  approvedDescriptionRepairs,
  approvedDimensionRepairs,
  mergeApprovedVariantImages,
  missingApprovedImagePaths,
  normalizeApprovedAccessoryColors,
  normalizeApprovedDescription,
  partitionApprovedCatalog,
} from "../lib/approved-catalog-transfer";
import {
  createUploadTarget,
  deleteStoredObject,
  getObjectReadUrl,
  inspectStoredObject,
} from "../lib/app-storage";
import {
  buildCycleArchiveCsv,
  cycleSnapshotToken,
  ensureActiveOrderCycle,
  formatDisplayOrderCode,
  getAmmanMonthRange,
  lockOrderCycle,
  readCycleSnapshot,
  storeReportBeforeCycleCommit,
} from "../lib/order-cycles";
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
import {
  isValidSuggestedFinishIds,
  resolveSuggestedFinishIds,
} from "@workspace/api-zod";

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
    descriptionAr: normalizeApprovedDescription(row.id, row.slug, row.descriptionAr),
    imageUrl: publicImageUrl(row.imageUrl),
    images: imagePaths.map((path) => publicImageUrl(path)).filter((path): path is string => Boolean(path)),
    basePriceJod: Number(row.basePriceJod),
    discountPercent: Number(row.discountPercent),
    standardDimensions: row.standardDimensions,
    woodTypeAr: row.woodTypeAr,
    accessoryColors: normalizeApprovedAccessoryColors(row.id, row.slug, row.accessoryColors, row.variantImages),
    suggestedFinishes: resolveSuggestedFinishIds(row.category, row.suggestedFinishes),
    thicknessMm: 18,
    thicknessOptionsMm: productThicknessOptions(row.thicknessOptionsMm, row.thicknessMm),
    available: row.available,
    visible: row.visible,
    stockQuantity: row.stockQuantity,
    featured: row.featured,
    swatches: swatches.map(({ id, nameAr, hex, finish }) => ({ id, nameAr, hex, finish })),
    variantImages: row.variantImages.map((image) => ({
      swatchId: image.swatchId,
      accessoryColorId: image.accessoryColorId,
      imageUrl: publicImageUrl(image.imagePath) ?? "",
    })),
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
    db.select().from(suknaProductImages).where(and(
      inArray(suknaProductImages.productId, ids),
      eq(suknaProductImages.active, true),
    )).orderBy(asc(suknaProductImages.sortOrder)),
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
    orderId: formatDisplayOrderCode(order.displayNumber, order.id),
    internalOrderId: order.id,
    fullName: order.fullName,
    phone: order.phone,
    paymentMethod: order.paymentMethod,
    cliqReference: order.cliqReference,
    receiptPath: privateFileUrl(order.receiptPath),
    notes: order.notes,
    items: (itemsByOrder.get(order.id) ?? []).map((item) => ({
      productId: item.productId,
      productNameAr: item.productNameAr,
      colorNameAr: item.colorNameAr,
      colorHex: item.colorHex,
      handleColorNameAr: item.handleColorNameAr ?? null,
      handleColorHex: item.handleColorHex ?? null,
      suggestedFinishId: item.suggestedFinishId ?? null,
      suggestedFinishNameAr: item.suggestedFinishNameAr ?? null,
      suggestedFinishHex: item.suggestedFinishHex ?? null,
      dimensionsText: item.dimensionsText,
      dimensions: item.dimensions,
      notes: item.notes,
      priceJod: Number(item.priceJod),
      quantity: item.quantity,
      imageUrl: publicImageUrl(item.imageUrl),
      woodTypeAr: item.woodTypeAr,
      thicknessMm: 18,
    })),
    grandTotalJod: Number(order.grandTotalJod),
    stage: order.stage,
    createdAt: order.createdAt.toISOString(),
  }));
}

async function loadAdminOrders(stage?: string, limit = 200) {
  const cycle = await db.transaction(async (tx) => {
    await lockOrderCycle(tx);
    return ensureActiveOrderCycle(tx);
  });
  const filter = stage
    ? and(eq(suknaOrders.cycleId, cycle.id), eq(suknaOrders.stage, stage as typeof suknaOrders.stage.enumValues[number]))
    : eq(suknaOrders.cycleId, cycle.id);
  const orders = await db.select().from(suknaOrders).where(filter)
    .orderBy(desc(suknaOrders.createdAt)).limit(limit);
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

async function loadCycleSnapshot(cycleId: string) {
  try {
    return await db.transaction(async (tx) => readCycleSnapshot(tx, cycleId));
  } catch (error) {
    if (error instanceof Error && error.message === "cycle report order limit exceeded") {
      throw new ShopError(413, "تجاوزت الدورة الحد المدعوم لملخص الأرشيف.");
    }
    throw error;
  }
}

function cycleSummary(orders: Awaited<ReturnType<typeof loadCycleSnapshot>>) {
  const total = orders.reduce((sum, order) => sum + Number(order.grandTotalJod), 0);
  const deliveredCount = orders.filter((order) => order.stage === "delivered").length;
  return {
    orderCount: orders.length,
    grossTotalJod: Math.round(total * 100) / 100,
    deliveredCount,
    pendingCount: orders.length - deliveredCount,
    stageCounts: stages.map((stage) => ({
      stage,
      count: orders.filter((order) => order.stage === stage).length,
    })),
  };
}

async function readResponseWithinLimit(response: Response, maxBytes: number): Promise<Buffer> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new ShopError(413, "ملف التقرير يتجاوز الحد المسموح.");
  }
  if (!response.body) throw new ShopError(503, "تعذر تحميل تقرير الأرشيف حالياً.");
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new ShopError(413, "ملف التقرير يتجاوز الحد المسموح.");
      }
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    if (error instanceof ShopError) throw error;
    throw new ShopError(503, "تعذر تحميل تقرير الأرشيف حالياً.");
  } finally {
    reader.releaseLock();
  }
  if (!total) throw new ShopError(503, "تعذر تحميل تقرير الأرشيف حالياً.");
  return Buffer.concat(chunks, total);
}

router.get("/admin/order-cycles/current", async (_req, res): Promise<void> => {
  const now = new Date();
  const cycle = await db.transaction(async (tx) => {
    await lockOrderCycle(tx);
    return ensureActiveOrderCycle(tx, now);
  });
  const orders = await loadCycleSnapshot(cycle.id);
  const monthRange = getAmmanMonthRange(now);
  const monthOrders = await db.select({
    grandTotalJod: suknaOrders.grandTotalJod,
  }).from(suknaOrders).where(and(
    gte(suknaOrders.createdAt, monthRange.start),
    lt(suknaOrders.createdAt, monthRange.end),
  ));
  res.set("Cache-Control", "no-store").json(GetCurrentOrderCycleResponse.parse({
    cycleId: cycle.id,
    startedAt: cycle.startedAt.toISOString(),
    ...cycleSummary(orders),
    monthOrderCount: monthOrders.length,
    monthTotalJod: Math.round(monthOrders.reduce((sum, order) => sum + Number(order.grandTotalJod), 0) * 100) / 100,
    monthStartAt: monthRange.start.toISOString(),
    monthEndAt: monthRange.end.toISOString(),
  }));
});

router.post("/admin/order-cycles/preview", async (_req, res): Promise<void> => {
  const now = new Date();
  const cycle = await db.transaction(async (tx) => {
    await lockOrderCycle(tx);
    return ensureActiveOrderCycle(tx, now);
  });
  const orders = await loadCycleSnapshot(cycle.id);
  res.set("Cache-Control", "no-store").json(PreviewOrderCycleArchiveResponse.parse({
    cycleId: cycle.id,
    snapshotToken: cycleSnapshotToken(orders),
    startedAt: cycle.startedAt.toISOString(),
    previewedAt: now.toISOString(),
    ...cycleSummary(orders),
  }));
});

router.get("/admin/order-cycles/archives", async (_req, res): Promise<void> => {
  const archives = await db.select().from(suknaOrderArchives)
    .orderBy(desc(suknaOrderArchives.createdAt))
    .limit(100);
  res.set("Cache-Control", "no-store").json(ListAdminOrderArchivesResponse.parse(archives.map((archive) => ({
    id: archive.id,
    cycleId: archive.cycleId,
    orderCount: archive.orderCount,
    deliveredCount: archive.deliveredCount,
    pendingCount: archive.pendingCount,
    grossTotalJod: Number(archive.grossTotalJod),
    periodStart: archive.periodStart.toISOString(),
    periodEnd: archive.periodEnd.toISOString(),
    archivedAt: archive.createdAt.toISOString(),
    downloadUrl: `/api/admin/order-cycles/archives/${archive.id}/download`,
  }))));
});

router.post(
  "/admin/order-cycles/archive",
  rateLimit("order-cycle-archive", 3, 60 * 60 * 1000),
  async (req, res): Promise<void> => {
    const parsed = ArchiveOrderCycleBody.safeParse(req.body);
    if (!parsed.success || parsed.data.confirm !== true) {
      throw new ShopError(400, "أكّد أرشفة الدورة بعد مراجعة ملخصها.");
    }
    const { cycleId, snapshotToken } = parsed.data;
    const [requestedCycle] = await db.select({ startedAt: suknaOrderCycles.startedAt })
      .from(suknaOrderCycles)
      .where(and(eq(suknaOrderCycles.id, cycleId), eq(suknaOrderCycles.active, true)))
      .limit(1);
    if (!requestedCycle) throw new ShopError(409, "هذه الدورة لم تعد نشطة. حدّث المعاينة.");
    const snapshot = await loadCycleSnapshot(cycleId);
    if (snapshot.length > 5000) throw new ShopError(413, "عدد الطلبات أكبر من الحد الآمن لإنشاء التقرير.");
    if (cycleSnapshotToken(snapshot) !== snapshotToken) {
      throw new ShopError(409, "تغيّرت طلبات الدورة منذ المعاينة. راجع الملخص وحدّثه قبل الأرشفة.");
    }

    const now = new Date();
    const summary = cycleSummary(snapshot);
    const monthRange = getAmmanMonthRange(now);
    const monthOrders = await db.select({
      grandTotalJod: suknaOrders.grandTotalJod,
    }).from(suknaOrders).where(and(
      gte(suknaOrders.createdAt, monthRange.start),
      lt(suknaOrders.createdAt, monthRange.end),
    ));
    const reportContents = buildCycleArchiveCsv(snapshot, {
      cycleStartedAt: requestedCycle.startedAt.toISOString(),
      archivedAt: now.toISOString(),
      cycle: summary,
      month: {
        startAt: monthRange.start.toISOString(),
        endAt: monthRange.end.toISOString(),
        orderCount: monthOrders.length,
        totalJod: Math.round(monthOrders.reduce((sum, order) => sum + Number(order.grandTotalJod), 0) * 100) / 100,
      },
    });
    if (Buffer.byteLength(reportContents, "utf8") > 10 * 1024 * 1024) {
      throw new ShopError(413, "حجم تقرير الأرشيف تجاوز الحد الآمن. لم تتغير الدورة.");
    }
    const target = await createUploadTarget();
    const archived = await storeReportBeforeCycleCommit({
      storeReport: async () => {
      let uploadResponse: Response;
      try {
        uploadResponse = await fetch(target.signedUrl, {
          method: "PUT",
          headers: { "Content-Type": "text/csv; charset=utf-8" },
          body: reportContents,
          signal: AbortSignal.timeout(20_000),
        });
      } catch {
        throw new ShopError(503, "تعذر حفظ تقرير الأرشيف في مساحة الملفات. لم تتغير الدورة.");
      }
      if (!uploadResponse.ok) throw new ShopError(503, "تعذر حفظ تقرير الأرشيف في مساحة الملفات. لم تتغير الدورة.");
      const metadata = await inspectStoredObject(target.objectPath);
      if (!metadata || !metadata.contentType.startsWith("text/csv") || metadata.sizeBytes > 10 * 1024 * 1024) {
        throw new ShopError(503, "تعذر التحقق من ملف التقرير. لم تتغير الدورة.");
      }
      },
      commitCycle: async () => {
        const result = await db.transaction(async (tx) => {
        await lockOrderCycle(tx);
        const [cycle] = await tx.select().from(suknaOrderCycles)
          .where(and(eq(suknaOrderCycles.id, cycleId), eq(suknaOrderCycles.active, true)))
          .for("update")
          .limit(1);
        if (!cycle) return null;
        const currentSnapshot = await readCycleSnapshot(tx, cycle.id);
        if (cycleSnapshotToken(currentSnapshot) !== snapshotToken) return null;
        const [archive] = await tx.insert(suknaOrderArchives).values({
          cycleId: cycle.id,
          objectPath: target.objectPath,
          orderCount: summary.orderCount,
          deliveredCount: summary.deliveredCount,
          pendingCount: summary.pendingCount,
          grossTotalJod: summary.grossTotalJod.toFixed(2),
          periodStart: cycle.startedAt,
          periodEnd: now,
          createdAt: now,
        }).returning();
        await tx.update(suknaOrderCycles)
          .set({ active: false, archivedAt: now })
          .where(eq(suknaOrderCycles.id, cycle.id));
        const [nextCycle] = await tx.insert(suknaOrderCycles).values({
          active: true,
          nextOrderNumber: 1,
          startedAt: now,
          archivedAt: null,
        }).returning();
        return { archive, nextCycle };
      });
        if (!result) {
          throw new ShopError(409, "تغيّرت الطلبات أثناء تجهيز التقرير. لم تُؤرشف الدورة؛ أعد المعاينة.");
        }
        return result;
      },
      discardReport: async () => {
        try {
          await deleteStoredObject(target.objectPath);
        } catch (cleanupError) {
          req.log.warn({ errorType: cleanupError instanceof Error ? cleanupError.name : "UnknownError" }, "Unreferenced cycle report cleanup failed");
          throw cleanupError;
        }
      },
    });
    req.log.info({ cycleId, orderCount: summary.orderCount }, "Sukna order cycle archived");
    res.set("Cache-Control", "no-store").json(ArchiveOrderCycleResponse.parse({
      id: archived.archive.id,
      cycleId: archived.archive.cycleId,
      orderCount: archived.archive.orderCount,
      deliveredCount: archived.archive.deliveredCount,
      pendingCount: archived.archive.pendingCount,
      grossTotalJod: Number(archived.archive.grossTotalJod),
      periodStart: archived.archive.periodStart.toISOString(),
      periodEnd: archived.archive.periodEnd.toISOString(),
      archivedAt: archived.archive.createdAt.toISOString(),
      downloadUrl: `/api/admin/order-cycles/archives/${archived.archive.id}/download`,
      nextCycleId: archived.nextCycle.id,
    }));
  },
);

router.get("/admin/order-cycles/archives/:archiveId/download", async (req, res): Promise<void> => {
  const archiveId = Array.isArray(req.params.archiveId) ? req.params.archiveId[0] : req.params.archiveId;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(archiveId)) {
    throw new ShopError(404, "التقرير غير موجود.");
  }
  const [archive] = await db.select().from(suknaOrderArchives)
    .where(eq(suknaOrderArchives.id, archiveId))
    .limit(1);
  if (!archive) throw new ShopError(404, "التقرير غير موجود.");
  const signedUrl = await getObjectReadUrl(archive.objectPath, 60);
  let report: Response;
  try {
    report = await fetch(signedUrl, { signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ShopError(503, "تعذر تحميل تقرير الأرشيف حالياً.");
  }
  if (!report.ok) throw new ShopError(503, "تعذر تحميل تقرير الأرشيف حالياً.");
  const bytes = await readResponseWithinLimit(report, 10 * 1024 * 1024);
  res.status(200)
    .set("Content-Type", "text/csv; charset=utf-8")
    .set("Content-Disposition", `attachment; filename="sukna-cycle-${archive.id}.csv"`)
    .set("X-Content-Type-Options", "nosniff")
    .set("Cache-Control", "private, no-store")
    .send(bytes);
});

router.get("/admin/orders", async (req: Request, res): Promise<void> => {
  const parsed = ListAdminOrdersQueryParams.safeParse(req.query);
  if (!parsed.success) throw new ShopError(400, "مرحلة غير صالحة.");
  res.set("Cache-Control", "no-store").json(ListAdminOrdersResponse.parse(await loadAdminOrders(parsed.data.stage)));
});

router.get("/admin/dashboard", async (_req, res): Promise<void> => {
  const cycle = await db.transaction(async (tx) => {
    await lockOrderCycle(tx);
    return ensureActiveOrderCycle(tx);
  });
  const [[orderCount], [productCount], stageRows, recentOrders] = await Promise.all([
    db.select({ value: count() }).from(suknaOrders).where(eq(suknaOrders.cycleId, cycle.id)),
    db.select({ value: count() }).from(suknaProducts).where(isNull(suknaProducts.deletedAt)),
    db.select({ stage: suknaOrders.stage, value: count() }).from(suknaOrders)
      .where(eq(suknaOrders.cycleId, cycle.id)).groupBy(suknaOrders.stage),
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
    await lockOrderCycle(tx);
    const cycle = await ensureActiveOrderCycle(tx);
    const [order] = await tx.select({ id: suknaOrders.id })
      .from(suknaOrders)
      .where(and(eq(suknaOrders.id, params.data.orderId), eq(suknaOrders.cycleId, cycle.id)))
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
      nameAr: suknaProducts.nameAr,
      standardDimensions: suknaProducts.standardDimensions,
      descriptionAr: suknaProducts.descriptionAr,
      accessoryColors: suknaProducts.accessoryColors,
      variantImages: suknaProducts.variantImages,
    }).from(suknaProducts).where(or(
      inArray(suknaProducts.id, ids),
      inArray(suknaProducts.slug, slugs),
    ));
    const { pending, skippedProductIds } = partitionApprovedCatalog(existing);
    const dimensionRepairs = approvedDimensionRepairs(existing);
    const descriptionRepairs = approvedDescriptionRepairs(existing);
    const accessoryRepairs = approvedAccessoryRepairs(existing);

    if (pending.length) {
      const pendingImagePaths = pending.flatMap((product) => product.imagePaths);
      if (pendingImagePaths.some((path) => safeImagePath(path) !== path)) {
        throw new ShopError(503, "مسارات صور المنتجات غير صالحة في إعداد النقل.");
      }
      const imagesToVerify = pendingImagePaths.filter((path) => path.startsWith("/objects/uploads/"));
      const metadata = await Promise.all(imagesToVerify.map(async (path) => {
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
    const updatedDimensions: Array<{ id: string; nameAr: string; standardDimensions: string }> = [];
    const updatedDescriptions: Array<{ id: string; nameAr: string }> = [];
    const updatedAccessoryProducts: Array<{ id: string; nameAr: string }> = [];
    const addedDefaultFinishProducts: Array<{ id: string; nameAr: string }> = [];
    const updatedMediaProducts: Array<{ id: string; nameAr: string; addedImageCount: number }> = [];
    let normalizedThicknessProducts = 0;
    let normalizedOrderItems = 0;
    const skippedDuringInsert: string[] = [];
    await db.transaction(async (tx) => {
      const existingApprovedIds = [...new Set(existing.filter((row) => ids.includes(row.id)).map((row) => row.id))];
      if (existingApprovedIds.length) {
        const [defaultFinishProduct] = approvedCatalogProducts;
        const latteSwatch = defaultFinishProduct?.swatches.find((swatch) => swatch.id === "latte");
        const [currentProducts, currentSwatches, currentImages] = await Promise.all([
          tx.select({
            id: suknaProducts.id,
            nameAr: suknaProducts.nameAr,
            imageUrl: suknaProducts.imageUrl,
            variantImages: suknaProducts.variantImages,
          })
            .from(suknaProducts)
            .where(inArray(suknaProducts.id, existingApprovedIds))
            .for("update"),
          tx.select({ productId: suknaProductSwatches.productId })
            .from(suknaProductSwatches)
            .where(and(
              inArray(suknaProductSwatches.productId, existingApprovedIds),
              eq(suknaProductSwatches.id, "latte"),
            )),
          tx.select({
            productId: suknaProductImages.productId,
            objectPath: suknaProductImages.objectPath,
            sortOrder: suknaProductImages.sortOrder,
          }).from(suknaProductImages)
            .where(inArray(suknaProductImages.productId, existingApprovedIds)),
        ]);
        const productsWithLatte = new Set(currentSwatches.map((swatch) => swatch.productId));
        const imagesByProduct = new Map<string, typeof currentImages>();
        for (const image of currentImages) {
          const grouped = imagesByProduct.get(image.productId) ?? [];
          grouped.push(image);
          imagesByProduct.set(image.productId, grouped);
        }
        for (const product of currentProducts) {
          if (latteSwatch && !productsWithLatte.has(product.id)) {
            await tx.insert(suknaProductSwatches).values({
              ...latteSwatch,
              productId: product.id,
              createdAt: new Date(),
            }).onConflictDoNothing();
            addedDefaultFinishProducts.push(product);
          }
          const approvedProduct = approvedCatalogProducts.find((candidate) => candidate.id === product.id);
          if (!approvedProduct) continue;
          const existingProductImages = imagesByProduct.get(product.id) ?? [];
          const existingPaths = new Set(existingProductImages.map((image) => image.objectPath));
          const newPaths = missingApprovedImagePaths([...existingPaths], approvedProduct.imagePaths);
          if (newPaths.length) {
            const nextSortOrder = Math.max(-1, ...existingProductImages.map((image) => image.sortOrder)) + 1;
            await tx.insert(suknaProductImages).values(newPaths.map((objectPath, index) => ({
              productId: product.id,
              objectPath,
              sortOrder: nextSortOrder + index,
            }))).onConflictDoNothing();
          }
          const existingMappings = product.variantImages ?? [];
          const mergedMappings = mergeApprovedVariantImages(existingMappings, approvedProduct.variantImages);
          const newMappings = mergedMappings.slice(existingMappings.length);
          const nextImageUrl = approvedProduct.imagePaths[0] ?? product.imageUrl;
          const imageUrlChanged = Boolean(nextImageUrl && nextImageUrl !== product.imageUrl);
          if (newPaths.length || newMappings.length || imageUrlChanged) {
            await tx.update(suknaProducts).set({
              ...(imageUrlChanged ? { imageUrl: nextImageUrl } : {}),
              ...(newMappings.length ? { variantImages: mergedMappings } : {}),
              updatedAt: new Date(),
            }).where(eq(suknaProducts.id, product.id));
            updatedMediaProducts.push({ id: product.id, nameAr: product.nameAr, addedImageCount: newPaths.length });
          }
        }
      }
      for (const repair of descriptionRepairs) {
        const [current] = await tx.select({
          id: suknaProducts.id,
          slug: suknaProducts.slug,
          descriptionAr: suknaProducts.descriptionAr,
        }).from(suknaProducts)
          .where(eq(suknaProducts.id, repair.id))
          .for("update")
          .limit(1);
        if (!current) continue;
        const descriptionAr = normalizeApprovedDescription(current.id, current.slug, current.descriptionAr);
        if (descriptionAr === current.descriptionAr) continue;
        await tx.update(suknaProducts)
          .set({ descriptionAr, updatedAt: new Date() })
          .where(eq(suknaProducts.id, current.id));
        updatedDescriptions.push({ id: current.id, nameAr: repair.nameAr });
      }
      for (const repair of accessoryRepairs) {
        const [current] = await tx.select({
          id: suknaProducts.id,
          slug: suknaProducts.slug,
          accessoryColors: suknaProducts.accessoryColors,
          variantImages: suknaProducts.variantImages,
        }).from(suknaProducts)
          .where(eq(suknaProducts.id, repair.id))
          .for("update")
          .limit(1);
        if (!current) continue;
        const accessoryColors = normalizeApprovedAccessoryColors(
          current.id,
          current.slug,
          current.accessoryColors,
          current.variantImages,
        );
        const unchanged = accessoryColors.length === current.accessoryColors.length
          && accessoryColors.every((color, index) => color.id === current.accessoryColors[index]?.id);
        if (unchanged) continue;
        await tx.update(suknaProducts)
          .set({ accessoryColors, updatedAt: new Date() })
          .where(eq(suknaProducts.id, current.id));
        updatedAccessoryProducts.push({ id: current.id, nameAr: repair.nameAr });
      }
      for (const repair of dimensionRepairs) {
        const [current] = await tx.select({
          id: suknaProducts.id,
          standardDimensions: suknaProducts.standardDimensions,
        }).from(suknaProducts)
          .where(eq(suknaProducts.id, repair.id))
          .for("update")
          .limit(1);
        if (!current || parseStandardDimensions(current.standardDimensions)) continue;
        await tx.update(suknaProducts)
          .set({ standardDimensions: repair.standardDimensions, updatedAt: new Date() })
          .where(eq(suknaProducts.id, repair.id));
        updatedDimensions.push(repair);
      }
      for (const product of pending) {
        const now = new Date();
        const [row] = await tx.insert(suknaProducts).values({
          id: product.id,
          slug: product.slug,
          nameAr: product.nameAr,
          category: product.category,
          descriptionAr: product.descriptionAr,
          imageUrl: product.imagePaths[0],
          variantImages: product.variantImages.map((image) => ({ ...image })),
          basePriceJod: product.basePriceJod.toFixed(2),
          discountPercent: "0.00",
          standardDimensions: product.standardDimensions,
          woodTypeAr: product.woodTypeAr,
          accessoryColors: [...product.accessoryColors],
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

      const normalizedProducts = await tx.update(suknaProducts)
        .set({ thicknessMm: 18, thicknessOptionsMm: [18], updatedAt: new Date() })
        .where(or(
          isNull(suknaProducts.thicknessMm),
          ne(suknaProducts.thicknessMm, 18),
          sql`${suknaProducts.thicknessOptionsMm} IS DISTINCT FROM ARRAY[18]::integer[]`,
        ))
        .returning({ id: suknaProducts.id });
      normalizedThicknessProducts = normalizedProducts.length;

      const normalizedItems = await tx.update(suknaOrderItems)
        .set({ thicknessMm: 18 })
        .where(or(isNull(suknaOrderItems.thicknessMm), ne(suknaOrderItems.thicknessMm, 18)))
        .returning({ id: suknaOrderItems.id });
      normalizedOrderItems = normalizedItems.length;
    });

    const result = TransferApprovedCatalogResponse.parse({
      insertedProducts,
      updatedDimensions,
      updatedDescriptions,
      updatedAccessoryProducts,
      addedDefaultFinishProducts,
      updatedMediaProducts,
      normalizedThicknessProducts,
      normalizedOrderItems,
      skippedProductIds: [...new Set([...skippedProductIds, ...skippedDuringInsert])],
    });
    req.log.info({
      insertedCount: result.insertedProducts.length,
      skippedCount: result.skippedProductIds.length,
      addedDefaultFinishCount: result.addedDefaultFinishProducts.length,
      updatedMediaCount: result.updatedMediaProducts.length,
      updatedDescriptionCount: result.updatedDescriptions.length,
      updatedAccessoryProductCount: result.updatedAccessoryProducts.length,
      normalizedThicknessProducts: result.normalizedThicknessProducts,
      normalizedOrderItems: result.normalizedOrderItems,
    }, "Approved product catalog transferred");
    res.set("Cache-Control", "no-store").json(result);
  },
);

router.post("/admin/products", async (req, res): Promise<void> => {
  const parsed = CreateProductBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "راجع اسم القطعة وسعرها ومواصفاتها.");
  const input = parsed.data;
  if (!hasUniqueAccessoryColors(input.accessoryColors) || !parseStandardDimensions(input.standardDimensions)
    || !isValidSuggestedFinishIds(input.suggestedFinishes)) {
    throw new ShopError(400, "أدخل أبعاداً ثابتة صحيحة وتحقق من ألوان الإكسسوارات والألوان المقترحة.");
  }
  const now = new Date();
  const productId = randomUUID();
  const safeImages = [...new Set((input.images ?? []).map((path) => safeImagePath(path)).filter((path): path is string => Boolean(path)))];
  const imageUrl = safeImagePath(input.imageUrl) ?? safeImages[0] ?? null;
  const images = [...new Set([...safeImages, ...(imageUrl ? [imageUrl] : [])])];
  let variantImages: Array<{ swatchId: string | null; accessoryColorId: string | null; imagePath: string }>;
  try {
    variantImages = (input.variantImages ?? []).map((image) => {
      const imagePath = safeImagePath(image.imageUrl);
      if (!imagePath) throw new ShopError(400, "اختر صورة محفوظة لكل توليفة.");
      return { swatchId: image.swatchId, accessoryColorId: image.accessoryColorId, imagePath };
    });
  } catch {
    throw new ShopError(400, "اختر صورة محفوظة من معرض المنتج لكل توليفة.");
  }
  if (!hasValidVariantImages(variantImages, input.swatches.map((swatch) => swatch.id), input.accessoryColors.map((color) => color.id), images)) {
    throw new ShopError(400, "اربط كل صورة بتشطيب أو لون أيادٍ موجودين واختر صورة من المعرض.");
  }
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
      accessoryColors: input.accessoryColors,
      suggestedFinishes: input.suggestedFinishes,
      variantImages,
      thicknessMm: 18,
      thicknessOptionsMm: [18],
      available: input.available,
      visible: input.visible,
      stockQuantity: input.stockQuantity,
      featured: input.featured,
      createdAt: now,
      updatedAt: now,
    }).returning();
    if (input.swatches.length) await tx.insert(suknaProductSwatches).values(input.swatches.map((swatch) => ({ ...swatch, productId })));
    if (images.length) await tx.insert(suknaProductImages).values(images.map((objectPath, sortOrder) => ({ productId, objectPath, sortOrder })));
    return { row, swatches: input.swatches.map((swatch) => ({ ...swatch, productId, createdAt: now })), images: images.map((objectPath, sortOrder) => ({ id: randomUUID(), productId, objectPath, sortOrder, active: true, createdAt: now })) };
  });
  res.status(201).json(CreateProductResponse.parse(productResponse(product.row, product.swatches, product.images)));
});

router.patch("/admin/products/:productId", async (req, res): Promise<void> => {
  const params = UpdateProductParams.safeParse(req.params);
  const body = UpdateProductBody.safeParse(req.body);
  if (!params.success || !body.success) throw new ShopError(400, "بيانات القطعة غير صالحة.");
  const update = body.data;
  if (
    (update.accessoryColors !== undefined && !hasUniqueAccessoryColors(update.accessoryColors))
    || (update.standardDimensions !== undefined && !parseStandardDimensions(update.standardDimensions))
    || (update.suggestedFinishes !== undefined && !isValidSuggestedFinishIds(update.suggestedFinishes))
  ) {
    throw new ShopError(400, "أدخل أبعاداً ثابتة صحيحة وتحقق من ألوان الإكسسوارات والألوان المقترحة.");
  }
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
      ? await tx.select().from(suknaProductImages).where(and(
        eq(suknaProductImages.productId, current.id),
        eq(suknaProductImages.active, true),
      )).orderBy(asc(suknaProductImages.sortOrder))
      : [];
    const safeImages = update.images === undefined
      ? currentImages.map((image) => image.objectPath)
      : [...new Set(update.images.map((path) => safeImagePath(path)).filter((path): path is string => Boolean(path)))];
    const nextImageUrl = update.imageUrl === undefined ? current.imageUrl : safeImagePath(update.imageUrl);
    const imageUrl = nextImageUrl ?? safeImages[0] ?? null;
    const images = [...new Set([...safeImages, ...(imageUrl ? [imageUrl] : [])])];
    const accessoryColors = update.accessoryColors ?? current.accessoryColors;
    let variantImages: Array<{ swatchId: string | null; accessoryColorId: string | null; imagePath: string }>;
    try {
      if (update.variantImages !== undefined) {
        variantImages = update.variantImages.map((image) => {
          const imagePath = safeImagePath(image.imageUrl);
          if (!imagePath) throw new ShopError(400, "اختر صورة محفوظة لكل توليفة.");
          return { swatchId: image.swatchId, accessoryColorId: image.accessoryColorId, imagePath };
        });
      } else {
        variantImages = current.variantImages.map((image) => ({ ...image }));
      }
    } catch {
      throw new ShopError(400, "اختر صورة محفوظة من معرض المنتج لكل توليفة.");
    }
    if (!hasValidVariantImages(variantImages, currentSwatches.map((swatch) => swatch.id), accessoryColors.map((color) => color.id), images)) {
      throw new ShopError(400, "اربط كل صورة بتشطيب أو لون أيادٍ موجودين واختر صورة من المعرض.");
    }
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
      ...(update.accessoryColors !== undefined ? { accessoryColors: update.accessoryColors } : {}),
      ...(update.suggestedFinishes !== undefined ? { suggestedFinishes: update.suggestedFinishes } : {}),
      variantImages,
      thicknessMm: 18,
      thicknessOptionsMm: [18],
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
      await tx.update(suknaProductImages)
        .set({ active: false })
        .where(and(eq(suknaProductImages.productId, current.id), eq(suknaProductImages.active, true)));
      if (images.length) {
        for (const [sortOrder, objectPath] of images.entries()) {
          await tx.insert(suknaProductImages).values({
            productId: current.id,
            objectPath,
            sortOrder,
            active: true,
          }).onConflictDoUpdate({
            target: [suknaProductImages.productId, suknaProductImages.objectPath],
            set: { sortOrder, active: true },
          });
        }
      }
    }
    const swatches = update.swatches === undefined ? currentSwatches : update.swatches.map((swatch) => ({ ...swatch, productId: current.id, createdAt: now }));
    const mappedImages = update.images === undefined && update.imageUrl === undefined
      ? currentImages
      : images.map((objectPath, sortOrder) => ({ id: randomUUID(), productId: current.id, objectPath, sortOrder, active: true, createdAt: now }));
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
    heroImageUrl: publicImageUrl(settings.heroImagePath),
    seasonalTheme: settings.seasonalTheme,
    winterSnowEnabled: settings.winterSnowEnabled,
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
  let heroImagePath: string | null;
  try {
    heroImagePath = safeImagePath(parsed.data.heroImageUrl);
  } catch {
    throw new ShopError(400, "اختر صورة واجهة مرفوعة إلى مساحة تخزين المتجر.");
  }
  const { heroImageUrl: _heroImageUrl, ...settingsInput } = parsed.data;
  const [settings] = await db.insert(suknaSettings).values({
    id: "shop",
    ...settingsInput,
    whatsappPhone,
    heroImagePath,
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: suknaSettings.id,
    set: { ...settingsInput, whatsappPhone, heroImagePath, updatedAt: new Date() },
  }).returning();
  res.json(UpdateAdminSettingsResponse.parse({
    whatsappPhone: settings.whatsappPhone,
    cliqAlias: settings.cliqAlias,
    cliqInstructionsAr: settings.cliqInstructionsAr,
    deliveryLeadTimeAr: settings.deliveryLeadTimeAr,
    heroImageUrl: publicImageUrl(settings.heroImagePath),
    seasonalTheme: settings.seasonalTheme,
    winterSnowEnabled: settings.winterSnowEnabled,
  }));
});

export default router;
