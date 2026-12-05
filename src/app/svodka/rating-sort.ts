// U2-C — одна «сортировка» рейтинга вместо двух рядов чипов (сортировка +
// валюта суммы). Значение списка ↔ параметры URL (?sort=, ?cur=) — без
// изменения логики: sort/cur разбирают parseRatingSort/parseRatingCurrency.

import type { MoneyCurrency } from "@/lib/clients";
import type { RatingSort } from "@/lib/svodka-ratings";

export const RATING_SORT_OPTIONS = ["amount-UZS", "amount-USD", "area", "count"] as const;
export type RatingSortOption = (typeof RATING_SORT_OPTIONS)[number];

/** Текущее значение списка по разобранным sort/cur. */
export function ratingSortOption(sort: RatingSort, currency: MoneyCurrency): RatingSortOption {
  if (sort === "amount") return currency === "USD" ? "amount-USD" : "amount-UZS";
  return sort;
}

/**
 * Изменения URL для значения списка (null — параметр убрать, как было у
 * чипов: значения по умолчанию в URL не пишутся). Для м² и числа продаж
 * валюта не трогается — как раньше, когда её чипы просто скрывались.
 */
export function ratingSortParams(o: RatingSortOption): Record<string, string | null> {
  switch (o) {
    case "amount-UZS":
      return { sort: null, cur: null };
    case "amount-USD":
      return { sort: null, cur: "USD" };
    default:
      return { sort: o };
  }
}
