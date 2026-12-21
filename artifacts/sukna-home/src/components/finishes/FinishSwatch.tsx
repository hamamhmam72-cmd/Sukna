import type { KeyboardEvent } from "react";
import type { SuggestedFinish } from "@workspace/api-zod";

const BASE_URL = import.meta.env.BASE_URL;

export type FinishSwatchProps = {
  finish: SuggestedFinish;
  selected: boolean;
  selectionMode: "single" | "multiple";
  tabIndex?: number;
  index?: number;
  onSelect: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
};

export function FinishSwatch({
  finish,
  selected,
  selectionMode,
  tabIndex,
  index,
  onSelect,
  onKeyDown,
}: FinishSwatchProps) {
  const imageSrc = finish.image
    ? `${BASE_URL}${finish.image.replace(/^\/+/, "")}`
    : undefined;

  return (
    <button
      type="button"
      role={selectionMode === "single" ? "radio" : "checkbox"}
      aria-label={`${finish.nameAr}${selected ? "، محدد" : ""}`}
      aria-checked={selected}
      aria-pressed={selectionMode === "multiple" ? selected : undefined}
      title={finish.nameAr}
      tabIndex={tabIndex}
      data-finish-index={index}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border bg-white shadow-sm transition duration-150 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#203b5e] focus-visible:ring-offset-2 sm:h-14 sm:w-14 ${
        selected
          ? "border-[#203b5e] ring-2 ring-[#c09258] ring-offset-1"
          : "border-[#d8cdbb]"
      }`}
    >
      {imageSrc ? (
        <img
          src={imageSrc}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className="block h-full w-full"
          style={{ backgroundColor: finish.hex }}
        />
      )}
      {selected && (
        <span
          aria-hidden="true"
          className="absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-full border border-white bg-white text-[#203b5e] shadow-sm"
        >
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none">
            <path d="m3.5 8.2 2.8 2.8 6.2-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      )}
    </button>
  );
}
