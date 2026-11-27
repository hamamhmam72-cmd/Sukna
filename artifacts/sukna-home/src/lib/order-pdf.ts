import type { AdminOrder, OrderConfirmation } from "@workspace/api-client-react";
import { isSafeRoomThumbnail } from "./room-photo.ts";

const PAGE_WIDTH = 1240;
const PAGE_HEIGHT = 1754;
const CONTENT_RIGHT = 1170;
const CONTENT_BOTTOM = 1560;
const stageLabels: Record<OrderConfirmation["status"], string> = {
  received: "تم استلام الطلب",
  design: "مراجعة القياسات والتصميم",
  carpentry: "مرحلة القص والنجارة",
  finishing: "الدهان والتشطيب",
  ready: "جاهز للتوصيل والتركيب",
  delivered: "تم التسليم",
};
const adminStageLabels: Record<AdminOrder["stage"], string> = {
  received: "تم استلام الطلب",
  design: "مراجعة القياسات والتصميم",
  carpentry: "مرحلة القص والنجارة",
  finishing: "الدهان والتشطيب",
  ready: "جاهز للتوصيل والتركيب",
  delivered: "تم التسليم",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function safeAdminAssetUrl(value: string | null, origin: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, origin);
    return url.origin === origin ? url.href : null;
  } catch {
    return null;
  }
}

