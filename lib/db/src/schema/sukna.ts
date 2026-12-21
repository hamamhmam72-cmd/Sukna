import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const productCategoryEnum = pgEnum("sukna_product_category", [
  "beds",
  "desks",
  "bedroom-sets",
  "wardrobes",
  "shoe-cabinets",
  "shelves",
]);

export const orderStageEnum = pgEnum("sukna_order_stage", [
  "received",
  "design",
  "carpentry",
  "finishing",
  "ready",
  "delivered",
]);

export const paymentMethodEnum = pgEnum("sukna_payment_method", ["cash", "cliq"]);

export const uploadPurposeEnum = pgEnum("sukna_upload_purpose", [
  "receipt",
  "room-photo",
  "product-image",
]);

export type RoomDimensions = {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
};

export type AccessoryColor = {
  id: string;
  nameAr: string;
  hex: string;
};
export type ProductVariantImage = {
  swatchId: string | null;
  accessoryColorId: string | null;
  imagePath: string;
};

export const suknaProducts = pgTable(
  "sukna_products",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    nameAr: text("name_ar").notNull(),
    category: productCategoryEnum("category").notNull(),
    descriptionAr: text("description_ar").notNull().default(""),
    imageUrl: text("image_url"),
    basePriceJod: numeric("base_price_jod", { precision: 10, scale: 2 }).notNull().default("0"),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2 }).notNull().default("0"),
    standardDimensions: text("standard_dimensions").notNull(),
    woodTypeAr: text("wood_type_ar").notNull(),
    accessoryColors: jsonb("accessory_colors").$type<AccessoryColor[]>().notNull().default(sql`'[{"id":"gold","nameAr":"ذهبي","hex":"#C9A54A"},{"id":"matte-black","nameAr":"أسود مطفي","hex":"#292929"},{"id":"silver","nameAr":"فضي","hex":"#B9BEC4"},{"id":"bronze","nameAr":"برونزي","hex":"#9B6A43"}]'::jsonb`),
    suggestedFinishes: jsonb("suggested_finishes").$type<string[] | null>(),
    variantImages: jsonb("variant_images").$type<ProductVariantImage[]>().notNull().default(sql`'[]'::jsonb`),
    thicknessMm: integer("thickness_mm"),
    thicknessOptionsMm: integer("thickness_options_mm").array().notNull().default(sql`ARRAY[]::integer[]`),
    available: boolean("available").notNull().default(true),
    visible: boolean("visible").notNull().default(true),
    stockQuantity: integer("stock_quantity"),
    featured: boolean("featured").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("sukna_products_slug_unique").on(table.slug),
    index("sukna_products_catalog_idx").on(table.visible, table.category, table.createdAt),
    check("sukna_products_price_nonnegative", sql`${table.basePriceJod} >= 0`),
    check(
      "sukna_products_discount_range",
      sql`${table.discountPercent} >= 0 AND ${table.discountPercent} <= 100`,
    ),
    check("sukna_products_stock_nonnegative", sql`${table.stockQuantity} IS NULL OR ${table.stockQuantity} >= 0`),
  ],
);

export const suknaProductSwatches = pgTable(
  "sukna_product_swatches",
  {
    productId: text("product_id")
      .notNull()
      .references(() => suknaProducts.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    nameAr: text("name_ar").notNull(),
    hex: text("hex").notNull(),
    finish: text("finish").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.id] }),
    index("sukna_product_swatches_product_idx").on(table.productId),
    check("sukna_product_swatches_hex_valid", sql`${table.hex} ~ '^#[0-9A-Fa-f]{6}$'`),
  ],
);

export const suknaProductImages = pgTable(
  "sukna_product_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: text("product_id")
      .notNull()
      .references(() => suknaProducts.id, { onDelete: "cascade" }),
    objectPath: text("object_path").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sukna_product_images_product_path_unique").on(table.productId, table.objectPath),
    index("sukna_product_images_path_idx").on(table.objectPath),
  ],
);

