import assert from "node:assert/strict";
import { test } from "node:test";
import { mapOrderConfirmation } from "./order-confirmation.ts";

test("confirmation omits legacy room data and snapshots handle color", () => {
  const order = {
    id: "SK-1234567890ABCDEF1234",
    stage: "received",
    fullName: "محمد أحمد خالد",
    phone: "+962790000000",
    paymentMethod: "cash",
    cliqReference: null,
    notes: null,
    grandTotalJod: "220.00",
    createdAt: new Date("2026-11-27T10:00:00.000Z"),
  };
  const item = {
    productNameAr: "سرير",
    colorNameAr: "أبيض",
    colorHex: "#FFFFFF",
    handleColorNameAr: "ذهبي",
    handleColorHex: "#C9A54A",
    suggestedFinishId: "walnut-honey",
    suggestedFinishNameAr: "العسلي الجوزي",
    suggestedFinishHex: "#8B3A14",
    dimensions: { lengthCm: 200, widthCm: 160, heightCm: 110 },
    notes: "",
    woodTypeAr: "خشب",
    thicknessMm: 18,
    priceJod: "220.00",
    quantity: 1,
    imageUrl: "/api/storage/products/example",
  };
  const confirmation = mapOrderConfirmation(
    order,
    [item],
    (path) => path ?? null,
  );

  assert.equal("roomDimensions" in confirmation, false);
  assert.equal("roomPhotoUrl" in confirmation, false);
  assert.equal("roomDimensions" in confirmation.items[0], false);
  assert.equal("roomPhotoUrl" in confirmation.items[0], false);
  assert.equal(confirmation.items[0].handleColorNameAr, "ذهبي");
  assert.equal(confirmation.items[0].handleColorHex, "#C9A54A");
  assert.equal(confirmation.items[0].suggestedFinishNameAr, "العسلي الجوزي");
  assert.equal(confirmation.items[0].suggestedFinishHex, "#8B3A14");
  assert.equal(confirmation.items[0].thicknessMm, 18);
});
