export type ApprovedCatalogSwatch = {
  id: string;
  nameAr: string;
  hex: string;
  finish: string;
};

export type ApprovedCatalogVariantImage = {
  swatchId: string | null;
  accessoryColorId: string | null;
  imagePath: string;
};

export type ApprovedCatalogProduct = {
  id: string;
  slug: string;
  nameAr: string;
  category: "beds" | "shoe-cabinets" | "shelves";
  descriptionAr: string;
  basePriceJod: number;
  standardDimensions: string;
  woodTypeAr: string;
  accessoryColors: readonly { id: string; nameAr: string; hex: string }[];
  thicknessOptionsMm: readonly number[];
  imagePaths: readonly string[];
  variantImages: readonly ApprovedCatalogVariantImage[];
  swatches: readonly ApprovedCatalogSwatch[];
  featured: boolean;
};

const approvedSwatches: readonly ApprovedCatalogSwatch[] = [
  { id: "latte", nameAr: "لاتيه", hex: "#C9B59A", finish: "مطفي" },
  { id: "smoked", nameAr: "البني المحروق", hex: "#3B281C", finish: "smoked" },
  { id: "black", nameAr: "الأسود", hex: "#191919", finish: "wood" },
  { id: "white", nameAr: "الأبيض", hex: "#F4F2EC", finish: "lacquer" },
  { id: "grey", nameAr: "السكني", hex: "#999183", finish: "ash" },
  { id: "oak", nameAr: "الخشابي", hex: "#BB9364", finish: "oak" },
  { id: "walnut", nameAr: "العسلي الجوزي", hex: "#784420", finish: "walnut" },
  { id: "beige", nameAr: "البيج", hex: "#CBC0AC", finish: "matte" },
  { id: "cream", nameAr: "أوف وايت كريمي", hex: "#E8DFCE", finish: "matte" },
  { id: "greige", nameAr: "بيج رمادي دافئ (جريج)", hex: "#AA9B84", finish: "matte" },
  { id: "medium-grey", nameAr: "رمادي متوسط", hex: "#777771", finish: "matte" },
  { id: "taupe", nameAr: "رمادي بني غامق (تاوب)", hex: "#62594F", finish: "matte" },
  { id: "striped", nameAr: "المخطط الرمادي", hex: "#73736C", finish: "ash" },
  { id: "deep-black", nameAr: "أسود غامق", hex: "#101112", finish: "matte" },
  { id: "rustic", nameAr: "العفني", hex: "#8B633B", finish: "rustic" },
];

const uploadedImage = (id: string) => `/objects/uploads/${id}`;
const standardThicknessOptionsMm = [18] as const;
const approvedAccessoryColors = [
  { id: "gold", nameAr: "ذهبي", hex: "#C9A54A" },
  { id: "matte-black", nameAr: "أسود مطفي", hex: "#292929" },
  { id: "silver", nameAr: "فضي", hex: "#B9BEC4" },
  { id: "bronze", nameAr: "برونزي", hex: "#9B6A43" },
] as const;

