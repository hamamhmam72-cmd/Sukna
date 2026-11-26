import { Router, type IRouter, type RequestHandler } from "express";
import {
  GetPublicConfigResponse, ListProductsQueryParams, ListProductsResponse,
  GetProductParams, GetProductResponse, GetShowroomSummaryResponse,
  CreateOrderBody, CreateOrderResponse, GetOrderTrackingBody, GetOrderTrackingResponse,
  CreateUploadUrlBody, CreateUploadUrlResponse,
} from "@workspace/api-zod";
import { randomUUID } from "node:crypto";
import { categories, defaultSettings, initialProducts, priceAfterDiscount } from "../lib/sukna-catalog";
import { databaseError, normalizePhone, previewUploadCleanup, requireAdmin, requireService, service, ShopError, uploadPath, validSupabaseUrl, verifyUpload } from "../lib/sukna-service";
import { createOrRecoverOrder } from "../lib/order-idempotency";
import { rateLimit } from "../middlewares/shop-security";
const router: IRouter = Router();
const adminOnly: RequestHandler = (req, res, next) => {
  void requireAdmin(req, res, next).catch(next);
};

async function storedOrderConfirmation(client: ReturnType<typeof requireService>, key: string) {
  const { data, error } = await client.from("sukna_orders").select("id,payload")
    .eq("checkout_attempt_key", key).maybeSingle();
  databaseError(error);
  if (!data) return null;
  const payload = data.payload as {
    createdAt?: string;
    grandTotalJod?: number;
    items?: Array<{ productNameAr: string; priceJod: number; quantity: number; imageUrl: string | null }>;
  };
  return CreateOrderResponse.parse({
    orderId: data.id,
    status: "received",
    grandTotalJod: payload.grandTotalJod,
    createdAt: payload.createdAt,
    items: payload.items?.map(({ productNameAr, priceJod, quantity, imageUrl }) => ({
      productNameAr, priceJod, quantity, imageUrl,
    })),
  });
}

