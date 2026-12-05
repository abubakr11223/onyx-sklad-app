// W3-T4 — приписка про объём мимо узоров (вынесено из prodazha/page.tsx, U2-C;
// page.tsx реэкспортирует для прежнего unit-теста).
import type { Locale } from "@/lib/i18n/locale";
import prodazhaDict from "@/i18n/prodazha";

/**
 * W3-T4 — узоры (ТЗ №3) показывают СВОЙ остаток: count − sold по узору.
 * Объёмные продажи и брони партии по узорам не раскладываются, поэтому сумма
 * остатков узоров может быть больше свободного нетто партии. Новой математики
 * остатков не вводим (её нет) — честно предупреждаем текстом, и только когда
 * такой объём действительно есть МИМО узоров: продажа из узора тоже поднимает
 * счётчики партии, но в остатке узора она уже учтена (см. sales.ts).
 */
export const PATTERNS_VOLUME_NOTE = prodazhaDict.ru.patternsNote;

/**
 * volumeSold* — объём, проданный МИМО узоров (продажи из узора уже учтены в
 * остатке самого узора, приписка про них была бы ложной).
 */
export function patternsVolumeNote(args: {
  hasPatterns: boolean;
  volumeSoldSlabs: number;
  volumeSoldAreaM2: number;
  holdSlabs: number;
  holdAreaM2: number;
  locale?: Locale;
}): string {
  if (!args.hasPatterns) return "";
  const hasVolume =
    args.volumeSoldSlabs > 0 ||
    args.volumeSoldAreaM2 > 0.0005 ||
    args.holdSlabs > 0 ||
    args.holdAreaM2 > 0.0005;
  return hasVolume ? prodazhaDict[args.locale ?? "ru"].patternsNote : "";
}
