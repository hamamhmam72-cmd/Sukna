import type { OrderConfirmation, OrderInput } from "@workspace/api-client-react";

type ReceiptItem = { nameAr: string; colorNameAr: string; image: string | null; price: number; quantity: number; dimensions: { lengthCm: number; widthCm: number; heightCm: number }; thicknessMm?: number | null; notes?: string };
type ReceiptDetails = Pick<OrderInput, "fullName" | "phone" | "paymentMethod" | "notes" | "cliqReference" | "roomDimensions">;
function safeLocalImageUrl(image: string): string | null {
  try {
    const url = new URL(image, window.location.origin);
    return url.origin === window.location.origin ? url.href : null;
  } catch {
    return null;
  }
}
export async function downloadOrderPdf(confirmation: OrderConfirmation, order: ReceiptDetails, items: ReceiptItem[]): Promise<void> {
  const { jsPDF } = await import("jspdf");
  await document.fonts.ready;
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  let canvas!: HTMLCanvasElement;
  let ctx!: CanvasRenderingContext2D;
  let y = 0;
  let page = 0;
  const newPage = () => {
    canvas = document.createElement("canvas"); canvas.width = 1240; canvas.height = 1754;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("تعذر تجهيز ملف PDF.");
    ctx = context;
    ctx.fillStyle = "#fbf8f1"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#203b5e"; ctx.fillRect(0, 0, canvas.width, 130);
    ctx.font = "bold 44px 'IBM Plex Sans Arabic', Arial"; ctx.textAlign = "right"; ctx.direction = "rtl"; ctx.fillStyle = "#ffffff";
    ctx.fillText("سكنى هوم | ملخص الطلب", 1170, 82); y = 190;
  };
  const savePage = () => {
    ctx.fillStyle = "#766b5c"; ctx.font = "20px Arial"; ctx.textAlign = "center";
    ctx.fillText("Developer: Hammam Alhawamdeh | 0781764789", 620, 1675);
    ctx.fillText("جميع الحقوق محفوظة © 2026", 620, 1710);
    if (page++) pdf.addPage();
    pdf.addImage(canvas.toDataURL("image/jpeg", .93), "JPEG", 0, 0, 210, 297);
  };
  const line = (text: string, bold = false) => {
    ctx.font = `${bold ? "bold " : ""}27px 'IBM Plex Sans Arabic', Arial`;
    ctx.fillStyle = "#203b5e"; ctx.textAlign = "right"; ctx.direction = "rtl";
    const words = text.split(/\s+/);
    let row = "";
    for (const word of words) {
      const next = row ? row + " " + word : word;
      if (ctx.measureText(next).width > 1090 && row) {
        if (y > 1570) { savePage(); newPage(); }
        ctx.fillText(row, 1170, y); y += 44; row = word;
      } else row = next;
    }
    if (y > 1570) { savePage(); newPage(); }
    ctx.fillText(row, 1170, y); y += 44;
  };
  newPage();
  line(`رقم الطلب: ${confirmation.orderId}`, true);
  line(`الاسم الثلاثي: ${order.fullName}`); line(`رقم التواصل: ${order.phone}`);
  line(`طريقة الدفع: ${order.paymentMethod === "cliq" ? "كليك" : "كاش"}`);
  if (order.cliqReference?.trim()) line(`مرجع كليك: ${order.cliqReference.trim()}`);
  const stageLabel: Record<OrderConfirmation["status"], string> = {
    received: "تم استلام الطلب",
    design: "مراجعة القياسات والتصميم",
    carpentry: "مرحلة القص والنجارة",
    finishing: "الدهان والتشطيب",
    ready: "جاهز للتوصيل والتركيب",
    delivered: "تم التسليم",
  };
  line(`مرحلة الطلب: ${stageLabel[confirmation.status]}`);
  line(`التاريخ: ${new Date(confirmation.createdAt).toLocaleDateString("ar-JO")}`);
  if (order.roomDimensions) {
    line(`قياسات الغرفة: ${order.roomDimensions.lengthCm} × ${order.roomDimensions.widthCm} × ${order.roomDimensions.heightCm} سم`);
  }
  for (const item of items) {
    y += 18;
    if (y > 1200) { savePage(); newPage(); }
    line(`${item.nameAr} — ${item.quantity} قطعة`, true);
    line(`اللون: ${item.colorNameAr} | السماكة: ${item.thicknessMm ? `${item.thicknessMm} ملم` : "حسب تحديد الورشة"} | القياسات: ${item.dimensions.lengthCm} × ${item.dimensions.widthCm} × ${item.dimensions.heightCm} سم`);
    line(`سعر القطعة: ${item.price.toFixed(2)} د.أ | المجموع: ${(item.price * item.quantity).toFixed(2)} د.أ`);
    if (item.notes) line(`ملاحظات القطعة: ${item.notes}`);
    if (item.image) {
      try {
        const imageUrl = safeLocalImageUrl(item.image);
        if (!imageUrl) throw new Error("untrusted image source");
        const image = await new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image(); const timer = setTimeout(() => reject(new Error("image timeout")), 4000);
          img.crossOrigin = "anonymous";
          img.onload = () => { clearTimeout(timer); resolve(img); }; img.onerror = () => { clearTimeout(timer); reject(new Error("image unavailable")); }; img.src = imageUrl;
        });
        ctx.drawImage(image, 970, y, 180, 130); y += 150;
      } catch {
        const safeUrl = safeLocalImageUrl(item.image);
        line(safeUrl ? "رابط صورة المنتج: " + safeUrl : "تعذر تضمين صورة المنتج.");
      }
    }
  }
  y += 20;
  line(`الإجمالي الاسترشادي: ${confirmation.grandTotalJod.toFixed(2)} د.أ`, true);
  if (order.notes) line(`ملاحظات: ${order.notes}`);
  line("يؤكد السعر والمقاسات النهائية مع الورشة قبل بدء التصنيع.");
  savePage();
  pdf.save(`${confirmation.orderId}.pdf`);
}
