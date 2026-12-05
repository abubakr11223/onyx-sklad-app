// ТЗ №20 I — тексты результатов действий с подборками (?ok= / ?err=).
// Сами строки — в src/i18n/podborki.ts (ru / uz); карты *_RU оставлены для
// старых импортов.
import type { Locale } from "@/lib/i18n/locale";
import podborki from "@/i18n/podborki";

export const COLLECTION_ERROR_RU: Record<string, string> = podborki.ru.errors;

export const COLLECTION_OK_RU: Record<string, string> = podborki.ru.ok;

/** Текст ошибки по коду ?err= на языке интерфейса (незнакомый код → null). */
export function collectionErrorText(code: string, locale: Locale): string | null {
  const map: Record<string, string> = podborki[locale].errors;
  return Object.prototype.hasOwnProperty.call(map, code) ? map[code] : null;
}

/** Текст «ОК» по коду ?ok= на языке интерфейса (незнакомый код → null). */
export function collectionOkText(code: string, locale: Locale): string | null {
  const map: Record<string, string> = podborki[locale].ok;
  return Object.prototype.hasOwnProperty.call(map, code) ? map[code] : null;
}