export const suknaOrderCycles = pgTable(
  "sukna_order_cycles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    active: boolean("active").notNull().default(true),
    nextOrderNumber: integer("next_order_number").notNull().default(1),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("sukna_order_cycles_one_active_unique").on(table.active).where(sql`${table.active}`),
    index("sukna_order_cycles_started_idx").on(table.startedAt),
    check("sukna_order_cycles_next_number_positive", sql`${table.nextOrderNumber} >= 1`),
    check(
      "sukna_order_cycles_archive_state_consistent",
      sql`(${table.active} AND ${table.archivedAt} IS NULL) OR (NOT ${table.active} AND ${table.archivedAt} IS NOT NULL)`,
    ),
  ],
);

export const suknaOrderArchives = pgTable(
  "sukna_order_archives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id").notNull().unique().references(() => suknaOrderCycles.id, { onDelete: "restrict" }),
    objectPath: text("object_path").notNull().unique(),
    orderCount: integer("order_count").notNull(),
    deliveredCount: integer("delivered_count").notNull(),
    pendingCount: integer("pending_count").notNull(),
    grossTotalJod: numeric("gross_total_jod", { precision: 12, scale: 2 }).notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sukna_order_archives_created_idx").on(table.createdAt),
    check("sukna_order_archives_count_nonnegative", sql`${table.orderCount} >= 0 AND ${table.deliveredCount} >= 0 AND ${table.pendingCount} >= 0`),
    check("sukna_order_archives_total_nonnegative", sql`${table.grossTotalJod} >= 0`),
  ],
);

export const suknaOrders = pgTable(
  "sukna_orders",
  {
    id: text("id").primaryKey(),
    cycleId: uuid("cycle_id").references(() => suknaOrderCycles.id, { onDelete: "restrict" }),
    displayNumber: integer("display_number"),
    checkoutAttemptKey: uuid("checkout_attempt_key").notNull(),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(),
    paymentMethod: paymentMethodEnum("payment_method").notNull(),
    cliqReference: text("cliq_reference"),
    receiptPath: text("receipt_path"),
    roomPhotoPath: text("room_photo_path"),
    roomDimensions: jsonb("room_dimensions").$type<RoomDimensions | null>(),
    notes: text("notes"),
    grandTotalJod: numeric("grand_total_jod", { precision: 10, scale: 2 }).notNull(),
    stage: orderStageEnum("stage").notNull().default("received"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sukna_orders_checkout_attempt_unique").on(table.checkoutAttemptKey),
    uniqueIndex("sukna_orders_cycle_display_unique").on(table.cycleId, table.displayNumber),
    index("sukna_orders_cycle_created_idx").on(table.cycleId, table.createdAt),
    index("sukna_orders_phone_id_idx").on(table.phone, table.id),
    index("sukna_orders_stage_created_idx").on(table.stage, table.createdAt),
  ],
);

export const suknaOrderItems = pgTable(
  "sukna_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: text("order_id")
      .notNull()
      .references(() => suknaOrders.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull(),
    productNameAr: text("product_name_ar").notNull(),
    colorNameAr: text("color_name_ar").notNull(),
    colorHex: text("color_hex").notNull(),
    handleColorNameAr: text("handle_color_name_ar"),
    handleColorHex: text("handle_color_hex"),
    suggestedFinishId: text("suggested_finish_id"),
    suggestedFinishNameAr: text("suggested_finish_name_ar"),
    suggestedFinishHex: text("suggested_finish_hex"),
    dimensionsText: text("dimensions_text").notNull(),
    dimensions: jsonb("dimensions").$type<RoomDimensions>().notNull(),
    roomDimensions: jsonb("room_dimensions").$type<RoomDimensions | null>(),
    roomPhotoPath: text("room_photo_path"),
    notes: text("notes").notNull().default(""),
    quantity: integer("quantity").notNull(),
    priceJod: numeric("price_jod", { precision: 10, scale: 2 }).notNull(),
    imageUrl: text("image_url"),
    woodTypeAr: text("wood_type_ar").notNull(),
    thicknessMm: integer("thickness_mm"),
  },
  (table) => [
    index("sukna_order_items_order_idx").on(table.orderId),
    check("sukna_order_items_quantity_positive", sql`${table.quantity} > 0`),
  ],
);

export const suknaOrderStages = pgTable("sukna_order_stages", {
  id: orderStageEnum("id").primaryKey(),
  labelAr: text("label_ar").notNull(),
  sortOrder: integer("sort_order").notNull().unique(),
});

export const suknaOrderStageHistory = pgTable(
  "sukna_order_stage_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: text("order_id")
      .notNull()
      .references(() => suknaOrders.id, { onDelete: "cascade" }),
    stage: orderStageEnum("stage").notNull(),
    changedBy: text("changed_by").notNull().default("admin"),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("sukna_order_stage_history_order_idx").on(table.orderId, table.changedAt)],
);

