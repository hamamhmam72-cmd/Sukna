import type { ProductCategory } from '@workspace/api-client-react';

export type Finish = { id: string; nameAr: string; hex: string; grain: 'wood' | 'flat' | 'stripe'; roughness: number };
export type ShowroomDimensions = { lengthCm: number; widthCm: number; heightCm: number };

const SHOWROOM_PREFERENCES_KEY = 'sukna-showroom-preferences';
type StoredShowroomPreferences = {
  finishHex?: string;
  dimensionsByProduct?: Record<string, ShowroomDimensions>;
};

function validDimensions(value: unknown): value is ShowroomDimensions {
  if (!value || typeof value !== 'object') return false;
  const dimensions = value as Record<string, unknown>;
  return ['lengthCm', 'widthCm', 'heightCm'].every((key) =>
    typeof dimensions[key] === 'number' && Number.isFinite(dimensions[key]) &&
    (dimensions[key] as number) >= 1 && (dimensions[key] as number) <= 2000
  );
}

function readStoredShowroomPreferences(): StoredShowroomPreferences {
  try {
    if (typeof window === 'undefined') return {};
    const stored = JSON.parse(window.localStorage.getItem(SHOWROOM_PREFERENCES_KEY) || '{}') as Record<string, unknown>;
    const finishHex = typeof stored.finishHex === 'string' && /^#[0-9a-f]{6}$/i.test(stored.finishHex)
      ? stored.finishHex
      : undefined;
    const dimensionsByProduct: Record<string, ShowroomDimensions> = {};
    if (stored.dimensionsByProduct && typeof stored.dimensionsByProduct === 'object') {
      for (const [productId, dimensions] of Object.entries(stored.dimensionsByProduct)) {
        if (validDimensions(dimensions)) dimensionsByProduct[productId] = dimensions;
      }
    }
    return { finishHex, dimensionsByProduct };
  } catch {
    return {};
  }
}

export function readShowroomPreferences(productId?: string): StoredShowroomPreferences & { dimensions?: ShowroomDimensions } {
  const stored = readStoredShowroomPreferences();
  return {
    finishHex: stored.finishHex,
    dimensions: productId ? stored.dimensionsByProduct?.[productId] : undefined,
  };
}

function saveShowroomPreferences(preferences: StoredShowroomPreferences): boolean {
  try {
    if (typeof window === 'undefined') return false;
    window.localStorage.setItem(SHOWROOM_PREFERENCES_KEY, JSON.stringify(preferences));
    return true;
  } catch {
    // Browser storage can be disabled or full; the showroom remains usable for this visit.
    return false;
  }
}

export function saveShowroomFinish(hex: string) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  const stored = readStoredShowroomPreferences();
  saveShowroomPreferences({ ...stored, finishHex: hex });
}

export function saveShowroomDimensions(productId: string, dimensions: ShowroomDimensions) {
  if (!productId || !validDimensions(dimensions)) return false;
  const stored = readStoredShowroomPreferences();
  return saveShowroomPreferences({
    ...stored,
    dimensionsByProduct: { ...stored.dimensionsByProduct, [productId]: dimensions },
  });
}

// Matches the Sukna wood/finish reference board (public/assets/wood-swatches.png)
export const FINISHES: Finish[] = [
  { id: 'burnt-brown', nameAr: 'البني المحروق', hex: '#3B281C', grain: 'wood', roughness: 0.55 },
  { id: 'black', nameAr: 'الأسود', hex: '#191919', grain: 'wood', roughness: 0.5 },
  { id: 'white', nameAr: 'الأبيض', hex: '#F4F2EC', grain: 'flat', roughness: 0.42 },
  { id: 'sukni', nameAr: 'السكني', hex: '#999183', grain: 'wood', roughness: 0.6 },
  { id: 'beige', nameAr: 'البيج', hex: '#CBC0AC', grain: 'wood', roughness: 0.6 },
  { id: 'honey-walnut', nameAr: 'العسلي الجوزي', hex: '#784420', grain: 'wood', roughness: 0.45 },
  { id: 'natural', nameAr: 'الخشابي', hex: '#BB9364', grain: 'wood', roughness: 0.6 },
  { id: 'rustic', nameAr: 'العفني', hex: '#8B633B', grain: 'wood', roughness: 0.7 },
  { id: 'off-white', nameAr: 'أوف وايت كريمي', hex: '#E8DFCE', grain: 'flat', roughness: 0.55 },
  { id: 'greige', nameAr: 'بيج رمادي دافئ (جريج)', hex: '#AA9B84', grain: 'flat', roughness: 0.6 },
  { id: 'mid-grey', nameAr: 'رمادي متوسط', hex: '#777771', grain: 'flat', roughness: 0.6 },
  { id: 'taupe', nameAr: 'رمادي بني غامق (تاوب)', hex: '#62594F', grain: 'flat', roughness: 0.6 },
  { id: 'striped-grey', nameAr: 'المخطط الرمادي', hex: '#73736C', grain: 'stripe', roughness: 0.65 },
  { id: 'deep-black', nameAr: 'أسود غامق', hex: '#101112', grain: 'flat', roughness: 0.5 },
];

export const findFinish = (hex?: string) =>
  FINISHES.find((f) => f.hex.toLowerCase() === hex?.toLowerCase()) ??
  (hex && /^#[0-9a-f]{6}$/i.test(hex) ? { id: 'custom', nameAr: 'لون مخصص', hex, grain: 'wood' as const, roughness: 0.55 } : FINISHES[2]);

export type Zone = 'home' | ProductCategory;

export const ZONES: { id: Zone; label: string; cam: [number, number, number]; target: [number, number, number] }[] = [
  { id: 'home', label: 'الرئيسية', cam: [2.55, 1.68, 3.15], target: [-0.25, 1.0, 0.25] },
  { id: 'beds', label: 'التخوت', cam: [0.45, 1.68, 1.65], target: [-1.55, 1.05, -1.35] },
  { id: 'bedroom-sets', label: 'غرف النوم', cam: [1.9, 1.68, 2.2], target: [-1.15, 1.05, -1.3] },
  { id: 'desks', label: 'المكاتب', cam: [0.95, 1.68, 0.55], target: [2.3, 1.05, -1.25] },
  { id: 'wardrobes', label: 'خزائن الملابس', cam: [-0.65, 1.68, 1.45], target: [-3.05, 1.25, 0.9] },
  { id: 'shoe-cabinets', label: 'خزائن الأحذية', cam: [1.2, 1.68, 2.25], target: [3.0, 1.0, 1.45] },
  { id: 'shelves', label: 'رفوف العرض', cam: [-0.55, 1.68, 1.5], target: [-2.55, 1.0, -0.7] },
];

// Room bounds (camera never leaves): x [-3.6,3.6], z [-2.6,3.6], y [0.4,2.6]
export const ROOM = { w: 7.6, d: 6.6, h: 2.9, cx: 0, cz: 0.5 };
