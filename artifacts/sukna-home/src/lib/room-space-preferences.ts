import type { DimensionsCm } from "@/components/dimension-tools";
import { isSafeRoomThumbnail } from "./room-photo.ts";

export type SavedProductSpaceTest = {
  roomDimensions: DimensionsCm;
  roomPhotoPath: string | null;
  roomPhotoThumbnail: string | null;
};

const STORAGE_KEY = "sukna-product-space-tests";
const MAX_PRODUCT_TESTS = 12;
const isDimensions = (value: unknown): value is DimensionsCm => {
  if (!value || typeof value !== "object") return false;
  const dims = value as Partial<DimensionsCm>;
  return [dims.lengthCm, dims.widthCm, dims.heightCm].every(
    (size) => typeof size === "number" && Number.isFinite(size) && size >= 1 && size <= 5000,
  );
};
const isObjectPath = (value: unknown): value is string =>
  typeof value === "string" && /^\/objects\/uploads\/[0-9a-f-]{36}$/i.test(value);

function readAll(): Record<string, SavedProductSpaceTest> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).flatMap(([productId, raw]) => {
      if (!productId || productId.length > 120 || !raw || typeof raw !== "object") return [];
      const value = raw as Partial<SavedProductSpaceTest>;
      if (!isDimensions(value.roomDimensions)) return [];
      return [[productId, {
        roomDimensions: value.roomDimensions,
        roomPhotoPath: isObjectPath(value.roomPhotoPath) ? value.roomPhotoPath : null,
        roomPhotoThumbnail: isSafeRoomThumbnail(value.roomPhotoThumbnail) ? value.roomPhotoThumbnail : null,
      }]];
    }));
  } catch {
    return {};
  }
}

export function readProductSpaceTest(productId: string): SavedProductSpaceTest | null {
  return readAll()[productId] ?? null;
}

export function saveProductSpaceTest(productId: string, value: SavedProductSpaceTest): boolean {
  if (!productId || productId.length > 120 || !isDimensions(value.roomDimensions)) return false;
  try {
    const next = readAll();
    next[productId] = {
      roomDimensions: value.roomDimensions,
      roomPhotoPath: isObjectPath(value.roomPhotoPath) ? value.roomPhotoPath : null,
      roomPhotoThumbnail: isSafeRoomThumbnail(value.roomPhotoThumbnail) ? value.roomPhotoThumbnail : null,
    };
    const entries = Object.entries(next).slice(-MAX_PRODUCT_TESTS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    return true;
  } catch {
    return false;
  }
}

export function clearProductSpaceThumbnails(): void {
  try {
    const next = readAll();
    for (const value of Object.values(next)) value.roomPhotoThumbnail = null;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // A failed local cleanup must not block the saved order.
  }
}
