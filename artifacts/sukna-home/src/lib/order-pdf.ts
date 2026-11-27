import type { OrderConfirmation } from "@workspace/api-client-react";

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

export function buildOrderPdfSections(order: OrderConfirmation, origin = window.location.origin): PdfSection[] {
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
  sections.push(text("تفاصيل المنتجات:", true));
  for (const item of order.items) {
    sections.push(
      { type: "spacer", height: 10 },
      text(`${item.productNameAr} — ${item.quantity} قطعة`, true),
      text(`اللون: ${item.colorNameAr} | السماكة: ${item.thicknessMm ? `${item.thicknessMm} ملم` : "حسب تحديد الورشة"} | نوع الخشب: ${item.woodTypeAr}`),
      text(`القياسات: ${item.dimensions.lengthCm} × ${item.dimensions.widthCm} × ${item.dimensions.heightCm} سم`),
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

export async function downloadOrderPdf(order: OrderConfirmation): Promise<void> {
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
