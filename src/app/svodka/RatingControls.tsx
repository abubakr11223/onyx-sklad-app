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
        // Пять сегментов в ряд на 390px: у подписи чуть меньше полей (−6px с
        // каждой стороны), иначе «Прошлый»/«Квартал» не помещаются в карточку.
        options={periodKeys.map((k) => ({
          value: k,
          label: <span className="-mx-1.5 inline-block whitespace-nowrap sm:mx-0">{t.periodsShort[k]}</span>,
        }))}
        className="w-full desk:w-auto"
      />
      <label className="text-sm font-medium text-ink-2 desk:w-56">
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
