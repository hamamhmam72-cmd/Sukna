import { optimizeProductImage } from "./product-image.ts";

export type PreparedRoomPhoto = {
  file: File;
  thumbnailDataUrl: string;
};

export function roomCameraErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "لم يسمح المتصفح بالوصول إلى الكاميرا. افتح الموقع في نافذة كاملة وتأكد من إذن الكاميرا؛ قد تمنع المعاينة المضمّنة أو إعدادات HTTP تشغيلها. يمكنك رفع صورة من المعرض أو إدخال القياسات يدوياً.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "لم نعثر على كاميرا متاحة. ارفع صورة الغرفة من المعرض أو أدخل القياسات يدوياً.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "الكاميرا مستخدمة من تطبيق آخر أو يتعذر تشغيلها الآن. أغلق التطبيق الآخر، أو ارفع صورة من المعرض أو أدخل القياسات يدوياً.";
  }
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
    return "لا تدعم الكاميرا الإعداد المطلوب. جرّب كاميرا الجهاز الأخرى أو ارفع صورة من المعرض، ويمكنك دائماً إدخال القياسات يدوياً.";
  }
  return "تعذر تشغيل الكاميرا على هذا الجهاز. ارفع صورة من المعرض أو أدخل القياسات يدوياً.";
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error("تعذر تجهيز معاينة صورة الغرفة.")),
      "image/jpeg",
      0.56,
    );
  });
}

async function makeThumbnail(file: File): Promise<string> {
  let source: CanvasImageSource;
  let width: number;
  let height: number;
  let dispose = () => {};

  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    source = bitmap;
    width = bitmap.width;
    height = bitmap.height;
    dispose = () => bitmap.close();
  } else {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.decoding = "async";
    try {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("تعذر قراءة صورة الغرفة."));
        image.src = objectUrl;
      });
    } catch (error) {
      URL.revokeObjectURL(objectUrl);
      throw error;
    }
    source = image;
    width = image.naturalWidth;
    height = image.naturalHeight;
    dispose = () => URL.revokeObjectURL(objectUrl);
  }

  try {
    const scale = Math.min(1, 360 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("تعذر تجهيز معاينة صورة الغرفة.");
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const blob = await canvasBlob(canvas);
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("تعذر تجهيز معاينة صورة الغرفة."));
      reader.onerror = () => reject(new Error("تعذر تجهيز معاينة صورة الغرفة."));
      reader.readAsDataURL(blob);
    });
  } finally {
    dispose();
  }
}

export async function prepareRoomPhoto(source: File): Promise<PreparedRoomPhoto> {
  const file = await optimizeProductImage(source);
  return { file, thumbnailDataUrl: await makeThumbnail(file) };
}

export function isSafeRoomThumbnail(value: string | null | undefined): value is string {
  return Boolean(
    value
    && value.length <= 80_000
    && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value),
  );
}

export function safeTemporaryRoomPhotoUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && url.hostname === "storage.googleapis.com"
      && !url.username
      && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
