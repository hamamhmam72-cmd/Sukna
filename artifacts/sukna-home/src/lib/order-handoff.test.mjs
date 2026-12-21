import assert from "node:assert/strict";
import { test } from "node:test";
import { buildOrderPdfSections, sameOriginImageUrl } from "./order-pdf.ts";
import { formatOrderWhatsAppMessage, normalizedWhatsappPhone, whatsappUrl } from "./order-whatsapp.ts";

const confirmation = {
  orderId: "SK-1234567890",
  status: "design",
  fullName: "محمد أحمد خالد",
  phone: "+962790000000",
  paymentMethod: "cliq",
  cliqReference: "CLIQ-123",
  notes: "يرجى الاتصال قبل التوصيل",
  grandTotalJod: 245.5,
  createdAt: "2026-11-27T10:00:00.000Z",
  items: [
    {
      productNameAr: "سرير خشبي",
      colorNameAr: "جوزي",
      colorHex: "#72543A",
      handleColorNameAr: "أسود مطفي",
      handleColorHex: "#292929",
      suggestedFinishId: "walnut-honey",
      suggestedFinishNameAr: "العسلي الجوزي",
      suggestedFinishHex: "#8B3A14",
      dimensions: { lengthCm: 200, widthCm: 160, heightCm: 45 },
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
      notes: "",
      woodTypeAr: "خشب MDF",
      thicknessMm: null,
      priceJod: 0,
      quantity: 2,
      imageUrl: "https://untrusted.example/table.jpg",
    },
  ],
};

test("PDF content includes customer, payment, fixed dimensions, handle color, and pricing", () => {
  const sections = buildOrderPdfSections(confirmation, "https://sukna.example");
  const text = sections.filter((section) => section.type === "text").map((section) => section.text).join("\n");

  for (const field of [
    confirmation.orderId,
    confirmation.fullName,
    confirmation.phone,
    "كليك",
    confirmation.cliqReference,
    "مراجعة المواصفات والتصميم",
    "200 × 160 × 45 سم",
    "التشطيب الثابت: جوزي",
    "اللون المقترح: العسلي الجوزي",
    "الإكسسوارات / الأيادي: أسود مطفي",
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
    design: "مراجعة المواصفات والتصميم",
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
  assert.match(message, /اللون المقترح: العسلي الجوزي/);
  assert.match(message, /245\.50 د\.أ/);
});