export function buildProductionSheetHtml(order: AdminOrder, origin = window.location.origin): string {
  const imageUrl = (value: string | null) => safeAdminAssetUrl(value, origin);
  const roomPhotoUrl = imageUrl(order.roomPhotoPath);
  const receiptUrl = imageUrl(order.receiptPath);
  const itemCards = order.items.map((item, index) => {
    const productImageUrl = imageUrl(item.imageUrl);
    const dimensions = item.dimensions;
    const itemTotal = item.priceJod * item.quantity;
    const swatchColor = /^#[\da-f]{6}$/i.test(item.colorHex) ? item.colorHex : "#e8ddcb";
    return `<section class="item">
      <div class="item-header"><span class="item-index">القطعة ${index + 1}</span><span class="quantity">الكمية: ${item.quantity}</span></div>
      <div class="item-body">
        ${productImageUrl ? `<img class="product-image" src="${escapeHtml(productImageUrl)}" alt="${escapeHtml(item.productNameAr)}">` : '<div class="image-placeholder">لا توجد صورة للقطعة</div>'}
        <div class="item-details">
          <h2>${escapeHtml(item.productNameAr)}</h2>
          <p><b>المقاسات:</b> الطول ${dimensions.lengthCm} × العرض ${dimensions.widthCm} × الارتفاع ${dimensions.heightCm} سم</p>
          <p><b>اللون والتشطيب:</b> <span class="swatch" style="background:${swatchColor}"></span>${escapeHtml(item.colorNameAr)} <span dir="ltr">(${escapeHtml(item.colorHex)})</span></p>
          <p><b>الخشب:</b> ${escapeHtml(item.woodTypeAr)} · <b>السماكة:</b> ${item.thicknessMm ? `${item.thicknessMm} ملم` : "تحددها الورشة"}</p>
          <p><b>رقم المنتج:</b> <span dir="ltr">${escapeHtml(item.productId)}</span></p>
          <p><b>ملاحظات القطعة:</b> ${escapeHtml(item.notes.trim() || "—")}</p>
          <p class="price"><b>سعر القطعة:</b> ${item.priceJod.toFixed(2)} د.أ · <b>الإجمالي:</b> ${itemTotal.toFixed(2)} د.أ</p>
        </div>
      </div>
    </section>`;
  }).join("");
  const roomDimensions = order.roomDimensions
    ? `${order.roomDimensions.lengthCm} × ${order.roomDimensions.widthCm} × ${order.roomDimensions.heightCm} سم`
    : "غير مرفقة";

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ورقة إنتاج ${escapeHtml(order.orderId)}</title>
  <style>
    *{box-sizing:border-box}body{margin:0;background:#f1eee7;color:#203b5e;font:15px Arial,"IBM Plex Sans Arabic",sans-serif}
    .toolbar{position:sticky;top:0;display:flex;justify-content:center;padding:12px;background:#203b5e}
    .toolbar button{border:0;border-radius:8px;padding:10px 20px;background:#fff;color:#203b5e;font:inherit;font-weight:bold;cursor:pointer}
    .sheet{max-width:900px;margin:24px auto;padding:34px;background:#fff;box-shadow:0 4px 20px #203b5e18}
    header{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;border-bottom:3px solid #c99a61;padding-bottom:18px}
    h1{margin:0 0 8px;font-size:27px}h2{margin:0 0 10px;font-size:20px}
    .brand{color:#9b7548;font-weight:bold}.stage{padding:10px 14px;border-radius:8px;background:#e8ddcb;text-align:center;font-weight:bold}
    .summary{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:20px 0}
    .panel{border:1px solid #ded7cc;border-radius:9px;padding:14px;break-inside:avoid}
    .panel p,.item p{margin:7px 0;line-height:1.6}.item{margin:18px 0;border:1px solid #d8d0c2;border-radius:10px;overflow:hidden;break-inside:avoid}
    .item-header{display:flex;justify-content:space-between;padding:10px 14px;background:#e8ddcb;font-weight:bold}
    .item-body{display:flex;gap:18px;padding:16px}.product-image,.image-placeholder{width:190px;height:150px;flex:none;object-fit:contain;background:#f5f2ec;border-radius:7px}
    .image-placeholder{display:grid;place-items:center;color:#766b5c;font-size:13px}.item-details{flex:1;min-width:0}
    .swatch{display:inline-block;width:18px;height:18px;vertical-align:middle;border:1px solid #777;border-radius:50%;margin:0 5px}
    .price{padding-top:6px;border-top:1px dashed #cfc2af}.total{margin-top:20px;padding:16px;border-radius:8px;background:#203b5e;color:white;font-size:19px;font-weight:bold}
    .link{color:#203b5e;text-decoration:underline}.notes{white-space:pre-wrap;overflow-wrap:anywhere}.footer{margin-top:22px;color:#766b5c;font-size:12px}
    @media(max-width:640px){.sheet{margin:0;padding:18px}.summary{grid-template-columns:1fr}.item-body{flex-direction:column}.product-image,.image-placeholder{width:100%;height:190px}}
    @media print{body{background:#fff;font-size:12px}.toolbar{display:none}.sheet{max-width:none;margin:0;padding:0;box-shadow:none}.item{break-inside:avoid}header{break-inside:avoid}.panel{break-inside:avoid}@page{size:A4;margin:14mm}}
  </style>
</head>
<body>
  <div class="toolbar"><button onclick="window.print()">طباعة الورقة أو حفظها PDF</button></div>
  <main class="sheet">
    <header><div><p class="brand">سكنى هوم · ورشة الأثاث</p><h1>ورقة الإنتاج</h1><p>رقم الطلب: <b dir="ltr">${escapeHtml(order.orderId)}</b></p></div><div class="stage">المرحلة الحالية<br>${escapeHtml(adminStageLabels[order.stage])}</div></header>
    <div class="summary">
      <section class="panel"><b>بيانات العميل</b><p>${escapeHtml(order.fullName)}</p><p dir="ltr">${escapeHtml(order.phone)}</p><p>تاريخ الطلب: ${escapeHtml(new Date(order.createdAt).toLocaleString("ar-JO"))}</p></section>
      <section class="panel"><b>الدفع</b><p>الطريقة: ${order.paymentMethod === "cliq" ? "كليك" : "كاش عند الاستلام"}</p><p>مرجع كليك: ${escapeHtml(order.cliqReference?.trim() || "—")}</p><p>الإيصال: ${receiptUrl ? `<a class="link" href="${escapeHtml(receiptUrl)}" target="_blank" rel="noopener">فتح إيصال الدفع</a>` : "غير مرفق"}</p></section>
      <section class="panel"><b>معلومات مساحة التركيب</b><p>قياسات الغرفة: ${roomDimensions}</p><p>${roomPhotoUrl ? `<a class="link" href="${escapeHtml(roomPhotoUrl)}" target="_blank" rel="noopener">فتح صورة / فيديو الغرفة</a>` : "لا توجد صورة مرفقة"}</p></section>
      <section class="panel"><b>ملاحظات الطلب</b><p class="notes">${escapeHtml(order.notes?.trim() || "—")}</p></section>
    </div>
    <h2>مواصفات القطع (${order.items.length})</h2>
    ${itemCards}
    <div class="total">إجمالي الطلب: ${order.grandTotalJod.toFixed(2)} د.أ</div>
    <p class="footer">ورقة داخلية للورشة · راجع المقاسات والتشطيب مع العميل قبل بدء التصنيع.</p>
  </main>
  <script>window.addEventListener("load",()=>setTimeout(()=>window.print(),250),{once:true});</script>
</body>
</html>`;
}

type PdfSection =
  | { type: "text"; text: string; bold?: boolean }
  | { type: "image"; url: string | null; alt: string }
  | { type: "spacer"; height: number };

export function sameOriginImageUrl(image: string | null, origin = window.location.origin): string | null {
  if (!image) return null;
  try {
    const url = new URL(image, origin);
    return url.origin === origin ? url.href : null;
  } catch {
    return null;
  }
}

export function buildOrderPdfSections(
  order: OrderConfirmation & { roomPhotoThumbnail?: string | null },
  origin = window.location.origin,
): PdfSection[] {
  const text = (value: string, bold = false): PdfSection => ({ type: "text", text: value, ...(bold ? { bold: true } : {}) });
  const sections: PdfSection[] = [
    text(`رقم الطلب: ${order.orderId}`, true),
    text(`الاسم الثلاثي: ${order.fullName}`),
    text(`رقم التواصل: ${order.phone}`),
    text(`طريقة الدفع: ${order.paymentMethod === "cliq" ? "كليك" : "كاش عند الاستلام"}`),
  ];
  if (order.cliqReference?.trim()) sections.push(text(`مرجع كليك: ${order.cliqReference.trim()}`));
  sections.push(
    text(`مرحلة الطلب: ${stageLabels[order.status]}`),
    text(`التاريخ: ${new Date(order.createdAt).toLocaleDateString("ar-JO")}`),
  );
  if (order.roomDimensions) {
    sections.push(text(
      `قياسات الغرفة: ${order.roomDimensions.lengthCm} × ${order.roomDimensions.widthCm} × ${order.roomDimensions.heightCm} سم`,
    ));
  }
  if (isSafeRoomThumbnail(order.roomPhotoThumbnail)) {
    sections.push(
      text("لقطة مساحة الغرفة:", true),
      { type: "image", url: order.roomPhotoThumbnail, alt: "لقطة مساحة الغرفة" },
    );
  } else if (order.roomPhotoUrl) {
    sections.push(text("صورة المساحة محفوظة مع الطلب؛ رابطها المؤقت موجود في رسالة واتساب."));
  }
  sections.push(text("تفاصيل المنتجات:", true));
  for (const item of order.items) {
    sections.push(
      { type: "spacer", height: 10 },
      text(`${item.productNameAr} — ${item.quantity} قطعة`, true),
      text(`اللون: ${item.colorNameAr} | السماكة: ${item.thicknessMm ? `${item.thicknessMm} ملم` : "حسب تحديد الورشة"} | نوع الخشب: ${item.woodTypeAr}`),
      text(`القياسات: ${item.dimensions.lengthCm} × ${item.dimensions.widthCm} × ${item.dimensions.heightCm} سم`),
      ...(item.roomDimensions ? [text(`قياسات الغرفة المرتبطة: ${item.roomDimensions.lengthCm} × ${item.roomDimensions.widthCm} × ${item.roomDimensions.heightCm} سم`)] : []),
      ...(item.roomPhotoUrl ? [text("صورة المساحة محفوظة مع هذه القطعة؛ الرابط المؤقت موجود في واتساب.")] : []),
      text(`سعر القطعة: ${item.priceJod.toFixed(2)} د.أ | المجموع: ${(item.priceJod * item.quantity).toFixed(2)} د.أ`),
      text(`ملاحظات القطعة: ${item.notes?.trim() || "—"}`),
      { type: "image", url: sameOriginImageUrl(item.imageUrl, origin), alt: item.productNameAr },
    );
  }
  sections.push(
    text(`الإجمالي الكلي: ${order.grandTotalJod.toFixed(2)} د.أ`, true),
    text(`ملاحظات للورشة: ${order.notes?.trim() || "—"}`),
    text("يؤكد السعر والمقاسات النهائية مع الورشة قبل بدء التصنيع."),
  );
  return sections;
}

async function loadSameOriginImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = window.setTimeout(() => reject(new Error("image timeout")), 5000);
    image.onload = () => {
      window.clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("image unavailable"));
    };
    image.src = url;
  });
}

export async function downloadOrderPdf(order: OrderConfirmation & { roomPhotoThumbnail?: string | null }): Promise<void> {
  const { jsPDF } = await import("jspdf");
  await document.fonts.ready;
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  let canvas: HTMLCanvasElement;
  let ctx!: CanvasRenderingContext2D;
  let y = 0;
  let firstPage = true;

  const newPage = () => {
    canvas = document.createElement("canvas");
    canvas.width = PAGE_WIDTH;
    canvas.height = PAGE_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("تعذر تجهيز ملف PDF.");
    ctx = context;
    ctx.fillStyle = "#fbf8f1";
    ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    ctx.fillStyle = "#203b5e";
    ctx.fillRect(0, 0, PAGE_WIDTH, 130);
    ctx.font = "bold 44px 'IBM Plex Sans Arabic', Arial";
    ctx.textAlign = "right";
    ctx.direction = "rtl";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("سكنى هوم | ملخص الطلب", CONTENT_RIGHT, 82);
    y = 185;
  };

  const ensureSpace = (height: number) => {
    if (y + height <= CONTENT_BOTTOM) return;
    savePage();
    newPage();
  };

  const savePage = () => {
    ctx.fillStyle = "#766b5c";
    ctx.font = "20px Arial";
    ctx.textAlign = "center";
    ctx.fillText(
      "Developer: Hammam Alhawamdeh | 0781764789 | جميع الحقوق محفوظة © 2026.",
      PAGE_WIDTH / 2,
      1690,
    );
    if (!firstPage) pdf.addPage();
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.93), "JPEG", 0, 0, 210, 297);
    firstPage = false;
  };

  const line = (text: string, bold = false) => {
    const font = `${bold ? "bold " : ""}27px 'IBM Plex Sans Arabic', Arial`;
    const setTextStyle = () => {
      ctx.font = font;
      ctx.fillStyle = "#203b5e";
      ctx.textAlign = "right";
      ctx.direction = "rtl";
    };
    const words: string[] = [];
    for (const word of text.split(/\s+/)) {
      let fragment = "";
      for (const character of word) {
        setTextStyle();
        if (fragment && ctx.measureText(fragment + character).width > 1090) {
          words.push(fragment);
          fragment = character;
        } else {
          fragment += character;
        }
      }
      if (fragment) words.push(fragment);
    }
    let row = "";
    const drawRow = (value: string) => {
      ensureSpace(44);
      setTextStyle();
      ctx.fillText(value, CONTENT_RIGHT, y);
      y += 44;
    };
    for (const word of words) {
      const next = row ? `${row} ${word}` : word;
      setTextStyle();
      if (ctx.measureText(next).width > 1090 && row) {
        drawRow(row);
        row = word;
      } else {
        row = next;
      }
    }
    if (row) drawRow(row);
  };
  newPage();
  for (const section of buildOrderPdfSections(order)) {
    if (section.type === "spacer") {
      y += section.height;
      continue;
    }
    if (section.type === "text") {
      line(section.text, section.bold);
      continue;
    }

    ensureSpace(235);
    if (section.url) {
      try {
        const image = await loadSameOriginImage(section.url);
        const maxWidth = 300;
        const maxHeight = 205;
        const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
        const width = Math.max(1, image.naturalWidth * scale);
        const height = Math.max(1, image.naturalHeight * scale);
        ctx.drawImage(image, 70, y, width, height);
        y += height + 20;
      } catch {
        line(`تعذر تحميل صورة المنتج: ${section.alt}`);
      }
    } else {
      line(`صورة المنتج غير متاحة للإدراج: ${section.alt}`);
    }
  }
  savePage();
  pdf.save(`${order.orderId}.pdf`);
}
