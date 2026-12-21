import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultFinishSwatch, defaultSettings, findVariantImage, hasUniqueAccessoryColors, hasValidVariantImages, isCliqConfigured, normalizeWhatsappPhone, parseStandardDimensions, productThicknessOptions } from "./sukna-catalog.ts";

test("the only public finish default is Latte", () => {
  assert.deepEqual(defaultFinishSwatch, { id: "latte", nameAr: "لاتيه", hex: "#C9B59A", finish: "مطفي" });
});

test("store WhatsApp defaults to the Sukna store number", () => {
  assert.equal(defaultSettings.whatsappPhone, "962798857367");
});

test("WhatsApp phone normalization handles international and Jordan local formats", () => {
  assert.equal(normalizeWhatsappPhone("+962 79 885 7367"), "962798857367");
  assert.equal(normalizeWhatsappPhone("079-885-7367"), "962798857367");
  assert.equal(normalizeWhatsappPhone("00962798857367"), "962798857367");
});

test("WhatsApp phone normalization rejects incomplete and invalid destinations", () => {
  assert.throws(() => normalizeWhatsappPhone("12345"), /واتساب/);
  assert.throws(() => normalizeWhatsappPhone("+000 1234567"), /واتساب/);
});

test("all stored product thickness options normalize to the fixed 18mm board", () => {
  assert.deepEqual(productThicknessOptions([18], 18), [18]);
  assert.deepEqual(productThicknessOptions([12, 18, 27], 27), [18]);
  assert.deepEqual(productThicknessOptions([], null), [18]);
});

test("variant images prefer exact matches, then handle-only, then wood-only matches", () => {
  const mappings = [
    { swatchId: "latte", accessoryColorId: null, imagePath: "/assets/latte.webp" },
    { swatchId: null, accessoryColorId: "bronze", imagePath: "/assets/bronze.webp" },
    { swatchId: "latte", accessoryColorId: "silver", imagePath: "/assets/latte-silver.webp" },
  ];
  assert.equal(findVariantImage(mappings, "latte", "silver"), "/assets/latte-silver.webp");
  assert.equal(findVariantImage(mappings, "walnut", "bronze"), "/assets/bronze.webp");
  assert.equal(findVariantImage(mappings, "latte", "gold"), "/assets/latte.webp");
  assert.equal(findVariantImage(mappings, "white", "silver"), null);
});

test("variant image mappings must reference existing options and gallery assets", () => {
  const valid = [{ swatchId: "latte", accessoryColorId: "gold", imagePath: "/assets/latte-gold.webp" }];
  assert.equal(hasValidVariantImages(valid, ["latte"], ["gold"], ["/assets/latte-gold.webp"]), true);
  const handleOnly = [{ swatchId: null, accessoryColorId: "gold", imagePath: "/assets/latte-gold.webp" }];
  assert.equal(hasValidVariantImages(handleOnly, ["latte"], ["gold"], ["/assets/latte-gold.webp"]), true);
  assert.equal(hasValidVariantImages(valid, ["white"], ["gold"], ["/assets/latte-gold.webp"]), false);
  assert.equal(hasValidVariantImages(valid, ["latte"], ["silver"], ["/assets/latte-gold.webp"]), false);
  assert.equal(hasValidVariantImages(valid, ["latte"], ["gold"], []), false);
  assert.equal(hasValidVariantImages([{ swatchId: null, accessoryColorId: null, imagePath: "/assets/latte-gold.webp" }], ["latte"], ["gold"], ["/assets/latte-gold.webp"]), false);
  assert.equal(hasValidVariantImages([...valid, ...valid], ["latte"], ["gold"], ["/assets/latte-gold.webp"]), false);
});

test("fixed product dimensions parse three positive centimeter values and reject custom text", () => {
  assert.deepEqual(parseStandardDimensions("200 × 120 × 110 سم"), { lengthCm: 200, widthCm: 120, heightCm: 110 });
  assert.deepEqual(parseStandardDimensions("140 x 65 x 75"), { lengthCm: 140, widthCm: 65, heightCm: 75 });
  assert.equal(parseStandardDimensions("مقاس غير محدد"), null);
  assert.equal(parseStandardDimensions("0 × 65 × 75"), null);
  assert.equal(parseStandardDimensions("200 × 120"), null);
});

test("accessory color options allow none and otherwise require unique IDs", () => {
  assert.equal(hasUniqueAccessoryColors([{ id: "gold" }, { id: "black" }]), true);
  assert.equal(hasUniqueAccessoryColors([{ id: "gold" }, { id: "gold" }]), false);
  assert.equal(hasUniqueAccessoryColors([]), true);
  assert.equal(hasUniqueAccessoryColors(Array.from({ length: 9 }, (_, index) => ({ id: `color-${index}` }))), false);
});

test("CliQ becomes available only when both alias and instructions are present", () => {
  assert.equal(isCliqConfigured("SUKNA", "حوّل إلى الاسم المسجل"), true);
  assert.equal(isCliqConfigured(" SUKNA ", " تعليمات "), true);
  assert.equal(isCliqConfigured("", "تعليمات"), false);
  assert.equal(isCliqConfigured("SUKNA", "  "), false);
  assert.equal(isCliqConfigured(undefined, undefined), false);
});
