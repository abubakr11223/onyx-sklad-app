"use client";

// Onyx UI — степпер iOS (вид Konsta Stepper / UIStepper): «− | +» в серой
// капсуле для количества плит, кусков, дней. Число видно рядом; в форму
// уходит скрытым полем `name` (обычная <form action>, без JS-клея).
// Нейтральная заливка и знаки цвета ink — как в прототипе p3.
// Кнопки — настоящие <button> (клавиатура, скринридер: «Плиты: больше»);
// на границах диапазона кнопка неактивна.
//
//   <Stepper name="slabs" label="Плиты" defaultValue={1} min={1} max={12} />

import { useState, type ReactNode } from "react";
import { useLocale } from "@/lib/i18n/client";
import hubsDict from "@/i18n/hubs";

const HALF =
  "relative grid h-8 w-12 place-items-center text-ink transition-colors duration-100 " +
  "active:bg-ink/15 disabled:opacity-30 disabled:active:bg-transparent " +
  "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-honey/40";

export default function Stepper({
  name,
  label,
  value: controlled,
  defaultValue = 0,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  onChange,
  format,
  className = "",
}: {
  /** Имя скрытого поля формы. */
  name?: string;
  /** Что считаем (для скринридера и подписи кнопок). */
  label: string;
  value?: number;
  defaultValue?: number;
  min?: number;
  max?: number;
  step?: number;
  onChange?: (v: number) => void;
  /** Как показать число (напр. «3 плиты»). */
  format?: (v: number) => ReactNode;
  className?: string;
}) {
  const t = hubsDict[useLocale()].kit;
  const [inner, setInner] = useState(defaultValue);
  const value = controlled ?? inner;

  function set(v: number) {
    const next = Math.min(max, Math.max(min, v));
    if (next === value) return;
    if (controlled === undefined) setInner(next);
    onChange?.(next);
  }

  return (
    <div role="group" aria-label={label} className={`inline-flex items-center gap-3 ${className}`}>
      <span className="tnum min-w-8 text-right text-[17px] text-ink" aria-live="polite">
        {format ? format(value) : value}
      </span>
      <span className="k-stepper inline-flex overflow-hidden rounded-full bg-ink/[0.07]">
        <button
          type="button"
          aria-label={t.less(label)}
          disabled={value <= min}
          onClick={() => set(value - step)}
          className={`${HALF} after:absolute after:right-0 after:top-2 after:h-4 after:w-px after:bg-ink/15`}
        >
          <span aria-hidden="true" className="block h-0.5 w-3.5 rounded-full bg-current" />
        </button>
        <button
          type="button"
          aria-label={t.more(label)}
          disabled={value >= max}
          onClick={() => set(value + step)}
          className={HALF}
        >
          <span aria-hidden="true" className="relative block h-0.5 w-3.5 rounded-full bg-current">
            <span className="absolute left-1/2 top-1/2 block h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current" />
          </span>
        </button>
      </span>
      {name && <input type="hidden" name={name} value={value} />}
    </div>
  );
}
