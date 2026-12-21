export type FinishSurfaceType = "wood-grain" | "solid" | "striped-wood-grain";

export type SuggestedFinish = {
  id: string;
  nameAr: string;
  hex: string;
  surfaceType: FinishSurfaceType;
  image?: string;
};

export const SUGGESTED_FINISHES = [
  { id: "burnt-brown", nameAr: "البني المحروق", hex: "#3B2418", surfaceType: "wood-grain", image: "/assets/finishes/burnt-brown.jpg" },
  { id: "black", nameAr: "الأسود", hex: "#1C1C1C", surfaceType: "wood-grain", image: "/assets/finishes/black.jpg" },
  { id: "white", nameAr: "الأبيض", hex: "#F8F8F6", surfaceType: "solid", image: "/assets/finishes/white.jpg" },
  { id: "sakni", nameAr: "السكني", hex: "#A89F94", surfaceType: "wood-grain", image: "/assets/finishes/sakni.jpg" },
  { id: "beige", nameAr: "البيج", hex: "#BDB5AA", surfaceType: "wood-grain", image: "/assets/finishes/beige.jpg" },
  { id: "walnut-honey", nameAr: "العسلي الجوزي", hex: "#8B3A14", surfaceType: "wood-grain", image: "/assets/finishes/walnut-honey.jpg" },
  { id: "wooden", nameAr: "الخشابي", hex: "#C2A47E", surfaceType: "wood-grain", image: "/assets/finishes/wooden.jpg" },
  { id: "rustic", nameAr: "العفني", hex: "#6B4A2B", surfaceType: "wood-grain", image: "/assets/finishes/rustic.jpg" },
  { id: "off-white-cream", nameAr: "أوف وايت كريمي", hex: "#EFE6D8", surfaceType: "solid", image: "/assets/finishes/off-white-cream.jpg" },
  { id: "greige", nameAr: "بيج رمادي دافئ (جريج)", hex: "#B7A78F", surfaceType: "solid", image: "/assets/finishes/greige.jpg" },
  { id: "medium-grey", nameAr: "رمادي متوسط", hex: "#7C7F84", surfaceType: "solid", image: "/assets/finishes/medium-grey.jpg" },
  { id: "taupe", nameAr: "رمادي بني غامق (تاوب)", hex: "#6E6258", surfaceType: "solid", image: "/assets/finishes/taupe.jpg" },
  { id: "grey-striped", nameAr: "المخطط الرمادي", hex: "#6F6F6B", surfaceType: "striped-wood-grain", image: "/assets/finishes/grey-striped.jpg" },
  { id: "deep-black", nameAr: "أسود غامق", hex: "#0E0E0E", surfaceType: "solid", image: "/assets/finishes/deep-black.jpg" },
] as const satisfies readonly SuggestedFinish[];

export type SuggestedFinishId = (typeof SUGGESTED_FINISHES)[number]["id"];

const FINISH_BY_ID = new Map<string, SuggestedFinish>(
  SUGGESTED_FINISHES.map((finish) => [finish.id, finish]),
);

const CATEGORY_DEFAULTS: Record<string, readonly SuggestedFinishId[]> = {
  beds: ["burnt-brown", "black", "white", "beige", "off-white-cream", "walnut-honey"],
  desks: ["black", "white", "wooden", "walnut-honey", "sakni", "greige"],
  "bedroom-sets": ["burnt-brown", "black", "white", "sakni", "beige", "walnut-honey"],
  wardrobes: ["white", "black", "beige", "greige", "medium-grey", "deep-black"],
  "shoe-cabinets": ["white", "black", "off-white-cream", "medium-grey", "deep-black"],
  shelves: ["wooden", "rustic", "walnut-honey", "greige"],
};

export function getSuggestedFinish(id: string | null | undefined): SuggestedFinish | undefined {
  return id ? FINISH_BY_ID.get(id) : undefined;
}

export function isSuggestedFinishId(id: unknown): id is SuggestedFinishId {
  return typeof id === "string" && FINISH_BY_ID.has(id);
}

export function isValidSuggestedFinishIds(value: unknown): value is SuggestedFinishId[] {
  return Array.isArray(value)
    && value.length <= SUGGESTED_FINISHES.length
    && value.every(isSuggestedFinishId)
    && new Set(value).size === value.length;
}

export function getDefaultSuggestedFinishIds(category: string): SuggestedFinishId[] {
  return [...(CATEGORY_DEFAULTS[category] ?? CATEGORY_DEFAULTS.beds)];
}

export function resolveSuggestedFinishIds(category: string, configured: unknown): SuggestedFinishId[] {
  if (configured === null || configured === undefined) return getDefaultSuggestedFinishIds(category);
  if (!Array.isArray(configured)) return [];
  return [...new Set(configured.filter(isSuggestedFinishId))];
}

export function getSuggestedFinishes(category: string, configured: unknown): SuggestedFinish[] {
  return resolveSuggestedFinishIds(category, configured)
    .map((id) => getSuggestedFinish(id))
    .filter((finish): finish is SuggestedFinish => Boolean(finish));
}
