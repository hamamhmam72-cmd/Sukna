import assert from "node:assert/strict";
import test from "node:test";
import {
  approvedCatalogProducts,
  partitionApprovedCatalog,
} from "./approved-catalog-transfer.ts";

test("approved product transfer contains only the three requested products", () => {
  assert.deepEqual(approvedCatalogProducts[0].thicknessOptionsMm, [18, 25]);
  assert.ok(approvedCatalogProducts.every((product) => product.accessoryColors.length >= 1));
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
      { id: "shelf-bed", category: "beds", basePriceJod: 220, imageCount: 3, swatchCount: 14 },
      { id: "shoe-cabinet", category: "shoe-cabinets", basePriceJod: 130, imageCount: 4, swatchCount: 14 },
      { id: "display-shelves", category: "shelves", basePriceJod: 20, imageCount: 3, swatchCount: 14 },
    ],
  );
  assert.ok(approvedCatalogProducts.every((product) =>
    product.imagePaths.every((path) => /^\/objects\/uploads\/[0-9a-f-]{36}$/i.test(path))));
});

test("transfer skips existing product IDs and slugs without changing them", () => {
  const { pending, skippedProductIds } = partitionApprovedCatalog([
    { id: "existing-bed", slug: "shelf-bed" },
  ]);

  assert.deepEqual(skippedProductIds, ["shelf-bed"]);
  assert.deepEqual(pending.map((product) => product.id), ["shoe-cabinet", "display-shelves"]);
});