export const approvedCatalogProducts: readonly ApprovedCatalogProduct[] = [
  {
    id: "shelf-bed",
    slug: "shelf-bed",
    nameAr: "سرير سكنى بالرفوف",
    category: "beds",
    descriptionAr: "سرير عملي بلوح خلفي ورفوف مدمجة، بمقاس ثابت وتشطيب لاتيه وألوان أيادٍ واضحة.",
    basePriceJod: 220,
    standardDimensions: "200 × 120 × 110",
    woodTypeAr: "MDF مغلف",
    accessoryColors: approvedAccessoryColors,
    thicknessOptionsMm: standardThicknessOptionsMm,
    imagePaths: [
      "/assets/bed-white.webp",
      "/assets/preset-bed-headboard.webp",
      "/assets/preset-bed-frame.webp",
      uploadedImage("242c23f3-c5e7-4c31-bc20-91f600572fc6"),
      uploadedImage("9b7fe7c9-efa3-4f29-a2e1-9e3d36f922c2"),
      uploadedImage("4929ad17-8424-44cf-9649-610656336653"),
    ],
    variantImages: [
      { swatchId: "latte", accessoryColorId: null, imagePath: "/assets/bed-white.webp" },
    ],
    swatches: approvedSwatches,
    featured: true,
  },
  {
    id: "shoe-cabinet",
    slug: "shoe-cabinet",
    nameAr: "خزانة مدخل وأحذية",
    category: "shoe-cabinets",
    descriptionAr: "خزانة مدخل وأحذية بواجهة هادئة ومقاس ثابت يناسب الاستخدام اليومي.",
    basePriceJod: 130,
    standardDimensions: "90 × 35 × 100",
    woodTypeAr: "MDF مغلف",
    accessoryColors: approvedAccessoryColors,
    thicknessOptionsMm: standardThicknessOptionsMm,
    imagePaths: [
      "/assets/preset-entry-cabinet.webp",
      "/assets/preset-shoe-cabinet.webp",
      "/assets/shoe-cabinet-handles-black.webp",
      "/assets/shoe-cabinet-handles-silver.webp",
      "/assets/shoe-cabinet-handles-bronze.webp",
      uploadedImage("11e90949-b31f-4746-a7a2-d3c4d02fe18b"),
      uploadedImage("37528527-297c-42c5-8557-0331a9f3c467"),
      uploadedImage("e606dcca-f3bc-44c1-86f5-0cd0e7683240"),
      uploadedImage("8cd74519-b34b-48d8-99b5-b03fbaf2287f"),
    ],
    variantImages: [
      { swatchId: null, accessoryColorId: "gold", imagePath: "/assets/preset-entry-cabinet.webp" },
      { swatchId: null, accessoryColorId: "matte-black", imagePath: "/assets/shoe-cabinet-handles-black.webp" },
      { swatchId: null, accessoryColorId: "silver", imagePath: "/assets/shoe-cabinet-handles-silver.webp" },
      { swatchId: null, accessoryColorId: "bronze", imagePath: "/assets/shoe-cabinet-handles-bronze.webp" },
    ],
    swatches: approvedSwatches,
    featured: false,
  },
  {
    id: "display-shelves",
    slug: "display-shelves",
    nameAr: "رفوف عرض متعددة",
    category: "shelves",
    descriptionAr: "وحدة رفوف عرض عمودية متعددة الطبقات بمقاس ثابت.",
    basePriceJod: 20,
    standardDimensions: "30 × 30 × 180",
    woodTypeAr: "MDF مغلف",
    accessoryColors: approvedAccessoryColors,
    thicknessOptionsMm: standardThicknessOptionsMm,
    imagePaths: [
      "/assets/preset-display-shelf.webp",
      "/assets/preset-styled-shelf.webp",
      uploadedImage("76abe0a4-6203-4a80-8dbc-f5c303d64d43"),
      uploadedImage("3d293a63-5024-4f62-afaa-a27686af7b4f"),
      uploadedImage("9dacb975-698a-46be-a569-c0fa49696d7e"),
    ],
    variantImages: [
      { swatchId: "latte", accessoryColorId: null, imagePath: "/assets/preset-display-shelf.webp" },
    ],
    swatches: approvedSwatches,
    featured: false,
  },
  {
    id: "shelf-winter-display",
    slug: "shelf-winter-display",
    nameAr: "وحدة رفوف عرض",
    category: "shelves",
    descriptionAr: "وحدة رفوف عرض خشب لاتيه. الأبعاد المعتمدة: العرض 80 سم، الارتفاع 160 سم، العمق 25 سم.",
    basePriceJod: 75,
    standardDimensions: "80 × 25 × 160",
    woodTypeAr: "خشب لاتيه",
    accessoryColors: approvedAccessoryColors,
    thicknessOptionsMm: standardThicknessOptionsMm,
    imagePaths: ["/assets/shelf-winter-display.webp"],
    variantImages: [
      { swatchId: "latte", accessoryColorId: null, imagePath: "/assets/shelf-winter-display.webp" },
    ],
    swatches: [approvedSwatches[0]],
    featured: false,
  },
  {
    id: "three-drawer-shoe-cabinet",
    slug: "three-drawer-shoe-cabinet",
    nameAr: "خزانة أحذية ثلاثية",
    category: "shoe-cabinets",
    descriptionAr: "خزانة أحذية بواجهة عاكسة وثلاثة أبواب. خشب لاتيه 100% بسماكة 18 ملم. الأبعاد: الارتفاع 160 سم، العرض 80 سم، العمق 24 سم.",
    basePriceJod: 100,
    standardDimensions: "80 × 24 × 160",
    woodTypeAr: "خشب لاتيه 100%",
    accessoryColors: [approvedAccessoryColors[1]],
    thicknessOptionsMm: standardThicknessOptionsMm,
    imagePaths: ["/assets/three-drawer-shoe-cabinet.webp"],
    variantImages: [
      { swatchId: "latte", accessoryColorId: "matte-black", imagePath: "/assets/three-drawer-shoe-cabinet.webp" },
    ],
    swatches: [approvedSwatches[0]],
    featured: false,
  },
];

