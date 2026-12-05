// TZ9 cleanup — list/history price display. Amount must use the sale's own
// currency (CONTRACT: UZS | USD). Never invent «сум» for USD or legacy rows.

import {
  currencyLabel,
  type SaleCurrency,
} from "@/lib/validators/sale-payment";
import { numberLocale, type Locale } from "@/lib/i18n/locale";
import salesLabels from "@/i18n/sales-labels";

const SALE_CURRENCIES = new Set<string>(["UZS", "USD"]);

/**
 * Formats a SaleRecord price for the history list.
 *
 *  - known currency → `12 000 $` / `12 000 сум` (via CURRENCY_LABEL)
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
  const amount = fmt.format(Number(price.toString()));
  if (currency && SALE_CURRENCIES.has(currency)) {
    return `${amount} ${currencyLabel(currency as SaleCurrency, locale)}`;
  }
  return amount;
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
