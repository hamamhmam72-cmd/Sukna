import type { KeyboardEvent } from "react";
import type { SuggestedFinish } from "@workspace/api-zod";
import { FinishSwatch } from "./FinishSwatch";

type FinishPickerProps = {
  finishes: readonly SuggestedFinish[];
  selectedIds: readonly string[];
  onChange: (selectedIds: string[]) => void;
  label?: string;
  mode?: "single" | "multiple";
  showSelectedName?: boolean;
};

export function FinishPicker({
  finishes,
  selectedIds,
  onChange,
  label = "الألوان المقترحة",
  mode = "single",
  showSelectedName = mode === "single",
}: FinishPickerProps) {
  const selectedFinish = finishes.find((finish) => finish.id === selectedIds[0]);

  const onSwatchKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (mode !== "single" || finishes.length < 2) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowLeft") nextIndex = (index + 1) % finishes.length;
    if (event.key === "ArrowRight") nextIndex = (index - 1 + finishes.length) % finishes.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = finishes.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = finishes[nextIndex];
    onChange([next.id]);
    event.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>(`button[data-finish-index="${nextIndex}"]`)
      ?.focus();
  };

  const toggle = (id: string) => {
    if (mode === "single") {
      onChange([id]);
      return;
    }
    onChange(selectedIds.includes(id)
      ? selectedIds.filter((selectedId) => selectedId !== id)
      : [...selectedIds, id]);
  };

  return (
    <section className="mt-5" aria-label={label}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{label}</h4>
        {mode === "multiple" ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onChange(finishes.map((finish) => finish.id))}
              className="rounded-full border border-[#d8cdbb] bg-white px-3 py-1.5 text-xs text-[#203b5e] hover:bg-[#eee4d4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#203b5e]"
            >
              تحديد الكل
            </button>
            <button
              type="button"
              onClick={() => onChange([])}
              className="rounded-full border border-[#d8cdbb] bg-white px-3 py-1.5 text-xs text-[#203b5e] hover:bg-[#eee4d4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#203b5e]"
            >
              مسح التحديد
            </button>
          </div>
        ) : showSelectedName && selectedFinish ? (
          <p className="text-xs text-[#615c54]" aria-live="polite">
            اللون: {selectedFinish.nameAr}
          </p>
        ) : null}
      </div>
      {finishes.length ? (
        <div
          role={mode === "single" ? "radiogroup" : "group"}
          aria-label={label}
          dir="rtl"
          className="flex flex-wrap gap-2.5"
        >
          {finishes.map((finish, index) => {
            const selected = selectedIds.includes(finish.id);
            const tabIndex = mode === "multiple"
              ? 0
              : selected || (!selectedIds.length && index === 0) ? 0 : -1;
            return (
              <FinishSwatch
                key={finish.id}
                finish={finish}
                selected={selected}
                selectionMode={mode}
                tabIndex={tabIndex}
                index={index}
                onSelect={() => toggle(finish.id)}
                onKeyDown={(event) => onSwatchKeyDown(event, index)}
              />
            );
          })}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-[#cfc2af] bg-white/70 px-3 py-2 text-xs text-[#615c54]">
          لم تُحدد ألوان مقترحة لهذه القطعة.
        </p>
      )}
    </section>
  );
}
