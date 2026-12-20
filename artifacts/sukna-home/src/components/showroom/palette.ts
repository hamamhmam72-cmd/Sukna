export type Finish = { id: string; nameAr: string; hex: string };

const SHOWROOM_PREFERENCES_KEY = 'sukna-showroom-preferences';

function readStoredShowroomPreferences(): { finishHex?: string } {
  try {
    if (typeof window === 'undefined') return {};
    const stored = JSON.parse(window.localStorage.getItem(SHOWROOM_PREFERENCES_KEY) || '{}') as Record<string, unknown>;
    const finishHex = typeof stored.finishHex === 'string' && /^#[0-9a-f]{6}$/i.test(stored.finishHex)
      ? stored.finishHex
      : undefined;
    if (stored.dimensionsByProduct) {
      window.localStorage.setItem(SHOWROOM_PREFERENCES_KEY, JSON.stringify({ ...(finishHex ? { finishHex } : {}) }));
    }
    return { finishHex };
  } catch {
    return {};
  }
}

export function readShowroomPreferences(): { finishHex?: string } {
  const stored = readStoredShowroomPreferences();
  return stored.finishHex ? { finishHex: stored.finishHex } : {};
}

function saveShowroomPreferences(preferences: { finishHex?: string }): boolean {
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

export const FINISHES: Finish[] = [
  { id: 'latte', nameAr: 'لاتيه', hex: '#C9B59A' },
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
  (hex && /^#[0-9a-f]{6}$/i.test(hex) ? { id: 'custom', nameAr: 'لون مخصص', hex } : FINISHES[0]);
