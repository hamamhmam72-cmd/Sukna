import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProductionSheetHtml } from "./order-pdf.ts";

const order = {
  orderId: "SK-1234567890",
  fullName: "محمد أحمد خالد",
  phone: "+962790000000",
  paymentMethod: "cliq",
  cliqReference: "CLIQ-123",
  receiptPath: "/api/storage/private/uploads/receipt-123",
  roomPhotoPath: "/api/storage/private/uploads/room-123",
  roomDimensions: { lengthCm: 400, widthCm: 350, heightCm: 280 },
  notes: "يرجى الاتصال قبل التوصيل",
  items: [{
    productId: "bed-001",
    productNameAr: "سرير خشبي",
    colorNameAr: "جوزي",
    colorHex: "#72543A",
    dimensionsText: "200 × 160 × 45 سم",
    dimensions: { lengthCm: 200, widthCm: 160, heightCm: 45 },
    notes: "درجان جانبيان",
    priceJod: 245.5,
    quantity: 1,
    imageUrl: "/api/storage/products/uploads/bed-123",
    woodTypeAr: "خشب زان",
    thicknessMm: 18,
  }],
  grandTotalJod: 245.5,
  stage: "carpentry",
  createdAt: "2026-11-27T10:00:00.000Z",
};

test("production sheet includes saved specifications, images, stage, and payment references", () => {
  const html = buildProductionSheetHtml(order, "https://sukna.example");

  for (const value of [
    order.orderId,
    order.fullName,
    order.phone,
    "مرحلة القص والنجارة",
    "كليك",
    order.cliqReference,
    "فتح إيصال الدفع",
    "قياسات الغرفة",
    "400 × 350 × 280 سم",
    "الطول 200 × العرض 160 × الارتفاع 45 سم",
    order.items[0].colorNameAr,
    order.items[0].colorHex,
    order.items[0].woodTypeAr,
    "18 ملم",
    order.notes,
    order.items[0].notes,
    order.items[0].productId,
    "245.50 د.أ",
  ]) {
    assert.ok(html.includes(value), `production sheet should include: ${value}`);
  }
  assert.match(html, /src="https:\/\/sukna\.example\/api\/storage\/products\/uploads\/bed-123"/);
  assert.match(html, /href="https:\/\/sukna\.example\/api\/storage\/private\/uploads\/room-123"/);
  assert.match(html, /طباعة الورقة أو حفظها PDF/);
});

test("production sheet escapes order text and excludes external attachments", () => {
  const html = buildProductionSheetHtml({
    ...order,
    fullName: '<img src=x onerror="alert(1)">',
    receiptPath: "https://external.example/receipt.pdf",
    roomPhotoPath: "javascript:alert(1)",
    items: [{ ...order.items[0], imageUrl: "https://external.example/product.jpg" }],
  }, "https://sukna.example");

  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
  assert.ok(!html.includes('src="https://external.example/product.jpg"'));
  assert.ok(!html.includes('href="https://external.example/receipt.pdf"'));
  assert.ok(!html.includes("javascript:alert(1)"));
  assert.match(html, /لا توجد صورة للقطعة/);
  assert.match(html, /الإيصال: غير مرفق/);
});
