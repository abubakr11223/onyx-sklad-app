// Срок поставки камня под заказ (StoneType.leadTimeDays).
//
// Камня нет в наличии → «Под заказ · около 14 дней»; срок неизвестен →
// «Под заказ» (и действие «Узнать срок» — заявка менеджеру). Одна формулировка
// для каталога, карточки /k, страницы /q и списков сотрудников.

import type { Locale } from "./i18n/locale";
import { pluralRu } from "./list-summary";

export const LEAD_TIME_MIN_DAYS = 1;
export const LEAD_TIME_MAX_DAYS = 365;

/**
 * Поле формы владельца: пусто → null (срок неизвестен); иначе целое 1–365.
 * «14 дней», «1,5», «0», «400» — ошибка (undefined), а не тихое усечение.
 */
export function parseLeadTimeDays(raw: unknown): number | null | undefined {
  const s = String(raw ?? "").trim();
  if (s === "") return null;
  if (!/^\d{1,3}$/.test(s)) return undefined;
  const n = Number(s);
  return n >= LEAD_TIME_MIN_DAYS && n <= LEAD_TIME_MAX_DAYS ? n : undefined;
}

/** Значение из БД → срок или null (мусор вне 1–365 считаем «неизвестен»). */
export function knownLeadTimeDays(days: number | null | undefined): number | null {
  return typeof days === "number" &&
    Number.isInteger(days) &&
    days >= LEAD_TIME_MIN_DAYS &&
    days <= LEAD_TIME_MAX_DAYS
    ? days
    : null;
}

const TEXT = {
  ru: {
    toOrder: "Под заказ",
    // «около» требует родительного: около 1 дня, 2 дней, 21 дня, 5 дней.
    about: (n: number) => `около ${n} ${pluralRu(n, "дня", "дней", "дней")}`,
  },
  uz: {
    toOrder: "Buyurtma asosida",
    about: (n: number) => `taxminan ${n} kun`,
  },
} as const;

/** «около 14 дней» / «taxminan 14 kun»; срок неизвестен → null. */
export function leadTimeAbout(days: number | null | undefined, locale: Locale = "ru"): string | null {
  const n = knownLeadTimeDays(days);
  return n === null ? null : (TEXT[locale] ?? TEXT.ru).about(n);
}

/** «Под заказ» — без срока (подпись строки, где срок стоит отдельно). */
export function toOrderLabel(locale: Locale = "ru"): string {
  return (TEXT[locale] ?? TEXT.ru).toOrder;
}

/** «Под заказ · около 14 дней» / «Под заказ». */
export function leadTimeLabel(days: number | null | undefined, locale: Locale = "ru"): string {
  const t = TEXT[locale] ?? TEXT.ru;
  const about = leadTimeAbout(days, locale);
  return about ? `${t.toOrder} · ${about}` : t.toOrder;
}
