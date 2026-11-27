import {
  db,
  pool,
  suknaOrderStages,
  suknaProductImages,
  suknaProducts,
  suknaProductSwatches,
  suknaSettings,
} from "@workspace/db";

type SeedSwatch = { id: string; nameAr: string; hex: string; finish: string };
type SeedProduct = {
  id: string;
  slug: string;
  nameAr: string;
  category: "beds" | "desks" | "bedroom-sets" | "wardrobes" | "shoe-cabinets" | "shelves";
  basePriceJod: number;
  standardDimensions: string;
  imageUrl: string | null;
  images: string[];
  descriptionAr: string;
  woodTypeAr: string;
  thicknessMm: number;
  thicknessOptionsMm: number[];
  available: boolean;
  visible: boolean;
  discountPercent: number;
  stockQuantity: null;
  featured: boolean;
  swatches: SeedSwatch[];
  createdAt: string;
};

const sampleSwatches: SeedSwatch[] = ([
  ["white", "الأبيض", "#F4F2EC", "lacquer"],
  ["oak", "الخشابي", "#BB9364", "oak"],
  ["walnut", "العسلي الجوزي", "#784420", "walnut"],
  ["smoked", "البني المحروق", "#3B281C", "smoked"],
  ["black", "الأسود", "#191919", "wood"],
  ["grey", "السكني", "#999183", "ash"],
  ["beige", "البيج", "#CBC0AC", "matte"],
  ["cream", "أوف وايت كريمي", "#E8DFCE", "matte"],
  ["greige", "بيج رمادي دافئ (جريج)", "#AA9B84", "matte"],
  ["medium-grey", "رمادي متوسط", "#777771", "matte"],
  ["taupe", "رمادي بني غامق (تاوب)", "#62594F", "matte"],
  ["striped", "المخطط الرمادي", "#73736C", "ash"],
  ["deep-black", "أسود غامق", "#101112", "matte"],
  ["rustic", "العفني", "#8B633B", "rustic"],
] as const).map(([id, nameAr, hex, finish]) => ({ id, nameAr, hex, finish }));

