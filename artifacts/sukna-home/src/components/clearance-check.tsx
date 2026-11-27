import { useState } from "react";

type FurnitureDimensions = { lengthCm: number; widthCm: number; heightCm: number };

export function ClearanceCheck({
  roomLength,
  roomWidth,
  roomHeight,
  itemDimensions,
  onItemDimensionsChange,
}: {
  roomLength: number;
  roomWidth: number;
  roomHeight: number;
  itemDimensions?: FurnitureDimensions;
  onItemDimensionsChange?: (dimensions: FurnitureDimensions) => void;
}) {
  const [localDimensions, setLocalDimensions] = useState<FurnitureDimensions>({ lengthCm: 200, widthCm: 120, heightCm: 110 });
  const dimensions = itemDimensions ?? localDimensions;
  const setDimension = (key: keyof FurnitureDimensions, value: number) => {
    const next = { ...dimensions, [key]: value };
    if (onItemDimensionsChange) onItemDimensionsChange(next);
    else setLocalDimensions(next);
  };
  const { lengthCm: length, widthCm: width, heightCm: height } = dimensions;
  const [opening, setOpening] = useState(60);
  const [rotated, setRotated] = useState(false);
  const valid = [length, width, height].every((n) => Number.isFinite(n) && n > 0 && n <= 2000) && opening >= 0 && opening <= 200;
  const remainingLength = roomLength - (rotated ? width : length);
  const remainingWidth = roomWidth - (rotated ? length : width);
  const fits = valid && remainingLength >= 0 && remainingWidth >= 0 && roomHeight >= height;
  const clear = fits && remainingLength >= opening + 60 && remainingWidth >= 60;
  return <section className="mt-6 rounded-2xl border border-[#b6a68f] p-4">
    <h3 className="font-semibold">فحص الملاءمة وفتح الأبواب</h3>
    <p className="mt-2 text-xs leading-6">اختبار تقريبي لقطعة ملاصقة للجدار. اترك ممراً لا يقل عن 60 سم بالإضافة إلى فتحة الباب أو الدرج.</p>
    <div className="mt-3 grid grid-cols-2 gap-3">
      {([
        { title: "طول القطعة", value: length, set: (value: number) => setDimension("lengthCm", value), max: 2000 },
        { title: "عرض القطعة", value: width, set: (value: number) => setDimension("widthCm", value), max: 2000 },
        { title: "ارتفاع القطعة", value: height, set: (value: number) => setDimension("heightCm", value), max: 2000 },
        { title: "امتداد فتح الباب / الدرج", value: opening, set: setOpening, max: 200 },
      ]).map((field) => <label key={field.title} className="text-xs">{field.title} (سم)<input data-testid={`clearance-${field.title}`} type="number" min={field.title.startsWith("امتداد") ? 0 : 1} max={field.max} value={Number.isFinite(field.value) ? field.value : ""} onChange={(e) => field.set(e.target.value === "" ? Number.NaN : Number(e.target.value))} className="mt-1 h-11 w-full rounded-lg border bg-[#fffdf8] px-3" /></label>)}
    </div>
    <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={rotated} onChange={(e) => setRotated(e.target.checked)} />تدوير القطعة 90 درجة</label>
    <p role="status" data-testid="clearance-result" className={`mt-4 rounded-xl p-3 text-sm leading-7 ${clear ? "bg-[#dce6d9] text-[#29472f]" : "bg-[#f5e4df] text-[#873b2c]"}`}>{!valid ? "تحقق من قياسات القطعة." : !fits ? "القطعة لا تلائم أبعاد الغرفة بهذه الوضعية." : clear ? `المساحة مناسبة تقريبياً. متبقٍ بالطول ${remainingLength} سم وبالعرض ${remainingWidth} سم.` : `تنبيه: القطعة تلائم الغرفة لكن مساحة فتح الباب والممر قد تكون غير كافية. المتبقي ${remainingLength} × ${remainingWidth} سم.`}</p>
  </section>;
}
