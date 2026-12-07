"use client";

// U2-C — переключатели рейтинга: один сегмент-контрол «период» и один
// выпадающий список «сортировка» (сумма в сумах / в $, м², число продаж)
// вместо 11 чипов-ссылок. Ссылки считает сервер (hrefWith сохраняет прочие
// параметры страницы); здесь только переход и состояние ожидания.

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { inputClass } from "@/components/ui/Field";
import { useLocale } from "@/lib/i18n/client";
import svodka from "@/i18n/svodka";
import type { RatingPeriodKey } from "@/lib/svodka-ratings";
import { RATING_SORT_OPTIONS, type RatingSortOption } from "./rating-sort";

export default function RatingControls({
  period,
  sortValue,
  periodHrefs,
  sortHrefs,
}: {
  period: RatingPeriodKey;
  sortValue: RatingSortOption;
  periodHrefs: Record<RatingPeriodKey, string>;
  sortHrefs: Record<RatingSortOption, string>;
}) {
  const locale = useLocale();
  const t = svodka[locale];
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const go = (href: string) => startTransition(() => router.push(href));
  const periodKeys = Object.keys(periodHrefs) as RatingPeriodKey[];

  return (
    <div
      className={
        "flex flex-col gap-3 transition-opacity desk:flex-row desk:items-end " +
        (pending ? "opacity-60" : "")
      }
      aria-busy={pending || undefined}
    >
      <SegmentedControl
        label={t.ariaPeriod}
        value={period}
        onChange={(k) => go(periodHrefs[k])}
        // Шесть периодов (с «Сегодня») в ряд на 390px не влезают ни в RU,
        // ни в UZ — на касании сетка 3×2 (grid3), с мышью один ряд (dense).
        dense
        grid3
        options={periodKeys.map((k) => ({ value: k, label: t.periodsShort[k] }))}
        className="w-full desk:w-auto"
      />
      <label className="text-[15px] font-medium text-ink-2 desk:w-56">
        {t.ariaSort}
        <select
          value={sortValue}
          onChange={(e) => go(sortHrefs[e.target.value as RatingSortOption])}
          className={inputClass + " mt-1"}
        >
          {RATING_SORT_OPTIONS.map((o) => (
            <option key={o} value={o}>
              {t.sortOption[o]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