export const suknaSettings = pgTable("sukna_settings", {
  id: text("id").primaryKey(),
  whatsappPhone: text("whatsapp_phone").notNull().default("962798857367"),
  cliqAlias: text("cliq_alias").notNull().default(""),
  cliqInstructionsAr: text("cliq_instructions_ar").notNull(),
  deliveryLeadTimeAr: text("delivery_lead_time_ar").notNull(),
  heroImagePath: text("hero_image_path"),
    seasonalTheme: text("seasonal_theme").notNull().default("default"),
    winterSnowEnabled: boolean("winter_snow_enabled").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const suknaUploadCleanupRuns = pgTable(
  "sukna_upload_cleanup_runs",
  {
    id: uuid("id").primaryKey(),
    dryRun: boolean("dry_run").notNull(),
    state: text("state").notNull(),
    graceDays: integer("grace_days").notNull(),
    limit: integer("limit").notNull(),
    cutoffAt: timestamp("cutoff_at", { withTimezone: true }).notNull(),
    eligibleCount: integer("eligible_count").notNull(),
    candidateCount: integer("candidate_count").notNull(),
    truncated: boolean("truncated").notNull(),
    claimedSkippedCount: integer("claimed_skipped_count").notNull().default(0),
    orderReferenceSkippedCount: integer("order_reference_skipped_count").notNull().default(0),
    activeReservationSkippedCount: integer("active_reservation_skipped_count").notNull().default(0),
    deletedCount: integer("deleted_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    deletedPaths: text("deleted_paths").array().notNull().default(sql`ARRAY[]::text[]`),
    failedPaths: text("failed_paths").array().notNull().default(sql`ARRAY[]::text[]`),
    candidates: jsonb("candidates").$type<Array<{ objectPath: string; purpose: string; expiresAt: string; sizeBytes: number }>>().notNull().default(sql`'[]'::jsonb`),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("sukna_upload_cleanup_runs_started_idx").on(table.startedAt),
    check("sukna_upload_cleanup_runs_state_valid", sql`${table.state} IN ('preview', 'running', 'complete', 'partial')`),
    check("sukna_upload_cleanup_runs_grace_positive", sql`${table.graceDays} BETWEEN 1 AND 365`),
    check("sukna_upload_cleanup_runs_limit_positive", sql`${table.limit} BETWEEN 1 AND 100`),
  ],
);

export const suknaUploads = pgTable(
  "sukna_uploads",
  {
    objectPath: text("object_path").primaryKey(),
    purpose: uploadPurposeEnum("purpose").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }),
    claimedOrderId: text("claimed_order_id"),
    cleanupRunId: uuid("cleanup_run_id").references(() => suknaUploadCleanupRuns.id, { onDelete: "set null" }),
    cleanupReservedAt: timestamp("cleanup_reserved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sukna_uploads_expiry_idx").on(table.purpose, table.expiresAt),
    index("sukna_uploads_claimed_order_idx").on(table.claimedOrderId),
    index("sukna_uploads_cleanup_run_idx").on(table.cleanupRunId),
  ],
);

export const suknaAdminSessions = pgTable(
  "sukna_admin_sessions",
  {
    id: uuid("id").primaryKey(),
    email: text("email").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("sukna_admin_sessions_expiry_idx").on(table.expiresAt)],
);
