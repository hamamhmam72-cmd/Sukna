export const categories = ["beds", "desks", "bedroom-sets", "wardrobes", "shoe-cabinets", "shelves"] as const;
export const stages = ["received", "design", "carpentry", "finishing", "ready", "delivered"] as const;
export const defaultAccessoryColors = [
  { id: "gold", nameAr: "ذهبي", hex: "#C9A54A" },
  { id: "matte-black", nameAr: "أسود مطفي", hex: "#292929" },
  { id: "silver", nameAr: "فضي", hex: "#B9BEC4" },
  { id: "bronze", nameAr: "برونزي", hex: "#9B6A43" },
] as const;

export function parseStandardDimensions(value: string): { lengthCm: number; widthCm: number; heightCm: number } | null {
  const match = /^\s*(\d{1,4}(?:\.\d{1,2})?)\s*[×x]\s*(\d{1,4}(?:\.\d{1,2})?)\s*[×x]\s*(\d{1,4}(?:\.\d{1,2})?)\s*(?:سم)?\s*$/i.exec(value);
  if (!match) return null;
  const [lengthCm, widthCm, heightCm] = match.slice(1).map(Number);
  if ([lengthCm, widthCm, heightCm].some((dimension) => !Number.isFinite(dimension) || dimension < 1 || dimension > 2000)) return null;
  return { lengthCm, widthCm, heightCm };
}

export function hasUniqueAccessoryColors(colors: readonly { id: string }[]): boolean {
  return colors.length >= 1 && colors.length <= 8 && new Set(colors.map((color) => color.id)).size === colors.length;
}
export function productThicknessOptions(
  configured: readonly number[] | null | undefined,
  defaultThickness: number | null | undefined,
): number[] {
  const existing = configured?.length ? configured : defaultThickness ? [defaultThickness] : [];
  return [...new Set([...existing, 18, 25])]
    .filter((value) => Number.isInteger(value) && value > 0 && value <= 100)
    .sort((a, b) => a - b);
}
export function priceAfterDiscount(basePriceJod: number, discountPercent = 0): number {
  return Math.round(basePriceJod * (1 - discountPercent / 100) * 100) / 100;
}
export const defaultSettings = {
  whatsappPhone: "962798857367",
  cliqAlias: "",
  cliqInstructionsAr: "لم تضبط الورشة اسم كليك بعد. لا تحول أي مبلغ قبل تأكيد بيانات الدفع من الورشة.",
  deliveryLeadTimeAr: "تؤكد الورشة مدة التجهيز عند استلام الطلب.",
  heroImageUrl: null,
  seasonalTheme: "default" as const,
  winterSnowEnabled: false,
};

export function findVariantImage<T extends {
  swatchId: string | null;
  accessoryColorId: string | null;
  imagePath: string;
}>(
  images: readonly T[],
  swatchId: string,
  accessoryColorId: string,
): string | null {
  return images.find((image) => image.swatchId === swatchId && image.accessoryColorId === accessoryColorId)?.imagePath
    ?? images.find((image) => image.swatchId === null && image.accessoryColorId === accessoryColorId)?.imagePath
    ?? images.find((image) => image.swatchId === swatchId && image.accessoryColorId === null)?.imagePath
    ?? null;
}

export function hasValidVariantImages(
  images: readonly { swatchId: string | null; accessoryColorId: string | null; imagePath: string }[],
  swatchIds: readonly string[],
  accessoryColorIds: readonly string[],
  imagePaths: readonly string[],
): boolean {
  const combinations = new Set<string>();
  for (const image of images) {
    const combination = `${image.swatchId ?? "*"}:${image.accessoryColorId ?? "*"}`;
    if (
      (image.swatchId === null && image.accessoryColorId === null)
      || (image.swatchId !== null && !swatchIds.includes(image.swatchId))
      || (image.accessoryColorId !== null && !accessoryColorIds.includes(image.accessoryColorId))
      || !imagePaths.includes(image.imagePath)
      || combinations.has(combination)
    ) return false;
    combinations.add(combination);
  }
  return images.length <= 80;
}

export function isCliqConfigured(alias: string | null | undefined, instructions: string | null | undefined): boolean {
  return Boolean(alias?.trim() && instructions?.trim());
}

export function normalizeWhatsappPhone(value: string): string {
  let digits = value.trim().replace(/[\s()+-]/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^0[0-9]{8,9}$/.test(digits)) digits = `962${digits.slice(1)}`;
  if (!/^[1-9][0-9]{7,14}$/.test(digits)) {
    throw new Error("أدخل رقم واتساب دولياً صحيحاً من 8 إلى 15 رقماً.");
  }
  return digits;
}
