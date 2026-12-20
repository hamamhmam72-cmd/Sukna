import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCycleArchiveCsv,
  cycleSnapshotToken,
  formatDisplayOrderCode,
  getAmmanMonthRange,
  parseDisplayOrderCode,
  storeReportBeforeCycleCommit,
} from "./order-cycle-utils.mjs";

function sampleOrder(overrides = {}) {
  return {
    id: "internal-order-id",
    displayNumber: 1,
    createdAt: new Date("2026-06-10T12:00:00.000Z"),
    updatedAt: new Date("2026-06-10T12:00:00.000Z"),
    stage: "received",
    grandTotalJod: "200.00",
    fullName: "عميل اختباري",
    phone: "962790000000",
    paymentMethod: "cash",
    cliqReference: null,
    notes: null,
    roomDimensions: { lengthCm: 320, widthCm: 280, heightCm: 250 },
    roomPhotoPath: "/objects/uploads/legacy-room-photo",
    items: [{
      productNameAr: "سرير",
      colorNameAr: "أبيض",
      handleColorNameAr: "ذهبي",
      handleColorHex: "#C9A54A",
      dimensions: { lengthCm: 200, widthCm: 160, heightCm: 90 },
      roomDimensions: { lengthCm: 320, widthCm: 280, heightCm: 250 },
      roomPhotoPath: "/objects/uploads/legacy-room-item-photo",
      quantity: 1,
      priceJod: "200.00",
      woodTypeAr: "MDF",
      thicknessMm: 18,
    }],
    ...overrides,
  };
}

test("display order codes are sequential and legacy IDs remain available internally", () => {
  assert.equal(formatDisplayOrderCode(1, "SK-INTERNAL"), "SK1");
  assert.equal(formatDisplayOrderCode(42, "SK-INTERNAL"), "SK42");
  assert.equal(formatDisplayOrderCode(null, "SK-INTERNAL"), "SK-INTERNAL");
  assert.equal(parseDisplayOrderCode("sk1"), 1);
  assert.equal(parseDisplayOrderCode("SK123"), 123);
  assert.equal(parseDisplayOrderCode("SK01"), null);
  assert.equal(parseDisplayOrderCode("SK-ABC"), null);
});

test("Amman calendar month range follows local month boundaries", () => {
  const { start, end } = getAmmanMonthRange(new Date("2026-06-15T12:00:00.000Z"));
  const localDate = (date) => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Amman",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(date);

  assert.equal(localDate(start), "2026-06-01, 00");
  assert.equal(localDate(end), "2026-07-01, 00");
  assert.ok(start < new Date("2026-06-15T12:00:00.000Z"));
  assert.ok(end > new Date("2026-06-15T12:00:00.000Z"));
});

test("archive CSV quotes fields and neutralizes spreadsheet formulas", () => {
  const csv = buildCycleArchiveCsv([sampleOrder({
    fullName: "=HYPERLINK(\"https://example.invalid\")",
    notes: "  +SUM(1,1)",
    cliqReference: "@command",
  })], {
    cycleStartedAt: "2026-06-01T00:00:00.000Z",
    archivedAt: "2026-06-30T21:00:00.000Z",
    cycle: {
      orderCount: 1,
      grossTotalJod: 200,
      deliveredCount: 0,
      pendingCount: 1,
      stageCounts: [{ stage: "received", count: 1 }],
    },
    month: {
      startAt: "2026-05-31T21:00:00.000Z",
      endAt: "2026-06-30T21:00:00.000Z",
      orderCount: 2,
      totalJod: 300,
    },
  });
  assert.match(csv, /"SK1"/);
  assert.match(csv, /"عدد طلبات الدورة","1"/);
  assert.match(csv, /"عدد طلبات الشهر","2"/);
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/example\.invalid""\)"/);
  assert.match(csv, /"'  \+SUM\(1,1\)"/);
  assert.match(csv, /"'@command"/);
  assert.match(csv, /"القطع والأبعاد"/);
  assert.match(csv, /""accessoryColor"":""ذهبي""/);
  assert.match(csv, /"قياسات الغرفة السابقة"/);
  assert.match(csv, /""legacyRoomDimensionsCm"":\{""lengthCm"":320,""widthCm"":280,""heightCm"":250\}/);
  assert.match(csv, /"\/objects\/uploads\/legacy-room-photo"/);
});

test("archive preview token is stable for the same snapshot and changes after an order update", () => {
  const first = sampleOrder();
  assert.equal(cycleSnapshotToken([first]), cycleSnapshotToken([first]));
  assert.equal(
    cycleSnapshotToken([first, sampleOrder({ id: "second", displayNumber: 2 })]),
    cycleSnapshotToken([sampleOrder({ id: "second", displayNumber: 2 }), first]),
  );
  assert.notEqual(cycleSnapshotToken([first]), cycleSnapshotToken([sampleOrder({ stage: "design" })]));
});

test("cycle reset is skipped and the private report is cleaned up when storage fails", async () => {
  const calls = [];
  await assert.rejects(storeReportBeforeCycleCommit({
    storeReport: async () => {
      calls.push("store");
      throw new Error("storage unavailable");
    },
    commitCycle: async () => {
      calls.push("commit");
      return { ok: true };
    },
    discardReport: async () => calls.push("discard"),
  }), /storage unavailable/);
  assert.deepEqual(calls, ["store", "discard"]);
});

test("uncommitted reports are removed after a conflict, but retained after a successful reset", async () => {
  const failedCalls = [];
  await assert.rejects(storeReportBeforeCycleCommit({
    storeReport: async () => failedCalls.push("store"),
    commitCycle: async () => {
      failedCalls.push("commit");
      throw new Error("snapshot changed");
    },
    discardReport: async () => failedCalls.push("discard"),
  }), /snapshot changed/);
  assert.deepEqual(failedCalls, ["store", "commit", "discard"]);

  const successfulCalls = [];
  const result = await storeReportBeforeCycleCommit({
    storeReport: async () => successfulCalls.push("store"),
    commitCycle: async () => {
      successfulCalls.push("commit");
      return { nextCycleId: "next-cycle" };
    },
    discardReport: async () => successfulCalls.push("discard"),
  });
  assert.deepEqual(result, { nextCycleId: "next-cycle" });
  assert.deepEqual(successfulCalls, ["store", "commit"]);
});
