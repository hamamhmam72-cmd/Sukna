// Illustrative starting designs, not a claim of current workshop inventory.
const swatches = [
  ["white", "الأبيض", "#F4F2EC", "lacquer"],
  ["oak", "الخشابي", "#BB9364", "oak"],
  ["walnut", "العسلي الجوزي", "#784420", "walnut"],
  ["smoked", "البني المحروق", "#3B281C", "smoked"],
  ["black", "الأسود", "#191919", "wood"],
  ["grey", "السكني", "#999183", "ash"],
  ["beige", "البيج", "#CBC0AC", "matte"],
  ["cream", "أوف وايت كريمي", "#E8DFCE", "matte"],
  ["greige", "بيج رمادي دافئ", "#AA9B84", "matte"],
  ["medium-grey", "رمادي متوسط", "#777771", "matte"],
  ["taupe", "رمادي بني غامق", "#62594F", "matte"],
  ["striped", "المخطط الرمادي", "#73736C", "ash"],
  ["deep-black", "أسود غامق", "#101112", "matte"],
  ["rustic", "العنفي", "#8B633B", "rustic"],
].map(([id, nameAr, hex, finish]) => ({ id, nameAr, hex, finish }));

export const categories = ["beds", "desks", "bedroom-sets", "wardrobes", "shoe-cabinets"] as const;
export const stages = ["received", "design", "carpentry", "finishing", "ready", "delivered"] as const;
export const initialProducts = [
  { id: "shelf-bed", slug: "shelf-bed", nameAr: "سرير سكنى بالرفوف", category: "beds", basePriceJod: 220, standardDimensions: "200 × 120 × 110", imageUrl: "/assets/bed-white.webp", images: ["/assets/bed-white.webp", "/assets/headboard-storage.webp"], descriptionAr: "تصميم مرجعي لسرير عملي بلوح خلفي ورفوف مدمجة. السعر استرشادي ويؤكد بعد مراجعة الورشة." },
  { id: "work-desk", slug: "work-desk", nameAr: "مكتب خشب طبيعي", category: "desks", basePriceJod: 160, standardDimensions: "140 × 65 × 75", imageUrl: null, images: [], descriptionAr: "تصميم مرجعي لمكتب بسطح خشبي وأدراج عملية. السعر استرشادي، والتنفيذ حسب القياس." },
  { id: "bedroom-suite", slug: "bedroom-suite", nameAr: "غرفة نوم متكاملة", category: "bedroom-sets", basePriceJod: 850, standardDimensions: "200 × 160 × 110", imageUrl: "/assets/bed-white.webp", images: ["/assets/bed-white.webp"], descriptionAr: "تصميم مرجعي يضم السرير وخزانة وقطعاً جانبية بتشطيب متناسق. السعر استرشادي." },
  { id: "wardrobe", slug: "wardrobe", nameAr: "خزانة ملابس حسب مساحتك", category: "wardrobes", basePriceJod: 390, standardDimensions: "180 × 60 × 220", imageUrl: null, images: [], descriptionAr: "تصميم مرجعي لخزانة قابلة لتخصيص الرفوف والتعليق والأدراج. السعر استرشادي." },
  { id: "shoe-cabinet", slug: "shoe-cabinet", nameAr: "خزانة مدخل وأحذية", category: "shoe-cabinets", basePriceJod: 130, standardDimensions: "90 × 35 × 100", imageUrl: null, images: [], descriptionAr: "تصميم مرجعي لخزانة أحذية بواجهة هادئة تناسب المدخل. السعر استرشادي." },
].map((product) => ({
  ...product, woodTypeAr: "MDF مغلف — يؤكد نوع الخشب قبل التنفيذ", thicknessMm: 18, thicknessOptionsMm: [18],
  available: true, visible: true, discountPercent: 0, stockQuantity: null,
  featured: product.category === "beds" || product.category === "wardrobes",
  swatches, createdAt: "2026-11-26T00:00:00.000Z",
}));
export function priceAfterDiscount(basePriceJod: number, discountPercent = 0): number {
  return Math.round(basePriceJod * (1 - discountPercent / 100) * 100) / 100;
}
export const defaultSettings = {
  cliqAlias: "",
  cliqInstructionsAr: "لم تضبط الورشة اسم كليك بعد. لا تحول أي مبلغ قبل تأكيد بيانات الدفع من الورشة.",
  deliveryLeadTimeAr: "تحدد مدة التجهيز بعد مراجعة القياسات والتصميم.",
};
