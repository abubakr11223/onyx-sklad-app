// Единый вид денег в интерфейсе (ТЗ: «$1 234,50», «1 234 сум»).
//
//  • USD — знак «$» ПЕРЕД суммой; целая сумма без центов, иначе ровно 2 знака
//    («$1 234,50», не «$1 234,5» и не «1 234,50 $»).
//  • UZS — без копеек, «сум» / «so‘m» после суммы.
//  • Минус (U+2212) — перед всей суммой, и перед «$» тоже: «−$1 384».
//  • Группы разрядов и запятая — ru-RU для обоих языков (docs/i18n.md).
//
// Только показ: хранимые значения и числовые ячейки экспорта не трогает.
// Чистый модуль (client-safe). UZS и USD никогда не складываются.

import type { Locale } from "@/lib/i18n/locale";

export type MoneyCur = "UZS" | "USD";

/** Знак минуса (U+2212). */
export const MONEY_MINUS = "−";

const SOM: Record<Locale, string> = { ru: "сум", uz: "so‘m" };

const INT_FMT = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const CENTS_FMT = new Intl.NumberFormat("ru-RU", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

type Amount = number | string | { toString(): string };

const toNumber = (v: Amount): number => (typeof v === "number" ? v : Number(v.toString()));

/**
 * Число суммы без валюты: «1 234» / «1 234,50». Для USD — центы только когда
 * они есть (и тогда ровно 2 знака); для UZS — всегда целое.
 */
export function formatMoneyNumber(amount: Amount, currency: MoneyCur): string {
  const abs = Math.abs(toNumber(amount));
  if (currency === "USD") {
    const cents = Math.round(abs * 100);
    return (cents % 100 === 0 ? INT_FMT : CENTS_FMT).format(cents / 100);
  }
  return INT_FMT.format(abs);
}

/** «$1 234,50» / «1 234 сум» (uz: «1 234 so‘m»). Не число → исходная строка. */
export function formatMoney(amount: Amount, currency: MoneyCur, locale: Locale = "ru"): string {
  const n = toNumber(amount);
  if (!Number.isFinite(n)) return String(amount);
  const body = formatMoneyNumber(n, currency);
  // «−0» не показываем: минус только когда после округления осталась сумма.
  const zero =
    currency === "USD" ? Math.round(Math.abs(n) * 100) === 0 : Math.round(Math.abs(n)) === 0;
  const sign = n < 0 && !zero ? MONEY_MINUS : "";
  return currency === "USD" ? `${sign}$${body}` : `${sign}${body} ${SOM[locale]}`;
}

/** Сумма в центах/тийинах → тот же вид. */
export function formatMoneyCents(cents: number, currency: MoneyCur, locale: Locale = "ru"): string {
  return formatMoney(cents / 100, currency, locale);
}

const COMPACT_LOC: Record<Locale, string> = { ru: "ru-RU", uz: "uz-Latn-UZ" };

/**
 * Сумма для УЗКОГО места (кнопка): пока полная запись не длиннее `maxChars` —
 * она же; иначе сокращённо («1,23 млрд сум», «$1,2 млн»). Полная сумма при
 * этом должна быть видна рядом — сокращение теряет точность.
 */
export function formatMoneyShort(
  amount: Amount,
  currency: MoneyCur,
  locale: Locale = "ru",
  maxChars = 14,
): string {
  const full = formatMoney(amount, currency, locale);
  if (full.length <= maxChars) return full;
  const n = toNumber(amount);
  const body = new Intl.NumberFormat(COMPACT_LOC[locale], {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(Math.abs(n));
  const sign = n < 0 ? MONEY_MINUS : "";
  return currency === "USD" ? `${sign}$${body}` : `${sign}${body} ${SOM[locale]}`;
}

/**
 * Значение для ПОЛЯ ввода суммы: десятичная запятая, без группировки и без
 * хвостовых нулей («734,56», «1500», «0,5»). Пусто/мусор → "".
 * Поля принимают и запятую, и точку (parseBoundedDecimal / normalizeMoneyForSubmit).
 */
export function moneyInputValue(amount: Amount | null | undefined): string {
  if (amount === null || amount === undefined) return "";
  const raw = typeof amount === "number" ? String(amount) : amount.toString().trim();
  if (raw === "") return "";
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n)) return "";
  const cents = Math.round(n * 100);
  const s = cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
  return s.replace(".", ",");
}
