export const categories = ["beds", "desks", "bedroom-sets", "wardrobes", "shoe-cabinets", "shelves"] as const;
export const stages = ["received", "design", "carpentry", "finishing", "ready", "delivered"] as const;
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
  deliveryLeadTimeAr: "تحدد مدة التجهيز بعد مراجعة القياسات والتصميم.",
};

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
