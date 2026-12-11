// Форматирование чисел отчётов (ru/uz). Деньги: сум — без копеек, $ — без
// центов от 100; длинные суммы на телефоне — сокращённо («8,3 млрд сум»).
// Сум и $ никогда не складываются — каждая строка в своей валюте.

import type { MoneyCurrency } from "@/lib/clients";
import type { Locale } from "@/lib/i18n/locale";

const LOC = { ru: "ru-RU", uz: "uz-Latn-UZ" } as const;
const SOM = { ru: "сум", uz: "so‘m" } as const;
const MINUS = "−";

export function fmtMoney(n: number, cur: MoneyCurrency, locale: Locale): string {
  const abs = Math.abs(n);
  const digits = cur === "USD" && abs < 100 && !Number.isInteger(Math.round(abs * 100) / 100) ? 2 : 0;
  const body = new Intl.NumberFormat(LOC[locale], { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(abs);
  const sign = n < 0 && Math.round(abs) > 0 ? MINUS : "";
  return cur === "USD" ? `${sign}$${body}` : `${sign}${body} ${SOM[locale]}`;
}

/** Сокращённо: 8,3 млрд сум / $1,2 млн. Короткие суммы — как есть. */
export function fmtMoneyCompact(n: number, cur: MoneyCurrency, locale: Locale): string {
  if (Math.abs(n) < 100_000) return fmtMoney(n, cur, locale);
  const body = new Intl.NumberFormat(LOC[locale], { notation: "compact", maximumFractionDigits: 1 }).format(Math.abs(n));
  const sign = n < 0 ? MINUS : "";
  return cur === "USD" ? `${sign}$${body}` : `${sign}${body} ${SOM[locale]}`;
}

/** Центы → число (только для показа; чистый модуль — годится и в клиенте). */
export const centsNum = (c: bigint | null): number => (c === null ? 0 : Number(c) / 100);

export function fmtArea(n: number, locale: Locale): string {
  return `${new Intl.NumberFormat(LOC[locale], { maximumFractionDigits: n >= 100 ? 0 : 1 }).format(n)} ${locale === "uz" ? "m²" : "м²"}`;
}

export function fmtInt(n: number, locale: Locale): string {
  return new Intl.NumberFormat(LOC[locale], { maximumFractionDigits: 0 }).format(n);
}

export const ruDate = (iso: string) => iso.split("-").reverse().join(".");

/** Подпись корзины на оси: день/неделя «11.12», месяц «12.26», квартал «Q4 26», год «2026». */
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

const MONTHS = {
  ru: ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"],
  uz: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"],
} as const;

/** Полная подпись корзины (подсказка графика): «11.12.2026», «с 07.12.2026», «декабрь 2026», «Q4 2026». */
export function bucketTitle(key: string, gran: "day" | "week" | "month" | "quarter" | "year", locale: Locale): string {
  const [y, m] = key.split("-");
  switch (gran) {
    case "day":
      return ruDate(key);
    case "week":
      return `${locale === "uz" ? "hafta" : "неделя с"} ${ruDate(key)}`;
    case "month":
      return `${MONTHS[locale][Number(m) - 1]} ${y}`;
    case "quarter":
      return `Q${Math.floor((Number(m) - 1) / 3) + 1} ${y}`;
    case "year":
      return y;
  }
}
