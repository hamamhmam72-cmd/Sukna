export const MAX_PRODUCT_IMAGE_SOURCE_BYTES = 15 * 1024 * 1024;
export const MAX_PRODUCT_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_PRODUCT_IMAGE_EDGE_PX = 1400;

const supportedProductImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export function validateProductImage(file: File): string | null {
  if (!supportedProductImageTypes.has(file.type.toLowerCase())) {
    return "اختر صورة بصيغة JPG أو PNG أو WebP.";
  }
  if (file.size <= 0 || file.size > MAX_PRODUCT_IMAGE_SOURCE_BYTES) {
    return "يجب ألا يتجاوز حجم الصورة الأصلية 15 ميغابايت.";
  }
  return null;
}

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose: () => void;
};

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        dispose: () => bitmap.close(),
      };
    } catch {
      // Retry through the browser image decoder for browsers with partial bitmap support.
    }
  }

  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = "async";
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("تعذر قراءة الصورة. اختر ملف صورة صالحاً."));
      image.src = objectUrl;
    });
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error("تعذر قراءة الصورة. اختر ملف صورة صالحاً.");
    }
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      dispose: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error("تعذر تجهيز الصورة للرفع.")),
      type,
      quality,
    );
  });
}

function filenameWithoutExtension(name: string): string {
  const stem = name.replace(/\.[^./\\]+$/, "").replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 90);
  return stem || "sukna-product";
}

export async function optimizeProductImage(file: File): Promise<File> {
  const validationError = validateProductImage(file);
  if (validationError) throw new Error(validationError);

  const decoded = await decodeImage(file);
  try {
    const longestEdge = Math.max(decoded.width, decoded.height);
    const scale = Math.min(1, MAX_PRODUCT_IMAGE_EDGE_PX / longestEdge);
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");
    if (!context) throw new Error("تعذر تجهيز الصورة للرفع.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, width, height);

    let blob: Blob;
    try {
      blob = await canvasBlob(canvas, "image/webp", 0.85);
      if (blob.type !== "image/webp") throw new Error("WebP is not supported by this browser.");
    } catch {
      context.fillStyle = "#FFFFFF";
      context.globalCompositeOperation = "destination-over";
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = "source-over";
      blob = await canvasBlob(canvas, "image/jpeg", 0.85);
    }

    if (blob.size > MAX_PRODUCT_IMAGE_UPLOAD_BYTES) {
      blob = await canvasBlob(canvas, blob.type === "image/webp" ? "image/webp" : "image/jpeg", 0.72);
    }
    if (blob.size > MAX_PRODUCT_IMAGE_UPLOAD_BYTES) {
      throw new Error("الصورة بعد الضغط ما زالت كبيرة. جرّب صورة أخرى.");
    }

    const extension = blob.type === "image/webp" ? "webp" : "jpg";
    return new File([blob], `${filenameWithoutExtension(file.name)}.${extension}`, {
      type: blob.type,
      lastModified: file.lastModified,
    });
  } finally {
    decoded.dispose();
  }
}
