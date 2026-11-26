export const categories = ["beds", "desks", "bedroom-sets", "wardrobes", "shoe-cabinets"] as const;
export const stages = ["received", "design", "carpentry", "finishing", "ready", "delivered"] as const;
export function priceAfterDiscount(basePriceJod: number, discountPercent = 0): number {
  return Math.round(basePriceJod * (1 - discountPercent / 100) * 100) / 100;
}
export const defaultSettings = {
  cliqAlias: "",
  cliqInstructionsAr: "لم تضبط الورشة اسم كليك بعد. لا تحول أي مبلغ قبل تأكيد بيانات الدفع من الورشة.",
  deliveryLeadTimeAr: "تحدد مدة التجهيز بعد مراجعة القياسات والتصميم.",
};
