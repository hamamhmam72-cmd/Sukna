import assert from "node:assert/strict";
import test from "node:test";
import {
  approvedCatalogProducts,
  approvedDimensionRepairs,
  mergeApprovedVariantImages,
  missingApprovedImagePaths,
  partitionApprovedCatalog,
} from "./approved-catalog-transfer.ts";

test("approved product transfer contains only the three requested products", () => {
  assert.deepEqual(approvedCatalogProducts[0].thicknessOptionsMm, [18, 25]);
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
    ],
  );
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
  assert.deepEqual(pending.map((product) => product.id), ["shoe-cabinet", "display-shelves"]);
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
