import { Router, type IRouter } from "express";
import {
  GetAdminDashboardResponse, ListAdminOrdersQueryParams, ListAdminOrdersResponse,
  ListAdminProductsResponse, CreateProductBody, CreateProductResponse, UpdateProductBody, UpdateProductParams,
  UpdateProductResponse, DeleteProductParams, UpdateOrderStageParams, UpdateOrderStageBody, UpdateOrderStageResponse,
  GetAdminSettingsResponse, UpdateAdminSettingsBody, UpdateAdminSettingsResponse,
} from "@workspace/api-zod";
import { randomUUID } from "node:crypto";
import { databaseError, requireAdmin, requireService, safeImagePath, ShopError } from "../lib/sukna-service";
import { stages } from "../lib/sukna-catalog";
import { rateLimit } from "../middlewares/shop-security";
const router: IRouter = Router();
router.use("/admin", rateLimit("admin", 180), requireAdmin);

async function adminOrders(stage?: string, limit = 200) {
  let query = requireService().from("sukna_orders").select("id,stage,payload").order("created_at", { ascending: false }).limit(limit);
  if (stage) query = query.eq("stage", stage);
  const { data, error } = await query;
  databaseError(error);
  const orders = ListAdminOrdersResponse.parse((data ?? []).map((row) => ({ ...row.payload, stage: row.stage })));
  const paths = [...new Set(orders.flatMap((order) => [order.receiptPath,order.roomPhotoPath]).filter((path): path is string => !!path))];
  if (paths.length) {
    const { data: signed, error: signingError } = await requireService().storage.from("sukna-private").createSignedUrls(paths, 600);
    if (signingError) throw new ShopError(503, "تعذر تجهيز روابط المرفقات الآمنة. يرجى المحاولة مجدداً.");
    const urls = new Map((signed ?? []).map((entry) => [entry.path,entry.signedUrl]));
    for (const order of orders) {
      for (const field of ["receiptPath", "roomPhotoPath"] as const) {
        if (order[field]) order[field] = urls.get(order[field]!) ?? null;
      }
    }
  }
  return orders;
}
router.get("/admin/orders", async (req, res): Promise<void> => {
  const parsed = ListAdminOrdersQueryParams.safeParse(req.query);
  if (!parsed.success) throw new ShopError(400, "مرحلة غير صالحة.");
  res.set("Cache-Control", "no-store").json(await adminOrders(parsed.data.stage));
});
router.get("/admin/dashboard", async (_req, res): Promise<void> => {
  const client = requireService();
  const [orders, products, recentOrders] = await Promise.all([
    client.from("sukna_orders").select("stage").limit(10000),
    client.from("sukna_products").select("id", { count: "exact", head: true }),
    adminOrders(undefined, 5),
  ]);
  databaseError(orders.error); databaseError(products.error);
  const list = orders.data ?? [];
  res.set("Cache-Control", "no-store").json(GetAdminDashboardResponse.parse({
    totalOrders: list.length, pendingOrders: list.filter((o) => o.stage !== "delivered").length,
    totalProducts: products.count ?? 0, stages: stages.map((stage) => ({ stage, count: list.filter((o) => o.stage === stage).length })),
    recentOrders: recentOrders.slice(0, 5),
  }));
});
router.patch("/admin/orders/:orderId/stage", async (req, res): Promise<void> => {
  const params = UpdateOrderStageParams.safeParse(req.params);
  const body = UpdateOrderStageBody.safeParse(req.body);
  if (!params.success || !body.success) throw new ShopError(400, "مرحلة أو رقم طلب غير صالح.");
  const client = requireService();
  const { data: existing, error: readError } = await client.from("sukna_orders").select("payload").eq("id", params.data.orderId).maybeSingle();
  databaseError(readError);
  if (!existing) throw new ShopError(404, "الطلب غير موجود.");
  const { error } = await client.from("sukna_orders").update({ stage: body.data.stage, updated_at: new Date().toISOString() }).eq("id", params.data.orderId);
  databaseError(error);
  res.json(UpdateOrderStageResponse.parse({ ...existing.payload, stage: body.data.stage }));
});
router.get("/admin/products", async (_req, res): Promise<void> => {
  const { data, error } = await requireService().from("sukna_products").select("payload,visible").order("created_at", { ascending: false }).limit(200);
  databaseError(error);
  res.json(ListAdminProductsResponse.parse((data ?? []).map((row) => ({
    ...row.payload,
    visible: row.visible,
    discountPercent: row.payload.discountPercent ?? 0,
    stockQuantity: row.payload.stockQuantity ?? null,
    thicknessOptionsMm: row.payload.thicknessOptionsMm ?? (row.payload.thicknessMm ? [row.payload.thicknessMm] : []),
  }))));
});
router.post("/admin/products", async (req, res): Promise<void> => {
  const parsed = CreateProductBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "راجع اسم القطعة وسعرها ومواصفاتها.");
  const product = {
    ...parsed.data, id: randomUUID(), createdAt: new Date().toISOString(), thicknessMm: parsed.data.thicknessMm ?? null,
    discountPercent: parsed.data.discountPercent, stockQuantity: parsed.data.stockQuantity, visible: parsed.data.visible,
    thicknessOptionsMm: parsed.data.thicknessOptionsMm,
    imageUrl: safeImagePath(parsed.data.imageUrl), images: (parsed.data.images ?? []).map((p) => safeImagePath(p)!),
  };
  const { error } = await requireService().from("sukna_products").insert({ id: product.id, slug: product.slug, visible: product.visible, payload: product });
  databaseError(error);
  res.status(201).json(CreateProductResponse.parse(product));
});
router.patch("/admin/products/:productId", async (req, res): Promise<void> => {
  const params = UpdateProductParams.safeParse(req.params);
  const body = UpdateProductBody.safeParse(req.body);
  if (!params.success || !body.success) throw new ShopError(400, "بيانات القطعة غير صالحة.");
  const client = requireService();
  const { data, error: readError } = await client.from("sukna_products").select("payload,visible").eq("id", params.data.productId).maybeSingle();
  databaseError(readError);
  if (!data) throw new ShopError(404, "القطعة غير موجودة.");
  const update = body.data;
  if (update.imageUrl !== undefined) update.imageUrl = safeImagePath(update.imageUrl);
  if (update.images) update.images = update.images.map((p) => safeImagePath(p)!);
  const product = UpdateProductResponse.parse({
    ...data.payload,
    ...update,
    visible: update.visible ?? data.visible,
    discountPercent: update.discountPercent ?? data.payload.discountPercent ?? 0,
    stockQuantity: update.stockQuantity !== undefined ? update.stockQuantity : (data.payload.stockQuantity ?? null),
    thicknessOptionsMm: update.thicknessOptionsMm ?? data.payload.thicknessOptionsMm ?? (data.payload.thicknessMm ? [data.payload.thicknessMm] : []),
  });
  const { error } = await client.from("sukna_products").update({ slug: product.slug, payload: product, visible: product.visible }).eq("id", params.data.productId);
  databaseError(error);
  res.json(product);
});
router.delete("/admin/products/:productId", async (req, res): Promise<void> => {
  const params = DeleteProductParams.safeParse(req.params);
  if (!params.success) throw new ShopError(400, "مرجع قطعة غير صالح.");
  const { data, error } = await requireService().from("sukna_products").delete().eq("id", params.data.productId).select("id");
  databaseError(error);
  if (!data?.length) throw new ShopError(404, "القطعة غير موجودة.");
  res.sendStatus(204);
});
router.get("/admin/settings", async (_req, res): Promise<void> => {
  const { data, error } = await requireService().from("sukna_settings").select("payload").eq("id", "shop").single();
  databaseError(error);
  res.json(GetAdminSettingsResponse.parse(data?.payload));
});
router.put("/admin/settings", async (req, res): Promise<void> => {
  const parsed = UpdateAdminSettingsBody.safeParse(req.body);
  if (!parsed.success) throw new ShopError(400, "بيانات الإعدادات غير صالحة.");
  const { error } = await requireService().from("sukna_settings").upsert({ id: "shop", payload: parsed.data });
  databaseError(error);
  res.json(UpdateAdminSettingsResponse.parse(parsed.data));
});
export default router;