export function approvedCatalogDefaults(productId: string, slug: string) {
  const product = approvedCatalogProducts.find((entry) => entry.id === productId || entry.slug === slug);
  if (!product) return null;

  const imagePaths = product.imagePaths.filter((path) =>
    /^\/assets\/[a-zA-Z0-9_-]+\.(webp|png|jpg|jpeg)$/.test(path));
  const staticImagePaths = new Set(imagePaths);

  return {
    imagePaths,
    variantImages: product.variantImages.filter((image) => staticImagePaths.has(image.imagePath)),
    latteSwatch: product.swatches.find((swatch) => swatch.id === "latte") ?? null,
    accessoryColors: product.accessoryColors,
  };
}

const legacyDescriptionPattern = /(?:حسب\s+القياس|السعر\s+استرشادي|سعر\s+استرشادي|قابل(?:ة)?\s+للتعديل)/u;

export function normalizeApprovedDescription(productId: string, slug: string, descriptionAr: string) {
  const approvedProduct = approvedCatalogProducts.find((product) => product.id === productId || product.slug === slug);
  return approvedProduct && legacyDescriptionPattern.test(descriptionAr)
    ? approvedProduct.descriptionAr
    : descriptionAr;
}

export function normalizeApprovedAccessoryColors(
  productId: string,
  slug: string,
  currentColors: ApprovedCatalogProduct["accessoryColors"][number][],
  currentMappings: readonly ApprovedCatalogVariantImage[],
) {
  if (currentColors.length === 0) return [];
  const defaults = approvedCatalogDefaults(productId, slug);
  if (!defaults) return currentColors;

  const mappedColorIds = new Set([
    ...currentMappings,
    ...defaults.variantImages,
  ].flatMap((image) => image.accessoryColorId ? [image.accessoryColorId] : []));
  if (!mappedColorIds.size) {
    return currentColors.length ? currentColors : [...defaults.accessoryColors];
  }

  const matchingColors = currentColors.filter((color) => mappedColorIds.has(color.id));
  if (matchingColors.length) return matchingColors;

  const currentContainsCustomColor = currentColors.some((color) =>
    !approvedAccessoryColors.some((approvedColor) => approvedColor.id === color.id),
  );
  if (currentContainsCustomColor) return currentColors;

  const supportedDefaults = defaults.accessoryColors.filter((color) => mappedColorIds.has(color.id));
  return supportedDefaults.length ? [...supportedDefaults] : currentColors;
}

export function approvedDescriptionRepairs(
  existing: readonly { id: string; slug: string; nameAr: string; descriptionAr: string }[],
) {
  const existingById = new Map(existing.map((row) => [row.id, row]));
  const existingBySlug = new Map(existing.map((row) => [row.slug, row]));
  return approvedCatalogProducts.flatMap((product) => {
    const row = existingById.get(product.id) ?? existingBySlug.get(product.slug);
    if (!row) return [];
    const descriptionAr = normalizeApprovedDescription(row.id, row.slug, row.descriptionAr);
    return descriptionAr === row.descriptionAr ? [] : [{ id: row.id, slug: row.slug, nameAr: row.nameAr, descriptionAr }];
  });
}

