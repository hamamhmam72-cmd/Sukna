import { useId, useState } from "react";

export type DimensionsCm = {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
};

const dimensionFields: { key: keyof DimensionsCm; label: string }[] = [
  { key: "lengthCm", label: "الطول" },
  { key: "widthCm", label: "العرض" },
  { key: "heightCm", label: "الارتفاع" },
];

export function isValidDimensionsCm(
  dimensions: DimensionsCm,
  maxCm = 2000,
  heightMaxCm = maxCm,
): boolean {
  return dimensionFields.every(({ key }) => {
    const value = dimensions[key];
    const max = key === "heightCm" ? heightMaxCm : maxCm;
    return Number.isFinite(value) && value >= 1 && value <= max;
  });
}

export function DimensionFields({
  value,
  onChange,
  idPrefix,
  maxCm = 2000,
  heightMaxCm = maxCm,
}: {
  value: DimensionsCm;
  onChange: (next: DimensionsCm) => void;
  idPrefix: string;
  maxCm?: number;
  heightMaxCm?: number;
}) {
  const [unit, setUnit] = useState<"cm" | "m">("cm");
  const unitName = unit === "cm" ? "سم" : "م";

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold">الأبعاد</p>
        <div role="group" aria-label="وحدة القياس" className="inline-flex rounded-full border border-[#cdbfa8] p-1">
          {(["cm", "m"] as const).map((nextUnit) => (
            <button
              key={nextUnit}
              type="button"
              aria-pressed={unit === nextUnit}
              onClick={() => setUnit(nextUnit)}
              className={`min-w-14 rounded-full px-3 py-1.5 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7864a] ${unit === nextUnit ? "bg-[#203b5e] text-white" : "text-[#203b5e]"}`}
            >
              {nextUnit === "cm" ? "سم" : "متر"}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {dimensionFields.map(({ key, label }) => {
          const maxCmForField = key === "heightCm" ? heightMaxCm : maxCm;
          const rawValue = value[key];
          const displayValue = Number.isFinite(rawValue)
            ? unit === "cm"
              ? String(rawValue)
              : String(Number((rawValue / 100).toFixed(2)))
            : "";
          const id = `${idPrefix}-${key}`;
          const fieldValid = Number.isFinite(rawValue) && rawValue >= 1 && rawValue <= maxCmForField;
          const minimum = unit === "cm" ? 1 : 0.01;
          const maximum = unit === "cm" ? maxCmForField : maxCmForField / 100;

          return (
            <label key={key} htmlFor={id} className="text-xs text-[#74695a]">
              {label} ({unitName})
              <input
                id={id}
                type="number"
                min={minimum}
                max={maximum}
                step={unit === "cm" ? 1 : 0.01}
                inputMode="decimal"
                value={displayValue}
                aria-invalid={!fieldValid}
                aria-describedby={!fieldValid ? `${id}-error` : undefined}
                onChange={(event) => {
                  const raw = event.currentTarget.value;
                  if (raw.trim() === "") {
                    onChange({ ...value, [key]: Number.NaN });
                    return;
                  }
                  const parsed = Number(raw);
                  if (!Number.isFinite(parsed)) return;
                  const valueCm = Math.round(parsed * (unit === "m" ? 100 : 1));
                  onChange({ ...value, [key]: valueCm });
                }}
                className={`mt-1 h-11 w-full rounded-lg border ${fieldValid ? "border-[#d8cdbb]" : "border-[#a53932]"} bg-[#fffdf8] px-3 text-base text-[#203b5e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#b7864a]`}
              />
              {!fieldValid && <span id={`${id}-error`} role="alert" className="mt-1 block text-[11px] leading-5 text-[#a53932]">أدخل قيمة بين {minimum} و{maximum} {unitName}.</span>}
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function RoomSpacePreview({
  room,
  item,
  itemName = "قطعة الأثاث",
}: {
  room: DimensionsCm;
  item: DimensionsCm;
  itemName?: string;
}) {
  const clipId = useId().replace(/:/g, "");
  const roomLength = Number.isFinite(room.lengthCm) && room.lengthCm > 0 ? room.lengthCm : 1;
  const roomWidth = Number.isFinite(room.widthCm) && room.widthCm > 0 ? room.widthCm : 1;
  const roomHeight = Number.isFinite(room.heightCm) && room.heightCm > 0 ? room.heightCm : 1;
  const itemLength = Number.isFinite(item.lengthCm) && item.lengthCm > 0 ? item.lengthCm : 1;
  const itemWidth = Number.isFinite(item.widthCm) && item.widthCm > 0 ? item.widthCm : 1;
  const itemHeight = Number.isFinite(item.heightCm) && item.heightCm > 0 ? item.heightCm : 1;
  const scale = Math.min(300 / roomLength, 174 / roomWidth);
  const roomPixelWidth = roomLength * scale;
  const roomPixelHeight = roomWidth * scale;
  const roomX = (360 - roomPixelWidth) / 2;
  const roomY = (214 - roomPixelHeight) / 2 + 8;
  const itemPixelWidth = itemLength * scale;
  const itemPixelHeight = itemWidth * scale;
  const itemX = roomX + (roomPixelWidth - itemPixelWidth) / 2;
  const itemY = roomY + (roomPixelHeight - itemPixelHeight) / 2;
  const fits = itemLength <= roomLength && itemWidth <= roomWidth && itemHeight <= roomHeight;
  const valuesValid = [room.lengthCm, room.widthCm, room.heightCm, item.lengthCm, item.widthCm, item.heightCm]
    .every((value) => Number.isFinite(value) && value > 0);

  return (
    <div className="rounded-2xl border border-[#b6a68f] bg-[#f8f4eb]/70 p-3">
      <svg
        viewBox="0 0 360 238"
        role="img"
        aria-label={`معاينة مساحة ${roomLength} في ${roomWidth} سم مع ${itemName} بأبعاد ${itemLength} في ${itemWidth} سم`}
        className="mx-auto block max-h-60 w-full"
      >
        <title>معاينة تقريبية للمساحة والأثاث</title>
        <desc>يتغير حجم المستطيل الذهبي مباشرة مع أبعاد القطعة والغرفة.</desc>
        <defs>
          <clipPath id={clipId}>
            <rect x={roomX} y={roomY} width={roomPixelWidth} height={roomPixelHeight} rx="8" />
          </clipPath>
        </defs>
        <rect x={roomX} y={roomY} width={roomPixelWidth} height={roomPixelHeight} rx="8" fill="#fffdf8" stroke="#203b5e" strokeWidth="3" />
        <text x="180" y="15" textAnchor="middle" fontSize="12" fill="#5e594f" direction="ltr" unicodeBidi="bidi-override">
          {roomLength} × {roomWidth} سم
        </text>
        <g clipPath={`url(#${clipId})`}>
          <rect
            x={itemX}
            y={itemY}
            width={itemPixelWidth}
            height={itemPixelHeight}
            rx="7"
            fill={fits ? "#d7b783" : "#d99184"}
            fillOpacity=".86"
            stroke={fits ? "#9a6b36" : "#a53932"}
            strokeWidth="2"
          />
          {fits && itemPixelWidth > 56 && itemPixelHeight > 30 && (
            <text x={itemX + itemPixelWidth / 2} y={itemY + itemPixelHeight / 2} textAnchor="middle" dominantBaseline="middle" fontSize="11" fill="#203b5e" direction="ltr" unicodeBidi="bidi-override">
              {itemLength} × {itemWidth}
            </text>
          )}
        </g>
        <text x="180" y="232" textAnchor="middle" fontSize="11" fill="#5e594f">
          الارتفاع: {roomHeight} سم · ارتفاع القطعة: {itemHeight} سم
        </text>
      </svg>
      <p role="status" className={`mt-2 text-xs leading-6 ${valuesValid && fits ? "text-[#416247]" : "text-[#8e362f]"}`}>
        {!valuesValid
          ? "أدخل قياسات صحيحة لعرض المعاينة."
          : fits
            ? "المعاينة تتحدث مباشرة مع تغيير القياسات. فحص تقريبي وليست رسماً هندسياً."
            : "القطعة أعرض أو أطول من المساحة المحددة؛ عدّل القياسات قبل الحفظ."}
      </p>
    </div>
  );
}
