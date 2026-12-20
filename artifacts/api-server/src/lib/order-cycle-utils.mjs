import { createHash } from "node:crypto";

const AMMAN_TIME_ZONE = "Asia/Amman";

export function formatDisplayOrderCode(displayNumber, legacyId) {
  return Number.isSafeInteger(displayNumber) && Number(displayNumber) > 0
    ? `SK${displayNumber}`
    : legacyId;
}

export function parseDisplayOrderCode(value) {
  const match = /^SK([1-9]\d{0,8})$/i.exec(value.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function ammanParts(date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: AMMAN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function ammanMidnightUtc(year, month) {
  const approximateUtc = Date.UTC(year, month - 1, 1);
  const local = ammanParts(new Date(approximateUtc));
  const localAsUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  return new Date(approximateUtc - (localAsUtc - approximateUtc));
}

export function getAmmanMonthRange(now = new Date()) {
  const { year, month } = ammanParts(now);
  const nextMonth = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  return {
    start: ammanMidnightUtc(year, month),
    end: ammanMidnightUtc(nextMonth.year, nextMonth.month),
  };
}

export function cycleSnapshotToken(orders) {
  const canonical = [...orders]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((order) => [
      order.id,
      order.updatedAt.toISOString(),
      order.stage,
      order.grandTotalJod,
      order.items.length,
    ].join("|"))
    .join("\n");
  return createHash("sha256").update(canonical).digest("hex");
}

export async function storeReportBeforeCycleCommit({ storeReport, commitCycle, discardReport }) {
  let committed = false;
  try {
    await storeReport();
    const result = await commitCycle();
    if (result == null) throw new Error("cycle archive was not committed");
    committed = true;
    return result;
  } catch (error) {
    if (!committed) {
      try {
        await discardReport();
      } catch {
        // A private unreferenced file is safer than masking the archive failure.
      }
    }
    throw error;
  }
}

function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function buildCycleArchiveCsv(orders, reportSummary) {
  const rows = [
    ...(reportSummary ? [
      ["ملخص التقرير", "القيمة"],
      ["بداية الدورة", reportSummary.cycleStartedAt],
      ["تاريخ الأرشفة", reportSummary.archivedAt],
      ["عدد طلبات الدورة", reportSummary.cycle.orderCount],
      ["إجمالي الدورة د.أ", reportSummary.cycle.grossTotalJod],
      ["الطلبات المسلّمة", reportSummary.cycle.deliveredCount],
      ["الطلبات غير المسلّمة", reportSummary.cycle.pendingCount],
      ...reportSummary.cycle.stageCounts.map(({ stage, count }) => [`طلبات مرحلة ${stage}`, count]),
      ["بداية الشهر حسب توقيت عمّان", reportSummary.month.startAt],
      ["نهاية الشهر حسب توقيت عمّان", reportSummary.month.endAt],
      ["عدد طلبات الشهر", reportSummary.month.orderCount],
      ["إجمالي الشهر د.أ", reportSummary.month.totalJod],
      [],
    ] : []),
    ["رقم الطلب", "تاريخ الطلب", "اسم العميل", "الهاتف", "الدفع", "المرحلة", "الإجمالي د.أ", "القطع والأبعاد", "مرجع كليك", "ملاحظات", "قياسات الغرفة السابقة", "مسار صورة الغرفة السابقة"],
    ...orders.map((order) => [
      formatDisplayOrderCode(order.displayNumber, order.id),
      order.createdAt.toISOString(),
      order.fullName,
      order.phone,
      order.paymentMethod === "cliq" ? "كليك" : "كاش عند الاستلام",
      order.stage,
      order.grandTotalJod,
      JSON.stringify(order.items.map((item) => ({
        name: item.productNameAr,
        finish: item.colorNameAr,
        accessoryColor: item.handleColorNameAr ?? null,
        accessoryColorHex: item.handleColorHex ?? null,
        dimensionsCm: item.dimensions,
        legacyRoomDimensionsCm: item.roomDimensions ?? null,
        legacyRoomPhotoPath: item.roomPhotoPath ?? null,
        quantity: item.quantity,
        unitPriceJod: item.priceJod,
        wood: item.woodTypeAr,
        thicknessMm: item.thicknessMm,
      }))),
      order.cliqReference ?? "",
      order.notes ?? "",
      JSON.stringify(order.roomDimensions ?? null),
      order.roomPhotoPath ?? "",
    ]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}