export function approvedAccessoryRepairs(
  existing: readonly {
    id: string;
    slug: string;
    nameAr: string;
    accessoryColors: ApprovedCatalogProduct["accessoryColors"][number][];
    variantImages: readonly ApprovedCatalogVariantImage[];
  }[],
) {
  const existingById = new Map(existing.map((row) => [row.id, row]));
  const existingBySlug = new Map(existing.map((row) => [row.slug, row]));
  return approvedCatalogProducts.flatMap((product) => {
    const row = existingById.get(product.id) ?? existingBySlug.get(product.slug);
    if (!row) return [];
    const accessoryColors = normalizeApprovedAccessoryColors(
      row.id,
      row.slug,
      row.accessoryColors,
      row.variantImages,
    );
    return accessoryColors.length === row.accessoryColors.length
      && accessoryColors.every((color, index) => color.id === row.accessoryColors[index]?.id)
      ? []
      : [{ id: row.id, slug: row.slug, nameAr: row.nameAr, accessoryColors }];
  });
}

export function applyApprovedCatalogDefaults(input: {
  id: string;
  slug: string;
  imagePaths: string[];
  swatches: ApprovedCatalogSwatch[];
  accessoryColors: ApprovedCatalogProduct["accessoryColors"][number][];
  variantImages: ApprovedCatalogVariantImage[];
}) {
  const defaults = approvedCatalogDefaults(input.id, input.slug);
  if (!defaults) return input;

  const swatches = [...input.swatches];
  if (defaults.latteSwatch && !swatches.some((swatch) => swatch.id === defaults.latteSwatch?.id)) {
    swatches.unshift(defaults.latteSwatch);
  }

  return {
    ...input,
    imagePaths: [
      ...input.imagePaths,
      ...missingApprovedImagePaths(input.imagePaths, defaults.imagePaths),
    ],
    swatches,
    accessoryColors: normalizeApprovedAccessoryColors(
      input.id,
      input.slug,
      input.accessoryColors,
      input.variantImages,
    ),
    variantImages: mergeApprovedVariantImages(input.variantImages, defaults.variantImages),
  };
}

export function missingApprovedImagePaths(currentPaths: readonly string[], approvedPaths: readonly string[]) {
  const current = new Set(currentPaths);
  return approvedPaths.filter((path) => !current.has(path));
}

export function mergeApprovedVariantImages(
  current: readonly ApprovedCatalogVariantImage[],
  approved: readonly ApprovedCatalogVariantImage[],
) {
  const key = (image: ApprovedCatalogVariantImage) =>
    `${image.swatchId ?? "*"}:${image.accessoryColorId ?? "*"}`;
  const keys = new Set(current.map(key));
  const merged = [...current];
  for (const image of approved) {
    const imageKey = key(image);
    if (keys.has(imageKey)) continue;
    merged.push(image);
    keys.add(imageKey);
  }
  return merged;
}

export function partitionApprovedCatalog(
  existing: readonly { id: string; slug: string }[],
) {
  const existingIds = new Set(existing.map((product) => product.id));
  const existingSlugs = new Set(existing.map((product) => product.slug));
  const pending = [];
  const skippedProductIds = [];

  for (const product of approvedCatalogProducts) {
    if (existingIds.has(product.id) || existingSlugs.has(product.slug)) {
      skippedProductIds.push(product.id);
    } else {
      pending.push(product);
    }
  }

  return { pending, skippedProductIds };
}

export function approvedDimensionRepairs(
  existing: readonly { id: string; standardDimensions: string }[],
) {
  const existingById = new Map(existing.map((product) => [product.id, product]));
  return approvedCatalogProducts.flatMap((product) => {
    const current = existingById.get(product.id);
    if (!current || hasFixedDimensions(current.standardDimensions)) return [];
    return [{
      id: product.id,
      nameAr: product.nameAr,
      standardDimensions: product.standardDimensions,
    }];
  });
}

function hasFixedDimensions(value: string): boolean {
  const match = /^\s*(\d{1,4}(?:\.\d{1,2})?)\s*[×x]\s*(\d{1,4}(?:\.\d{1,2})?)\s*[×x]\s*(\d{1,4}(?:\.\d{1,2})?)\s*(?:سم)?\s*$/i.exec(value);
  return Boolean(match && match.slice(1).every((part) => Number(part) >= 1 && Number(part) <= 2000));
}
