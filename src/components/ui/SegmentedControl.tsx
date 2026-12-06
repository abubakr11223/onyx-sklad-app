"use client";

// Onyx UI — сегмент-контрол в виде Konsta Segmented (iOS, strong): серый
// трек ink 6%, выбранный сегмент — белая «таблетка» с мягкой тенью
// (UISegmentedControl). Переключатель режимов («Плита / Бой в партии»,
// периоды отчёта). Пояснение режима — строкой под ним (`hint`).
// Сегмент 44px на касании, 32px с мышью (`desk:`).
// `dense` — много коротких сегментов в ряд (5 периодов на 390px): меньше
// боковых полей (6px вместо 12px), ширина сегмента по подписи, высота
// касания та же — 44px.
// `grid3` — шесть и больше сегментов, которые в ряд на 390px не влезают:
// на касании сетка в 3 колонки (2 ряда), с мышью (`desk:`) — один ряд.
// Доступность: radiogroup + radio/aria-checked (как раньше).

import type { ReactNode } from "react";
import { SEGMENTED_TRACK, merge } from "./ios";

export type SegmentOption<T extends string> = { value: T; label: ReactNode };

export default function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  hint,
  dense = false,
  grid3 = false,
  className = "",
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (v: T) => void;
  /** Подпись для скринридера (визуально не показывается). */
  label: string;
  hint?: ReactNode;
  /** Узкие боковые поля сегмента (px-1.5) — для 4–5 сегментов на телефоне. */
  dense?: boolean;
  /** Сетка 3×N на касании, один ряд с мышью — для 6+ сегментов на телефоне. */
  grid3?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <div
        role="radiogroup"
        aria-label={label}
        className={merge(
          SEGMENTED_TRACK,
          grid3 ? "grid grid-cols-3 desk:flex" : "flex",
          "w-full gap-0.5 rounded-[0.75rem] bg-ink/[0.06] p-0.5",
        )}
      >
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={[
                "min-h-11 rounded-[0.625rem] text-[15px] font-medium leading-tight transition-[background-color,box-shadow,color] duration-200 desk:min-h-8 desk:text-sm",
                // dense: ширина по подписи (flex-auto), иначе равные доли.
                dense ? "flex-auto whitespace-nowrap px-1.5" : "flex-1 px-3",
                "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40",
                on
                  ? "bg-marble font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_1px_rgba(0,0,0,0.04)]"
                  : "text-ink active:opacity-60",
              ].join(" ")}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      {hint && <p className="mt-1.5 text-[13px] text-ink-2">{hint}</p>}
    </div>
  );
}