const stages = ["received", "design", "carpentry", "finishing", "ready", "delivered"] as const;
const stageLabels = [
  "تم استلام الطلب", "مراجعة القياسات والتصميم", "مرحلة القص والنجارة",
  "الدهان والتشطيب", "جاهز للتوصيل والتركيب", "تم التسليم",
];
const defaultSettings = {
  cliqAlias: "",
  cliqInstructionsAr: "لم تضبط الورشة اسم كليك بعد. لا تحول أي مبلغ قبل تأكيد بيانات الدفع من الورشة.",
  deliveryLeadTimeAr: "تحدد مدة التجهيز بعد مراجعة القياسات والتصميم.",
};
const sampleProducts: SeedProduct[] = ([
  { id: "shelf-bed", slug: "shelf-bed", nameAr: "سرير سكنى بالرفوف", category: "beds", basePriceJod: 220, standardDimensions: "200 × 120 × 110", imageUrl: "/objects/uploads/242c23f3-c5e7-4c31-bc20-91f600572fc6", images: ["/objects/uploads/242c23f3-c5e7-4c31-bc20-91f600572fc6", "/objects/uploads/9b7fe7c9-efa3-4f29-a2e1-9e3d36f922c2", "/objects/uploads/4929ad17-8424-44cf-9649-610656336653"], descriptionAr: "تصميم مرجعي لسرير عملي بلوح خلفي ورفوف مدمجة. السعر استرشادي ويؤكد بعد مراجعة الورشة." },
  { id: "work-desk", slug: "work-desk", nameAr: "مكتب خشب طبيعي", category: "desks", basePriceJod: 160, standardDimensions: "140 × 65 × 75", imageUrl: null, images: [], descriptionAr: "تصميم مرجعي لمكتب بسطح خشبي وأدراج عملية. السعر استرشادي، والتنفيذ حسب القياس." },
  { id: "bedroom-suite", slug: "bedroom-suite", nameAr: "غرفة نوم متكاملة", category: "bedroom-sets", basePriceJod: 850, standardDimensions: "200 × 160 × 110", imageUrl: "/assets/bed-white.webp", images: ["/assets/bed-white.webp"], descriptionAr: "تصميم مرجعي يضم السرير وخزانة وقطعاً جانبية بتشطيب متناسق. السعر استرشادي." },
  { id: "wardrobe", slug: "wardrobe", nameAr: "خزانة ملابس حسب مساحتك", category: "wardrobes", basePriceJod: 390, standardDimensions: "180 × 60 × 220", imageUrl: null, images: [], descriptionAr: "تصميم مرجعي لخزانة قابلة لتخصيص الرفوف والتعليق والأدراج. السعر استرشادي." },
  { id: "shoe-cabinet", slug: "shoe-cabinet", nameAr: "خزانة مدخل وأحذية", category: "shoe-cabinets", basePriceJod: 130, standardDimensions: "90 × 35 × 100", imageUrl: "/objects/uploads/11e90949-b31f-4746-a7a2-d3c4d02fe18b", images: ["/objects/uploads/11e90949-b31f-4746-a7a2-d3c4d02fe18b", "/objects/uploads/37528527-297c-42c5-8557-0331a9f3c467", "/objects/uploads/e606dcca-f3bc-44c1-86f5-0cd0e7683240", "/objects/uploads/8cd74519-b34b-48d8-99b5-b03fbaf2287f"], descriptionAr: "تصميم مرجعي لخزانة أحذية بواجهة هادئة تناسب المدخل. السعر استرشادي." },
  { id: "display-shelves", slug: "display-shelves", nameAr: "رفوف عرض متعددة", category: "shelves", basePriceJod: 20, standardDimensions: "حسب القياس", imageUrl: "/objects/uploads/76abe0a4-6203-4a80-8dbc-f5c303d64d43", images: ["/objects/uploads/76abe0a4-6203-4a80-8dbc-f5c303d64d43", "/objects/uploads/3d293a63-5024-4f62-afaa-a27686af7b4f", "/objects/uploads/9dacb975-698a-46be-a569-c0fa49696d7e"], descriptionAr: "وحدة رفوف عرض عمودية متعددة الطبقات، تتوفر بألوان وتشطيبات الكتالوج وتنفذ حسب القياس." },
] as const).map((product) => ({
  ...product,
  images: [...product.images],
  woodTypeAr: "MDF مغلف — يؤكد نوع الخشب قبل التنفيذ",
  thicknessMm: 18,
  thicknessOptionsMm: [18, 25],
  available: true,
  visible: true,
  discountPercent: 0,
  stockQuantity: null,
  featured: product.category === "beds" || product.category === "wardrobes",
  swatches: sampleSwatches,
  createdAt: "2026-11-26T00:00:00.000Z",
}));

try {
  for (const [sortOrder, stage] of stages.entries()) {
    await db.insert(suknaOrderStages).values({
      id: stage,
      labelAr: stageLabels[sortOrder],
      sortOrder,
    }).onConflictDoUpdate({
      target: suknaOrderStages.id,
      set: { labelAr: stageLabels[sortOrder], sortOrder },
    });
  }

  for (const product of sampleProducts) {
    await db.insert(suknaProducts).values({
      id: product.id,
      slug: product.slug,
      nameAr: product.nameAr,
      category: product.category,
      descriptionAr: product.descriptionAr,
      imageUrl: product.imageUrl,
      basePriceJod: product.basePriceJod.toFixed(2),
      discountPercent: product.discountPercent.toFixed(2),
      standardDimensions: product.standardDimensions,
      woodTypeAr: product.woodTypeAr,
      thicknessMm: product.thicknessMm,
      thicknessOptionsMm: product.thicknessOptionsMm,
      available: product.available,
      visible: product.visible,
      stockQuantity: product.stockQuantity,
      featured: product.featured,
      createdAt: new Date(product.createdAt),
      updatedAt: new Date(product.createdAt),
    }).onConflictDoNothing();

    await db.insert(suknaProductSwatches).values(product.swatches.map((swatch) => ({
      ...swatch,
      productId: product.id,
    }))).onConflictDoNothing();

    const imagePaths = [...new Set([
      ...(product.imageUrl ? [product.imageUrl] : []),
      ...product.images,
    ])];
    if (imagePaths.length) {
      await db.insert(suknaProductImages).values(imagePaths.map((objectPath, sortOrder) => ({
        productId: product.id,
        objectPath,
        sortOrder,
      }))).onConflictDoNothing();
    }
  }

  await db.insert(suknaSettings).values({
    id: "shop",
    ...defaultSettings,
  }).onConflictDoNothing();
  console.log(`Seeded ${sampleProducts.length} sample products and ${stages.length} order stages.`);
} finally {
  await pool.end();
}
