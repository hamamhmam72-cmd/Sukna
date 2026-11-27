export type Finish = { id: string; nameAr: string; hex: string };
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

export const FINISHES: Finish[] = [
  { id: 'burnt-brown', nameAr: 'البني المحروق', hex: '#3B281C' },
  { id: 'black', nameAr: 'الأسود', hex: '#191919' },
  { id: 'white', nameAr: 'الأبيض', hex: '#F4F2EC' },
  { id: 'sukni', nameAr: 'السكني', hex: '#999183' },
  { id: 'beige', nameAr: 'البيج', hex: '#CBC0AC' },
  { id: 'honey-walnut', nameAr: 'العسلي الجوزي', hex: '#784420' },
  { id: 'natural', nameAr: 'الخشابي', hex: '#BB9364' },
  { id: 'rustic', nameAr: 'العفني', hex: '#8B633B' },
  { id: 'off-white', nameAr: 'أوف وايت كريمي', hex: '#E8DFCE' },
  { id: 'greige', nameAr: 'بيج رمادي دافئ (جريج)', hex: '#AA9B84' },
  { id: 'mid-grey', nameAr: 'رمادي متوسط', hex: '#777771' },
  { id: 'taupe', nameAr: 'رمادي بني غامق (تاوب)', hex: '#62594F' },
  { id: 'striped-grey', nameAr: 'المخطط الرمادي', hex: '#73736C' },
  { id: 'deep-black', nameAr: 'أسود غامق', hex: '#101112' },
];

export const findFinish = (hex?: string) =>
  FINISHES.find((f) => f.hex.toLowerCase() === hex?.toLowerCase()) ??
  (hex && /^#[0-9a-f]{6}$/i.test(hex) ? { id: 'custom', nameAr: 'لون مخصص', hex } : FINISHES[2]);
