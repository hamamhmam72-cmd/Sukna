import assert from "node:assert/strict";
import test from "node:test";
import {
  applyApprovedCatalogDefaults,
  approvedAccessoryRepairs,
  approvedCatalogDefaults,
  approvedCatalogProducts,
  approvedDescriptionRepairs,
  approvedDimensionRepairs,
  mergeApprovedVariantImages,
  missingApprovedImagePaths,
  normalizeApprovedDescription,
  partitionApprovedCatalog,
} from "./approved-catalog-transfer.ts";

test("approved product transfer contains the requested catalog products", () => {
  assert.deepEqual(approvedCatalogProducts[0].thicknessOptionsMm, [18]);
  assert.ok(approvedCatalogProducts.every((product) => product.accessoryColors.length >= 1));
  assert.ok(approvedCatalogProducts.every((product) =>
    product.swatches.some((swatch) => swatch.id === "latte" && swatch.nameAr === "لاتيه")));
  assert.equal(approvedCatalogProducts.find((product) => product.id === "display-shelves").standardDimensions, "30 × 30 × 180");
  assert.deepEqual(
    approvedCatalogProducts.map(({ id, category, basePriceJod, imagePaths, swatches }) => ({
      id,
      category,
      basePriceJod,
      imageCount: imagePaths.length,
      swatchCount: swatches.length,
    })),
    [
      { id: "shelf-bed", category: "beds", basePriceJod: 220, imageCount: 6, swatchCount: 15 },
      { id: "shoe-cabinet", category: "shoe-cabinets", basePriceJod: 130, imageCount: 9, swatchCount: 15 },
      { id: "display-shelves", category: "shelves", basePriceJod: 20, imageCount: 5, swatchCount: 15 },
      { id: "shelf-winter-display", category: "shelves", basePriceJod: 75, imageCount: 1, swatchCount: 1 },
      { id: "three-drawer-shoe-cabinet", category: "shoe-cabinets", basePriceJod: 100, imageCount: 1, swatchCount: 1 },
    ],
  );
  const newShelf = approvedCatalogProducts.find((product) => product.id === "shelf-winter-display");
  assert.equal(newShelf?.standardDimensions, "80 × 25 × 160");
  assert.equal(newShelf?.woodTypeAr, "خشب لاتيه");
  assert.equal(newShelf?.variantImages[0]?.imagePath, "/assets/shelf-winter-display.webp");
  const newShoeCabinet = approvedCatalogProducts.find((product) => product.id === "three-drawer-shoe-cabinet");
  assert.equal(newShoeCabinet?.standardDimensions, "80 × 24 × 160");
  assert.equal(newShoeCabinet?.woodTypeAr, "خشب لاتيه 100%");
  assert.deepEqual(newShoeCabinet?.accessoryColors.map((color) => color.id), ["matte-black"]);
  assert.equal(newShoeCabinet?.variantImages[0]?.accessoryColorId, "matte-black");
  assert.ok(approvedCatalogProducts.every((product) =>
    product.imagePaths.every((path) =>
      /^\/objects\/uploads\/[0-9a-f-]{36}$/i.test(path) || /^\/assets\/[a-z0-9-]+\.webp$/.test(path))));
  const shoeCabinet = approvedCatalogProducts.find((product) => product.id === "shoe-cabinet");
  assert.deepEqual(
    shoeCabinet.variantImages.map((image) => [image.swatchId, image.accessoryColorId]),
    [[null, "gold"], [null, "matte-black"], [null, "silver"], [null, "bronze"]],
  );
});

test("transfer skips existing products when deciding which rows to insert", () => {
  const { pending, skippedProductIds } = partitionApprovedCatalog([
    { id: "existing-bed", slug: "shelf-bed" },
  ]);

  assert.deepEqual(skippedProductIds, ["shelf-bed"]);
  assert.deepEqual(pending.map((product) => product.id), ["shoe-cabinet", "display-shelves", "shelf-winter-display", "three-drawer-shoe-cabinet"]);
});

test("transfer repairs only invalid dimensions on matching approved products", () => {
  assert.deepEqual(
    approvedDimensionRepairs([
      { id: "display-shelves", standardDimensions: "مقاس غير محدد" },
      { id: "shelf-bed", standardDimensions: "200 × 120 × 110" },
      { id: "unrelated-product", standardDimensions: "مقاس غير محدد" },
    ]),
    [{
      id: "display-shelves",
      nameAr: "رفوف عرض متعددة",
      standardDimensions: "30 × 30 × 180",
    }],
  );
});

