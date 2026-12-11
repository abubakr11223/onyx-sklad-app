// Форматирование чисел отчётов (ru/uz): деньги — formatDebtMoney (сум и $
// отдельно), площадь — м² с одной десятой, дни — целые.

import { formatDebtMoney } from "@/lib/debts-ui";
import { centsToStr } from "@/lib/reports/sales";
import type { MoneyCurrency } from "@/lib/clients";
import type { Locale } from "@/lib/i18n/locale";

const nf = (locale: Locale, digits: number) =>
  new Intl.NumberFormat(locale === "uz" ? "uz-Latn-UZ" : "ru-RU", { maximumFractionDigits: digits });

export function fmtCents(c: bigint | null, cur: MoneyCurrency, locale: Locale): string {
  return c === null ? "—" : formatDebtMoney(centsToStr(c), cur, locale);
}

export function fmtMoney(n: number, cur: MoneyCurrency, locale: Locale): string {
  return formatDebtMoney((Math.round(n * 100) / 100).toFixed(2), cur, locale);
}

export function fmtArea(n: number, locale: Locale): string {
  return `${nf(locale, 1).format(n)} ${locale === "uz" ? "m²" : "м²"}`;
}

export function fmtNum(n: number | null, locale: Locale, digits = 0): string {
  return n === null || !Number.isFinite(n) ? "—" : nf(locale, digits).format(n);
}

export function fmtDelta(p: number | null): string | null {
  if (p === null) return null;
  const sign = p > 0 ? "+" : p < 0 ? "−" : "";
  return `${sign}${Math.abs(p).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}%`;
}

export const ruDate = (iso: string) => iso.split("-").reverse().join(".");

/** Подпись корзины на оси: день/неделя «11.12», месяц «12.26», квартал «4кв 26», год «2026». */
export function bucketLabel(key: string, gran: "day" | "week" | "month" | "quarter" | "year"): string {
  const [y, m, d] = key.split("-");
  switch (gran) {
    case "day":
    case "week":
      return `${d}.${m}`;
    case "month":
      return `${m}.${y.slice(2)}`;
    case "quarter":
      return `Q${Math.floor((Number(m) - 1) / 3) + 1} ${y.slice(2)}`;
    case "year":
      return y;
  }
}