async function products() {
  if (!service) return ListProductsResponse.parse(initialProducts);
  const { data, error } = await service.from("sukna_products").select("payload,visible").eq("visible", true).limit(200);
  databaseError(error);
  return ListProductsResponse.parse((data ?? []).map((row) => ({
    ...row.payload,
    visible: row.visible,
    discountPercent: row.payload.discountPercent ?? 0,
    stockQuantity: row.payload.stockQuantity ?? null,
    thicknessOptionsMm: row.payload.thicknessOptionsMm ?? (row.payload.thicknessMm ? [row.payload.thicknessMm] : []),
  })));
}
router.get("/public/config", async (_req, res): Promise<void> => {
  let settings = defaultSettings;
  let ready = false;
  if (service) {
    const { data, error } = await service.from("sukna_settings").select("payload").eq("id", "shop").maybeSingle();
    if (!error && data) { settings = { ...defaultSettings, ...data.payload }; ready = true; }
  }
  res.set("Cache-Control", "no-store").json(GetPublicConfigResponse.parse({
    supabaseUrl: validSupabaseUrl ? process.env.SUPABASE_URL : "",
    supabaseAnonKey: validSupabaseUrl ? process.env.SUPABASE_ANON_KEY ?? "" : "",
    whatsappPhone: "962798857367",
    backendReady: ready, catalogPreview: !service,
    setupMessage: ready ? "" : "المتجر قيد الإعداد. الطلب الإلكتروني غير متاح بعد. التصاميم والأسعار المعروضة استرشادية، ويمكن التواصل مع الورشة عبر واتساب.",
    ...settings,
  }));
});
router.get("/products", rateLimit("catalog", 120), async (req, res): Promise<void> => {
  const parsed = ListProductsQueryParams.safeParse(req.query);
  if (!parsed.success) throw new ShopError(400, "خيارات البحث غير صحيحة.");
  let list = await products();
  if (parsed.data.category) list = list.filter((p) => p.category === parsed.data.category);
  if (parsed.data.q) list = list.filter((p) => `${p.nameAr} ${p.descriptionAr}`.includes(parsed.data.q!));
  res.json(ListProductsResponse.parse(list));
});
router.get("/products/:productId", async (req, res): Promise<void> => {
  const parsed = GetProductParams.safeParse(req.params);
  if (!parsed.success) throw new ShopError(400, "مرجع القطعة غير صحيح.");
  const product = (await products()).find((p) => p.id === parsed.data.productId);
  if (!product) throw new ShopError(404, "القطعة غير موجودة.");
  res.json(GetProductResponse.parse(product));
});
router.get("/showroom/summary", async (_req, res): Promise<void> => {
  const list = await products();
  res.json(GetShowroomSummaryResponse.parse({
    productCount: list.length, categoryCounts: categories.map((category) => ({ category, count: list.filter((p) => p.category === category).length })),
    featuredProducts: list.filter((p) => p.featured).slice(0, 6),
  }));
});
router.post("/orders", rateLimit("orders", 5, 3600000), async (req, res): Promise<void> => {
  const parsed = CreateOrderBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "يرجى مراجعة بيانات الطلب والقياسات.");
  const client = requireService();
  const input = parsed.data;
  const findExisting = () => storedOrderConfirmation(client, input.checkoutAttemptKey);
  const existing = await findExisting();
  if (existing) {
    res.status(200).json(existing);
    return;
  }
  if (input.fullName.trim().split(/\s+/).length < 3) throw new ShopError(400, "يرجى إدخال الاسم الثلاثي.");
  if (input.paymentMethod === "cliq" && !input.cliqReference?.trim() && !input.receiptPath) throw new ShopError(400, "أرفق إيصال كليك أو رقم مرجع التحويل.");
  if (input.paymentMethod === "cliq") {
    const { data, error } = await client.from("sukna_settings").select("payload").eq("id", "shop").single();
    databaseError(error);
    if (!data?.payload?.cliqAlias) throw new ShopError(400, "الدفع بكليك غير متاح حتى تضبط الورشة بيانات التحويل.");
  }
  await verifyUpload(input.receiptPath, "receipt");
  await verifyUpload(input.roomPhotoPath, "room-photo");
  const phone = normalizePhone(input.phone);
  const catalog = await products();
  const productQuantities = new Map<string, number>();
  for (const item of input.items) {
    productQuantities.set(item.productId, (productQuantities.get(item.productId) ?? 0) + item.quantity);
  }
  const items = input.items.map((item) => {
    const product = catalog.find((p) => p.id === item.productId && p.available);
    if (!product || (product.stockQuantity !== null && product.stockQuantity < (productQuantities.get(item.productId) ?? item.quantity))) {
      throw new ShopError(409, "إحدى القطع غير متاحة بالكمية المطلوبة. حدّث السلة أو تواصل مع الورشة.");
    }
    const swatch = product.swatches.find((s) => s.hex.toLowerCase() === item.colorHex.toLowerCase() && s.nameAr === item.colorNameAr);
    if (!swatch) throw new ShopError(400, "لون غير متاح للقطعة المختارة.");
    const thicknessOptions = product.thicknessOptionsMm.length
      ? product.thicknessOptionsMm
      : product.thicknessMm ? [product.thicknessMm] : [];
    const thicknessMm = item.thicknessMm ?? product.thicknessMm;
    if (thicknessMm !== null && !thicknessOptions.includes(thicknessMm)) {
      throw new ShopError(400, "سماكة الخشب المختارة غير متاحة لهذه القطعة.");
    }
    return {
      productId: product.id, productNameAr: product.nameAr, colorNameAr: swatch.nameAr, colorHex: swatch.hex,
      dimensionsText: `${item.dimensions.lengthCm} × ${item.dimensions.widthCm} × ${item.dimensions.heightCm} سم`,
      dimensions: item.dimensions, notes: item.notes ?? "", quantity: item.quantity,
      priceJod: priceAfterDiscount(product.basePriceJod, product.discountPercent), imageUrl: product.imageUrl,
      woodTypeAr: product.woodTypeAr, thicknessMm,
    };
  });
  const orderId = `SK-${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`;
  const now = new Date().toISOString();
  const grandTotalJod = Math.round(items.reduce((total, item) => total + item.priceJod * item.quantity, 0) * 100) / 100;
  const payload = {
    orderId, fullName: input.fullName.trim(), phone, paymentMethod: input.paymentMethod, cliqReference: input.cliqReference ?? null,
    receiptPath: input.receiptPath ?? null, roomPhotoPath: input.roomPhotoPath ?? null, roomDimensions: input.roomDimensions ?? null,
    notes: input.notes ?? "", items, grandTotalJod, stage: "received", createdAt: now,
  };
  const confirmation = CreateOrderResponse.parse({ orderId, status: "received", grandTotalJod, createdAt: now, items });
  const outcome = await createOrRecoverOrder(findExisting, async () => {
    const { error } = await client.from("sukna_orders").insert({
      id: orderId, checkout_attempt_key: input.checkoutAttemptKey, phone, stage: "received", payload, updated_at: now,
    });
    return { value: confirmation, error };
  });
  if ("error" in outcome) {
    if (outcome.error.code === "P0001" && outcome.error.message === "SUKNA_UPLOAD_UNAVAILABLE") {
      throw new ShopError(400, "انتهت صلاحية أحد المرفقات أو يجري تنظيفه. يرجى رفعه مجدداً.");
    }
    if (outcome.error.code === "P0001" && outcome.error.message === "SUKNA_STOCK_UNAVAILABLE") {
      throw new ShopError(409, "نفدت كمية إحدى القطع أثناء إتمام الطلب. حدّث السلة وحاول مجدداً.");
    }
    databaseError(outcome.error);
    return;
  }
  if (!outcome.replayed) {
    // Keep pre-migration installs functional. Once schema.sql is applied, the
    // database trigger has already made this claim atomically with the order.
    const uploadPaths = [input.receiptPath, input.roomPhotoPath].filter((path): path is string => Boolean(path));
    if (uploadPaths.length) {
      const { error: claimError } = await client.from("sukna_uploads").update({ claimed_order_id: orderId })
        .in("object_path", uploadPaths).is("claimed_order_id", null);
      if (claimError) req.log.warn({ orderId }, "Order was saved but upload claim marker needs review");
    }
  }
  req.log.info({ orderId, replayed: outcome.replayed }, "Furniture order persisted");
  res.status(outcome.replayed ? 200 : 201).json(outcome.value);
});
router.post("/orders/tracking", rateLimit("tracking", 30, 600000), async (req, res): Promise<void> => {
  const parsed = GetOrderTrackingBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "أدخل رقم الطلب ورقم الهاتف الصحيحين.");
  const { data, error } = await requireService().from("sukna_orders").select("id,stage,updated_at")
    .eq("id", parsed.data.orderId.toUpperCase()).eq("phone", normalizePhone(parsed.data.phone)).maybeSingle();
  databaseError(error);
  if (!data) throw new ShopError(404, "لم نعثر على طلب مطابق.");
  res.set("Cache-Control", "no-store").json(GetOrderTrackingResponse.parse({ orderId: data.id, currentStage: data.stage, updatedAt: data.updated_at }));
});
router.post("/uploads/presign", rateLimit("uploads", 10, 3600000), async (req, res, next): Promise<void> => {
  const parsed = CreateUploadUrlBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "نوع الملف أو حجمه غير صالح. الحد الأقصى 10 ميغابايت.");
  if (parsed.data.purpose === "product-image") {
    await new Promise<void>((resolve, reject) => {
      void requireAdmin(req, res, (error) => { if (error) reject(error); else resolve(); }).catch(reject);
    });
  }
  const client = requireService();
  const { purpose, contentType, sizeBytes } = parsed.data;
  const path = uploadPath(purpose, contentType);
  const bucket = purpose === "product-image" ? "sukna-products" : "sukna-private";
  const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(path, { upsert: false });
  if (error || !data) { next(new ShopError(503, "تعذر تجهيز رفع الملف. يرجى المحاولة لاحقاً.")); return; }
  const { error: recordError } = await client.from("sukna_uploads").insert({
    object_path: path, bucket, content_type: contentType, size_bytes: sizeBytes,
    expires_at: new Date(Date.now() + 2 * 3600000).toISOString(),
  });
  databaseError(recordError);
  res.status(201).json(CreateUploadUrlResponse.parse({ signedUrl: data.signedUrl, bucket, objectPath: path, token: data.token }));
});

router.post("/admin/uploads/cleanup-preview", rateLimit("upload-cleanup-preview", 5, 3600000), adminOnly, async (req, res): Promise<void> => {
  const body = req.body as { graceDays?: unknown; limit?: unknown } | null;
  const graceDays = body?.graceDays ?? 30;
  const limit = body?.limit ?? 25;
  if (!Number.isInteger(graceDays) || (graceDays as number) < 1 || (graceDays as number) > 365
      || !Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > 100) {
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
});

export default router;
