import assert from "node:assert/strict";
import { test } from "node:test";
import { buildOrderPdfSections, sameOriginImageUrl } from "./order-pdf.ts";
import { formatOrderWhatsAppMessage, normalizedWhatsappPhone, whatsappUrl } from "./order-whatsapp.ts";
import { roomCameraErrorMessage, safeTemporaryRoomPhotoUrl } from "./room-photo.ts";

const confirmation = {
  orderId: "SK-1234567890",
  status: "design",
  fullName: "محمد أحمد خالد",
  phone: "+962790000000",
  paymentMethod: "cliq",
  cliqReference: "CLIQ-123",
  roomDimensions: { lengthCm: 400, widthCm: 350, heightCm: 280 },
  roomPhotoUrl: null,
  notes: "يرجى الاتصال قبل التوصيل",
  grandTotalJod: 245.5,
  createdAt: "2026-11-27T10:00:00.000Z",
  items: [
    {
      productNameAr: "سرير خشبي",
      colorNameAr: "جوزي",
      colorHex: "#72543A",
      dimensions: { lengthCm: 200, widthCm: 160, heightCm: 45 },
      roomDimensions: null,
      roomPhotoUrl: null,
      notes: "درجان جانبيان",
      woodTypeAr: "خشب زان",
      thicknessMm: 18,
      priceJod: 245.5,
      quantity: 1,
      imageUrl: "/objects/product-images/bed.jpg",
    },
    {
      productNameAr: "طاولة جانبية",
      colorNameAr: "عسلي",
      colorHex: "#A87943",
      dimensions: { lengthCm: 50, widthCm: 45, heightCm: 55 },
      roomDimensions: null,
      roomPhotoUrl: null,
      notes: "",
      woodTypeAr: "خشب MDF",
      thicknessMm: null,
      priceJod: 0,
      quantity: 2,
      imageUrl: "https://untrusted.example/table.jpg",
    },
  ],
};

test("PDF content includes customer, payment, stage, measurements, and item pricing", () => {
  const sections = buildOrderPdfSections(confirmation, "https://sukna.example");
  const text = sections.filter((section) => section.type === "text").map((section) => section.text).join("\n");

  for (const field of [
    confirmation.orderId,
    confirmation.fullName,
    confirmation.phone,
    "كليك",
    confirmation.cliqReference,
    "مراجعة القياسات والتصميم",
    "400 × 350 × 280 سم",
    "200 × 160 × 45 سم",
    "اللون: جوزي",
    "18 ملم",
    "245.50 د.أ",
    "درجان جانبيان",
    "245.50 د.أ",
    confirmation.notes,
  ]) {
    assert.ok(text.includes(field), `PDF should include: ${field}`);
  }
  assert.equal(sections.filter((section) => section.type === "image").length, 2);
});

test("PDF and message preserve Cash checkout and all six order stages", () => {
  const labels = {
    received: "تم استلام الطلب",
    design: "مراجعة القياسات والتصميم",
    carpentry: "مرحلة القص والنجارة",
    finishing: "الدهان والتشطيب",
    ready: "جاهز للتوصيل والتركيب",
    delivered: "تم التسليم",
  };
  for (const [status, label] of Object.entries(labels)) {
    const cashOrder = { ...confirmation, status, paymentMethod: "cash", cliqReference: null };
    const text = buildOrderPdfSections(cashOrder, "https://sukna.example")
      .filter((section) => section.type === "text")
      .map((section) => section.text)
      .join("\n");
    assert.match(text, /كاش عند الاستلام/);
    assert.ok(text.includes(label));
    assert.match(formatOrderWhatsAppMessage(cashOrder, false, "https://sukna.example"), /تنزيله من زر الملخص وإرفاقه/);
  }
});

test("PDF and message reject external images and retain same-origin images", () => {
  assert.equal(sameOriginImageUrl("/images/bed.jpg", "https://sukna.example"), "https://sukna.example/images/bed.jpg");
  assert.equal(sameOriginImageUrl("https://untrusted.example/bed.jpg", "https://sukna.example"), null);

  const sections = buildOrderPdfSections(confirmation, "https://sukna.example");
  const images = sections.filter((section) => section.type === "image");
  assert.equal(images[0].url, "https://sukna.example/objects/product-images/bed.jpg");
  assert.equal(images[1].url, null);
  assert.match(formatOrderWhatsAppMessage(confirmation, true, "https://sukna.example"), /الصورة: غير متوفرة في الكتالوج/);
});

test("WhatsApp links use one normalized store destination and prefill manual PDF instructions", () => {
  assert.equal(normalizedWhatsappPhone("+962 79 885 7367"), "962798857367");
  assert.equal(normalizedWhatsappPhone("079-885-7367"), "962798857367");
  const message = formatOrderWhatsAppMessage(confirmation, true, "https://sukna.example");
  const link = whatsappUrl("079 885 7367", message);

  assert.ok(link.startsWith("https://wa.me/962798857367?text="));
  assert.match(decodeURIComponent(link), /يرجى إرفاق الملف يدوياً/);
  assert.match(message, /الاسم الثلاثي: محمد أحمد خالد/);
  assert.match(message, /طريقة الدفع: كليك/);
  assert.match(message, /245\.50 د\.أ/);
});

test("room snapshot is embedded in the PDF and shared through a short-lived storage link", () => {
  const snapshot = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==";
  const roomUrl = "https://storage.googleapis.com/sukna-private/room.jpg?X-Goog-Signature=example";
  const order = {
    ...confirmation,
    roomPhotoUrl: roomUrl,
    roomPhotoThumbnail: snapshot,
    items: [{
      ...confirmation.items[0],
      roomDimensions: { lengthCm: 400, widthCm: 350, heightCm: 280 },
      roomPhotoUrl: roomUrl,
    }],
  };
  const sections = buildOrderPdfSections(order, "https://sukna.example");
  assert.equal(sections.filter((section) => section.type === "image").length, 2);
  assert.ok(sections.some((section) => section.type === "image" && section.url === snapshot));
  assert.match(formatOrderWhatsAppMessage(order, true, "https://sukna.example"), /رابط خاص مؤقت لمدة 24 ساعة/);
  assert.match(formatOrderWhatsAppMessage(order, true, "https://sukna.example"), /storage\.googleapis\.com/);
  const noShareLink = { ...order, roomPhotoUrl: null, items: [{ ...order.items[0], roomPhotoUrl: null }] };
  assert.match(formatOrderWhatsAppMessage(noShareLink, true, "https://sukna.example"), /لقطة مساحة الغرفة مرفقة داخل PDF/);
  assert.equal(safeTemporaryRoomPhotoUrl(roomUrl), roomUrl);
  assert.equal(safeTemporaryRoomPhotoUrl("https://attacker.example/room.jpg"), null);
});

test("camera errors explain gallery and manual alternatives in Arabic", () => {
  const error = roomCameraErrorMessage(new DOMException("blocked", "NotAllowedError"));
  assert.match(error, /HTTPS|نافذة كاملة/);
  assert.match(error, /المعرض/);
  assert.match(error, /القياسات يدوياً/);
});
