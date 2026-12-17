import assert from "node:assert/strict";
import { test } from "node:test";
import { mapOrderConfirmation } from "./order-confirmation.ts";

test("confirmation preserves legacy room data and snapshots handle color", () => {
  const photoPath = "/objects/uploads/123e4567-e89b-42d3-a456-426614174000";
  const roomDimensions = { lengthCm: 420, widthCm: 360, heightCm: 270 };
  const order = {
    id: "SK-1234567890ABCDEF1234",
    stage: "received",
    fullName: "محمد أحمد خالد",
    phone: "+962790000000",
    paymentMethod: "cash",
    cliqReference: null,
    roomDimensions,
    roomPhotoPath: photoPath,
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
    dimensions: { lengthCm: 200, widthCm: 160, heightCm: 110 },
    roomDimensions,
    roomPhotoPath: photoPath,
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
    (path) => path ? "https://storage.googleapis.com/bucket/room.jpg?signature=short-lived" : null,
  );

  assert.equal(confirmation.roomPhotoUrl, "https://storage.googleapis.com/bucket/room.jpg?signature=short-lived");
  assert.deepEqual(confirmation.items[0].roomDimensions, roomDimensions);
  assert.equal(confirmation.items[0].roomPhotoUrl, confirmation.roomPhotoUrl);
  assert.equal(confirmation.items[0].handleColorNameAr, "ذهبي");
  assert.equal(confirmation.items[0].handleColorHex, "#C9A54A");
});
