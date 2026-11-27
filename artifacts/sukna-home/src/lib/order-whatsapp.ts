import type { OrderConfirmation } from "@workspace/api-client-react";
import { isSafeRoomThumbnail, safeTemporaryRoomPhotoUrl } from "./room-photo.ts";

export const DEFAULT_WHATSAPP_PHONE = "962798857367";

export function normalizedWhatsappPhone(phone?: string | null): string {
  let digits = phone?.replace(/\D/g, "") || DEFAULT_WHATSAPP_PHONE;
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^0[0-9]{8,9}$/.test(digits)) digits = `962${digits.slice(1)}`;
  return /^[1-9][0-9]{7,14}$/.test(digits) ? digits : DEFAULT_WHATSAPP_PHONE;
}

export function whatsappUrl(phone: string | null | undefined, message?: string): string {
  return `https://wa.me/${normalizedWhatsappPhone(phone)}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

function imageUrlForMessage(image: string | null, origin: string): string | null {
  if (!image) return null;
  try {
    const url = new URL(image, origin);
    return url.origin === origin ? url.href : null;
  } catch {
    return null;
  }
}

export function formatOrderWhatsAppMessage(
  confirmation: OrderConfirmation & { roomPhotoThumbnail?: string | null },
  pdfDownloaded = true,
  origin = window.location.origin,
): string {
  const stageLabels: Record<OrderConfirmation["status"], string> = {
    received: "تم استلام الطلب",
    design: "مراجعة القياسات والتصميم",
    carpentry: "مرحلة القص والنجارة",
    finishing: "الدهان والتشطيب",
    ready: "جاهز للتوصيل والتركيب",
    delivered: "تم التسليم",
  };
  const itemLines = confirmation.items.map((item) => {
    const imageUrl = imageUrlForMessage(item.imageUrl, origin);
    return [
      `• ${item.productNameAr}`,
      `الصورة: ${imageUrl ?? "غير متوفرة في الكتالوج"}`,
      `القياسات: ${item.dimensions.lengthCm} × ${item.dimensions.widthCm} × ${item.dimensions.heightCm} سم`,
      ...(item.roomDimensions
        ? [`قياسات المساحة المرتبطة: ${item.roomDimensions.lengthCm} × ${item.roomDimensions.widthCm} × ${item.roomDimensions.heightCm} سم`]
        : []),
      ...(safeTemporaryRoomPhotoUrl(item.roomPhotoUrl)
        ? [`صورة المساحة المرتبطة (رابط مؤقت): ${safeTemporaryRoomPhotoUrl(item.roomPhotoUrl)}`]
        : []),
      `اللون: ${item.colorNameAr}${item.thicknessMm ? ` · السماكة ${item.thicknessMm} ملم` : ""}`,
      `سعر القطعة: ${item.priceJod.toFixed(2)} د.أ × ${item.quantity} = ${(item.priceJod * item.quantity).toFixed(2)} د.أ`,
      `ملاحظات القطعة: ${item.notes?.trim() || "—"}`,
    ].join("\n");
  });
  return [
    `طلب سكنى هوم ${confirmation.orderId}`,
    `مرحلة الطلب: ${stageLabels[confirmation.status]}`,
    `الاسم الثلاثي: ${confirmation.fullName}`,
    `رقم التواصل: ${confirmation.phone}`,
    `طريقة الدفع: ${confirmation.paymentMethod === "cliq" ? "كليك" : "كاش عند الاستلام"}`,
    ...(confirmation.cliqReference?.trim() ? [`مرجع كليك: ${confirmation.cliqReference.trim()}`] : []),
    ...(confirmation.roomDimensions
      ? [`قياسات الغرفة: ${confirmation.roomDimensions.lengthCm} × ${confirmation.roomDimensions.widthCm} × ${confirmation.roomDimensions.heightCm} سم`]
      : []),
    ...(safeTemporaryRoomPhotoUrl(confirmation.roomPhotoUrl)
      ? [`صورة المساحة (رابط خاص مؤقت لمدة 24 ساعة): ${safeTemporaryRoomPhotoUrl(confirmation.roomPhotoUrl)}`]
      : isSafeRoomThumbnail(confirmation.roomPhotoThumbnail)
        ? ["لقطة مساحة الغرفة مرفقة داخل PDF؛ يرجى إرفاق الملف مع الرسالة."]
        : confirmation.roomPhotoUrl
        ? ["صورة المساحة محفوظة مع الطلب؛ لقطة منها داخل PDF، لكن تعذر تجهيز رابط الصورة الأصلية."]
        : []),
    "",
    "تفاصيل المنتجات:",
    ...itemLines,
    `المجموع الكلي: ${confirmation.grandTotalJod.toFixed(2)} د.أ`,
    `ملاحظات للورشة: ${confirmation.notes?.trim() || "—"}`,
    "",
    pdfDownloaded
      ? "تم تنزيل ملخص الطلب بصيغة PDF. يرجى إرفاق الملف يدوياً قبل إرسال هذه الرسالة."
      : "تعذر تنزيل PDF تلقائياً. يرجى تنزيله من زر الملخص وإرفاقه قبل إرسال هذه الرسالة.",
  ].join("\n");
}
