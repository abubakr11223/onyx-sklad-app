// Тендер ТЗ T-18 / T-19 — кнопки «Изменить форму» и «Разрезать по чертежу»
// на карточке плиты / куска (/k/<code>). Самостоятельный хелпер: карточка
// добавляет его результат в свои кнопки роли одной строкой.

import type { Locale } from "@/lib/i18n/locale";
import shapeDict from "@/i18n/shape";

export function shapeCardLinks(
  kind: string,
  ids: { slabId?: string | null; pieceId?: string | null },
  locale: Locale,
): { href: string; label: string }[] {
  const q =
    kind === "SLAB" && ids.slabId
      ? `slab=${encodeURIComponent(ids.slabId)}`
      : kind === "PIECE" && ids.pieceId
        ? `piece=${encodeURIComponent(ids.pieceId)}`
        : null;
  if (!q) return [];
  const t = shapeDict[locale].card;
  return [
    { href: `/razbit/forma?${q}`, label: t.editShape },
    { href: `/razbit/rez?${q}`, label: t.cut },
  ];
}
