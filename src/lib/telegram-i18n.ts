// Язык сообщений Telegram — язык ПОЛУЧАТЕЛЯ (решение владельца: каждый
// сотрудник получает бота на своём языке).
//
//   • известный сотрудник → userLocale(user) (User.locale, его же сохраняет
//     переключатель RU | UZ в панели и кнопки «O‘zbekcha / Русский» в боте);
//   • чат ещё не привязан (первый /start, чужой контакт) → оба языка одним
//     сообщением: сначала русский, пустая строка, потом узбекский.
//
// Тексты — src/i18n/telegram.ts. Здесь только выбор языка, кнопки выбора
// языка и форматтеры, которым нужен язык.

import telegram from "@/i18n/telegram";
import { LOCALE_LABEL, userLocale, type Locale } from "@/lib/i18n/locale";
import { formatLocation } from "@/lib/locations";
import type { TgInlineKeyboardMarkup } from "@/lib/telegram";

export type TgMessages = (typeof telegram)["ru"];

/** Язык чата: известный сотрудник — его язык; null — чат не привязан (оба языка). */
export type ChatLocale = Locale | null;

/** Сообщения на языке получателя. */
export function tgMessages(locale: Locale): TgMessages {
  return telegram[locale] ?? telegram.ru;
}

/**
 * Текст на языке получателя. locale = null (чат не привязан) → оба языка:
 * русский, пустая строка, узбекский.
 */
export function tgText(
  locale: ChatLocale,
  pick: (m: TgMessages, locale: Locale) => string,
): string {
  if (locale) return pick(tgMessages(locale), locale);
  const ru = pick(telegram.ru, "ru");
  const uz = pick(telegram.uz, "uz");
  return ru === uz ? ru : `${ru}\n\n${uz}`;
}

/** Язык найденного сотрудника; не нашли → null (оба языка). */
export function chatLocaleOf(
  user: { locale?: string | null } | null | undefined,
): ChatLocale {
  return user ? userLocale(user as { locale?: Locale | null }) : null;
}

// ───────────────────────── Выбор языка в боте ─────────────────────────

/** Подпись над кнопками — всегда на обоих языках (язык ещё не выбран). */
export const LANG_PICKER_TEXT = "Tilni tanlang / Выберите язык";

const LANG_CALLBACK_PREFIX = "lang:";

export function langCallbackData(locale: Locale): string {
  return `${LANG_CALLBACK_PREFIX}${locale}`;
}

/** Две кнопки: «O‘zbekcha» (lang:uz) и «Русский» (lang:ru). */
export function languageKeyboard(): TgInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: LOCALE_LABEL.uz, callback_data: langCallbackData("uz") },
        { text: LOCALE_LABEL.ru, callback_data: langCallbackData("ru") },
      ],
    ],
  };
}

/**
 * callback_data кнопки языка:
 *   • не наша кнопка (нет префикса `lang:`) → null — пусть решает другой обработчик;
 *   • ровно `lang:ru` / `lang:uz` → язык;
 *   • `lang:` с чем-то ещё → "invalid" (ничего не сохраняем).
 */
export function parseLangCallback(data: unknown): Locale | "invalid" | null {
  if (typeof data !== "string" || !data.startsWith(LANG_CALLBACK_PREFIX)) return null;
  if (data === "lang:ru") return "ru";
  if (data === "lang:uz") return "uz";
  return "invalid";
}

/** `/til`, `/lang` (и `/til@BotName`) — показать кнопки выбора языка. */
export function isLangCommand(text: string | undefined): boolean {
  if (typeof text !== "string") return false;
  const first = (text.trim().split(/\s+/)[0] ?? "").toLowerCase();
  return ["/til", "/lang"].some((c) => first === c || first.startsWith(`${c}@`));
}

// ───────────────────────── Форматтеры ─────────────────────────

/** «Блок A1 · ориентир 2» / «Blok A1 · mo‘ljal 2» (без ориентира — только блок). */
export function tgLocation(block: string, landmark: string | null | undefined, locale: Locale): string {
  if (locale === "ru") return formatLocation(block, landmark);
  const m = tgMessages(locale);
  const lm = (landmark ?? "").trim();
  return lm ? m.locationWithLandmark(block, lm) : m.location(block);
}

/**
 * Узбекская версия formatLocationsShort (pattern-stock.ts): одна живая
 * локация — полный адрес; несколько — «Blok A1·2, B3»; ни одной — «joyi
 * ko‘rsatilmagan». Русский текст даёт сама formatLocationsShort.
 */
export function tgLocationsShortUz(
  locations: readonly { block: string; landmark: string; slabsHere: number | null }[],
): string {
  const m = tgMessages("uz");
  const live = locations.filter((l) => l.slabsHere === null || l.slabsHere > 0);
  if (live.length === 0) return m.noLocation;
  if (live.length === 1) return tgLocation(live[0].block, live[0].landmark, "uz");
  return m.location(live.map((l) => (l.landmark ? `${l.block}·${l.landmark}` : l.block)).join(", "));
}