test("legacy sizing and indicative-price descriptions are replaced with fixed-copy defaults", () => {
  const existing = [
    {
      id: "display-shelves",
      slug: "display-shelves",
      nameAr: "رفوف عرض متعددة",
      descriptionAr: "تتوفر بألوان وتشطيبات متعددة وتنفذ حسب القياس.",
    },
    {
      id: "shoe-cabinet",
      slug: "shoe-cabinet",
      nameAr: "خزانة مدخل وأحذية",
      descriptionAr: "السعر استرشادي.",
    },
    {
      id: "unrelated-product",
      slug: "unrelated-product",
      nameAr: "منتج آخر",
      descriptionAr: "وصف ثابت.",
    },
  ];

  assert.deepEqual(approvedDescriptionRepairs(existing), [
    {
      id: "shoe-cabinet",
      slug: "shoe-cabinet",
      nameAr: "خزانة مدخل وأحذية",
      descriptionAr: "خزانة مدخل وأحذية بواجهة هادئة ومقاس ثابت يناسب الاستخدام اليومي.",
    },
    {
      id: "display-shelves",
      slug: "display-shelves",
      nameAr: "رفوف عرض متعددة",
      descriptionAr: "وحدة رفوف عرض عمودية متعددة الطبقات بمقاس ثابت.",
    },
  ]);
  assert.equal(normalizeApprovedDescription("shoe-cabinet", "shoe-cabinet", "وصف ثابت"), "وصف ثابت");
});

test("legacy accessory choices are corrected to match real mapped product images", () => {
  const existing = [{
    id: "three-drawer-shoe-cabinet",
    slug: "three-drawer-shoe-cabinet",
    nameAr: "خزانة أحذية ثلاثية",
    accessoryColors: [{ id: "gold", nameAr: "ذهبي", hex: "#C9A54A" }],
    variantImages: [{
      swatchId: "latte",
      accessoryColorId: "matte-black",
      imagePath: "/assets/three-drawer-shoe-cabinet.webp",
    }],
  }];

  assert.deepEqual(approvedAccessoryRepairs(existing).map((product) => ({
    id: product.id,
    accessoryColorIds: product.accessoryColors.map((color) => color.id),
  })), [{ id: "three-drawer-shoe-cabinet", accessoryColorIds: ["matte-black"] }]);
});

test("catalog media transfer adds missing images and preserves existing custom mappings", () => {
  assert.deepEqual(
    missingApprovedImagePaths(["/assets/old.webp", "/assets/shared.webp"], ["/assets/shared.webp", "/assets/new.webp"]),
    ["/assets/new.webp"],
  );
  const current = [{ swatchId: null, accessoryColorId: "gold", imagePath: "/assets/custom-gold.webp" }];
  const approved = [
    { swatchId: null, accessoryColorId: "gold", imagePath: "/assets/preset-gold.webp" },
    { swatchId: null, accessoryColorId: "silver", imagePath: "/assets/silver.webp" },
  ];
  assert.deepEqual(mergeApprovedVariantImages(current, approved), [
    current[0],
    approved[1],
  ]);
});

test("public catalog defaults expose only bundled product media and Latte", () => {
  const defaults = approvedCatalogDefaults("shoe-cabinet", "shoe-cabinet");
  assert.ok(defaults);
  assert.deepEqual(defaults.imagePaths, [
    "/assets/preset-entry-cabinet.webp",
    "/assets/preset-shoe-cabinet.webp",
    "/assets/shoe-cabinet-handles-black.webp",
    "/assets/shoe-cabinet-handles-silver.webp",
    "/assets/shoe-cabinet-handles-bronze.webp",
  ]);
  assert.deepEqual(defaults.variantImages.map((image) => image.accessoryColorId), [
    "gold", "matte-black", "silver", "bronze",
  ]);
  assert.equal(defaults.latteSwatch.id, "latte");
  assert.equal(approvedCatalogDefaults("unknown", "unknown"), null);
});

test("public product mapping backfills approved media for legacy database rows", () => {
  const legacyProduct = {
    id: "shoe-cabinet",
    slug: "shoe-cabinet",
    imagePaths: ["/objects/uploads/old-shoe-photo"],
    swatches: [{ id: "smoked", nameAr: "بني", hex: "#443022", finish: "مطفي" }],
    accessoryColors: [{ id: "gold", nameAr: "ذهبي", hex: "#C9A54A" }],
    variantImages: [],
  };
  const mapped = applyApprovedCatalogDefaults(legacyProduct);
  assert.deepEqual(mapped.imagePaths.slice(0, 1), legacyProduct.imagePaths);
  assert.ok(mapped.imagePaths.includes("/assets/shoe-cabinet-handles-black.webp"));
  assert.ok(mapped.swatches.some((swatch) => swatch.id === "latte"));
  assert.deepEqual(mapped.accessoryColors, legacyProduct.accessoryColors);
  assert.deepEqual(mapped.variantImages.map((image) => image.accessoryColorId), [
    "gold", "matte-black", "silver", "bronze",
  ]);
});

test("an explicitly empty accessory list stays disabled for approved products", () => {
  const productWithoutAccessories = {
    id: "shoe-cabinet",
    slug: "shoe-cabinet",
    imagePaths: [],
    swatches: [],
    accessoryColors: [],
    variantImages: [],
  };
  const mapped = applyApprovedCatalogDefaults(productWithoutAccessories);
  assert.deepEqual(mapped.accessoryColors, []);
});
