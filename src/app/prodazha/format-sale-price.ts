// TZ9 cleanup — list/history price display. Amount must use the sale's own
// currency (CONTRACT: UZS | USD). Never invent «сум» for USD or legacy rows.

import type { SaleCurrency } from "@/lib/validators/sale-payment";
import { formatMoney } from "@/lib/money";
import { numberLocale, type Locale } from "@/lib/i18n/locale";
import salesLabels from "@/i18n/sales-labels";

const SALE_CURRENCIES = new Set<string>(["UZS", "USD"]);

/**
 * Formats a SaleRecord price for the history list.
 *
 *  - known currency → `$12 000` / `12 000 сум` (src/lib/money.ts)
 *  - null/unknown currency (pre-TZ9 legacy) → amount **without** unit —
 *    inventing «сум» would mislabel old dollar sales
 *  - null price → null (caller hides the segment)
 */
export function formatSaleListPrice(
  price: { toString(): string } | null | undefined,
  currency: string | null | undefined,
  fmt: Intl.NumberFormat,
  locale: Locale = "ru",
): string | null {
  if (price == null) return null;
  if (currency && SALE_CURRENCIES.has(currency)) {
    // Единый вид денег: «$12 000» / «$150,50» / «12 000 сум» (src/lib/money.ts).
    return formatMoney(price.toString(), currency as SaleCurrency, locale);
  }
  // Legacy без валюты: число без единицы; центы — либо нет, либо ровно два.
  const n = Number(price.toString());
  return Number.isInteger(n)
    ? fmt.format(n)
    : new Intl.NumberFormat(fmt.resolvedOptions().locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(n);
}

/**
 * Q1 — итог продаж по валютам тем же видом, что цена строки истории
 * («$12 000 · 1 500 000 сум»). Валюты не складываются. Пусто → null.
 */
export function formatSaleTotals(
  totals: ReadonlyArray<{ currency: string; amount: string }>,
  locale: Locale = "ru",
): string | null {
  const fmt = new Intl.NumberFormat(numberLocale(locale), { maximumFractionDigits: 2 });
  const parts = totals
    .map((x) => formatSaleListPrice(x.amount, x.currency, fmt, locale))
    .filter((x): x is string => x !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * U1-C — площадь продажи для баннера успеха: «5,2 м²», а не «5.2 м²»
 * (`${Number(x)}` даёт точку). До 3 знаков — как formatReturnQty.
 */
export function formatSaleArea(areaM2: number, locale: Locale = "ru"): string {
  const fmt = new Intl.NumberFormat(numberLocale(locale), {
    maximumFractionDigits: 3,
  });
  return `${fmt.format(areaM2)} ${salesLabels[locale].m2}`;
}
