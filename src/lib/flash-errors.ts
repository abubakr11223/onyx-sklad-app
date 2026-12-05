// Тексты ошибок по КОДАМ из URL (?leadErr=<код>, ?photoErr=<код>) — на языке
// интерфейса. Чистый модуль (только словари): его берут и server components
// (/kamen/[id]), и FlashToaster в браузере.
//
// «Заявка на объём» (src/lib/partners.ts → validateVolumeRequest) отдаёт коды
// VolumeRequestError; ограничения длины — здесь же, чтобы текст и проверка
// не разошлись.

import type { Locale } from "./i18n/locale";
import common from "@/i18n/common";
import leadsDict from "@/i18n/leads";

export const PARTNER_SITE_MAX = 200;
export const PARTNER_NOTE_MAX = 1000;

export type VolumeRequestError = "volume" | "slabs" | "area" | "due" | "site" | "note";

/**
 * Текст ошибки «Заявки на объём» по коду на языке интерфейса
 * (src/i18n/leads.ts); неизвестный код → null.
 */
export function volumeRequestErrorText(code: string, locale: Locale = "ru"): string | null {
  const t = leadsDict[locale] ?? leadsDict.ru;
  switch (code) {
    case "volume":
    case "slabs":
    case "area":
    case "due":
      return t.volErr[code];
    case "site":
      return t.volErrSite(PARTNER_SITE_MAX);
    case "note":
      return t.volErrNote(PARTNER_NOTE_MAX);
    default:
      return null;
  }
}

/** ?leadErr=<код>: denied | stone | VolumeRequestError. Незнакомый — «Ошибка». */
export function leadErrorText(code: string, locale: Locale = "ru"): string {
  const c = common[locale] ?? common.ru;
  if (code === "denied") return c.forbidden;
  if (code === "stone") return c.flashLeadStone;
  return volumeRequestErrorText(code, locale) ?? c.error;
}

export type PhotoErrorCode = keyof (typeof common)["ru"]["flashPhotoErr"];

/** ?photoErr=<код> (src/app/poisk/actions.ts). Незнакомый — «Ошибка». */
export function photoErrorText(code: string, locale: Locale = "ru"): string {
  const c = common[locale] ?? common.ru;
  return Object.hasOwn(c.flashPhotoErr, code)
    ? c.flashPhotoErr[code as PhotoErrorCode]
    : c.error;
}
