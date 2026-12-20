export function formatDisplayOrderCode(displayNumber: number | null | undefined, legacyId: string): string;
export function parseDisplayOrderCode(value: string): number | null;
export function getAmmanMonthRange(now?: Date): { start: Date; end: Date };

export type CycleSnapshotOrder = {
  id: string;
  displayNumber: number | null;
  createdAt: Date;
  updatedAt: Date;
  stage: string;
  grandTotalJod: string;
  fullName: string;
  phone: string;
  paymentMethod: string;
  cliqReference: string | null;
  notes: string | null;
  roomDimensions: { lengthCm: number; widthCm: number; heightCm: number } | null;
  roomPhotoPath: string | null;
  items: Array<{
    productNameAr: string;
    colorNameAr: string;
    handleColorNameAr: string | null;
    handleColorHex: string | null;
    dimensions: { lengthCm: number; widthCm: number; heightCm: number };
    roomDimensions: { lengthCm: number; widthCm: number; heightCm: number } | null;
    roomPhotoPath: string | null;
    quantity: number;
    priceJod: string;
    woodTypeAr: string;
    thicknessMm: number | null;
  }>;
};

export function cycleSnapshotToken(orders: CycleSnapshotOrder[]): string;
export function storeReportBeforeCycleCommit<T>(options: {
  storeReport: () => Promise<void>;
  commitCycle: () => Promise<T | null | undefined>;
  discardReport: () => Promise<void>;
}): Promise<T>;
export function buildCycleArchiveCsv(orders: CycleSnapshotOrder[], reportSummary?: {
  cycleStartedAt: string;
  archivedAt: string;
  cycle: {
    orderCount: number;
    grossTotalJod: number;
    deliveredCount: number;
    pendingCount: number;
    stageCounts: Array<{ stage: string; count: number }>;
  };
  month: {
    startAt: string;
    endAt: string;
    orderCount: number;
    totalJod: number;
  };
}): string;
