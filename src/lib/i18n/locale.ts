// Язык интерфейса: русский и узбекский (латиница). Чистый модуль — без
// next/headers и без БД: его импортируют и сервер, и клиент, и тесты.
//
// Одна cookie на всё приложение — `onyx_lang` (её же читают публичные
// страницы /k, /katalog, /podborka через src/lib/public-i18n.ts).
// Сотрудники: cookie → иначе русский (Accept-Language не смотрим).
// Как пользоваться — docs/i18n.md.

import { pluralRu } from "@/lib/list-summary";

export type Locale = "ru" | "uz";

export const LOCALES: readonly Locale[] = ["ru", "uz"] as const;
export const DEFAULT_LOCALE: Locale = "ru";

/** Cookie с выбором языка (год; httpOnly не нужен — секрета нет). */
export const LOCALE_COOKIE = "onyx_lang";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
/** Параметры cookie — одни и те же у переключателя и при входе. */
export const LOCALE_COOKIE_OPTIONS = {
  path: "/",
  maxAge: LOCALE_COOKIE_MAX_AGE,
  sameSite: "lax" as const,
};

/** Полное название языка — на «своём» языке. */
export const LOCALE_LABEL: Record<Locale, string> = {
  ru: "Русский",
  uz: "O‘zbekcha",
};

/** Подпись кнопки переключателя «RU | UZ». */
export const LOCALE_SHORT: Record<Locale, string> = { ru: "RU", uz: "UZ" };

export function isLocale(v: unknown): v is Locale {
  return v === "ru" || v === "uz";
}

/** Значение cookie → язык (нет / мусор → русский). */
export function localeFromCookie(v: string | null | undefined): Locale {
  return isLocale(v) ? v : DEFAULT_LOCALE;
}

/**
 * Язык конкретного сотрудника (User.locale) — для серверных отправителей
 * (Telegram-бот, уведомления), где cookie нет. Нет поля / мусор → русский.
 */
export function userLocale(user: { locale?: Locale | null } | null | undefined): Locale {
  return localeFromCookie(user?.locale);
}

/** Атрибут <html lang> для интерфейса сотрудников. */
export function htmlLang(locale: Locale): string {
  return locale;
}

/**
 * Локаль для Intl.NumberFormat. Узбекистан пишет числа так же, как ru-RU
 * (пробел — разряды, запятая — дробь), поэтому для обоих языков — ru-RU.
 */
export function numberLocale(locale: Locale): string {
  void locale;
  return "ru-RU";
}

/**
 * «3 плиты» / «3 plita». По-узбекски существительное после числа не
 * склоняется, поэтому одно слово; по-русски — три формы [1, 2–4, 5+].
 */
export function countLoc(
  locale: Locale,
  n: number,
  ruForms: readonly [one: string, few: string, many: string],
  uzWord: string,
): string {
  if (locale === "uz") return `${n} ${uzWord}`;
  return `${n} ${pluralRu(n, ruForms[0], ruForms[1], ruForms[2])}`;
}

/**
 * Куда вернуться после смены языка. Белый список — без open-redirect:
 * только локальный путь (`/…`, но не `//…` и не `/\…`), латиница, цифры и
 * `-_./~%`, плюс необязательная строка запроса из безопасных символов.
 * Всё остальное — на главную.
 */
export function safeLocaleBack(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (/^\/(?![/\\])[A-Za-z0-9\-_./~%]{0,300}(\?[A-Za-z0-9_=&%.+\-~,:]{0,400})?$/.test(s)) {
    return s;
  }
  return "/";
}
