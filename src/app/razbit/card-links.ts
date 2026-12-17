// Тендер ТЗ T-18 / T-19 — кнопки «Изменить форму» и «Разрезать по чертежу»
// на карточке плиты / куска (/k/<code>). Самостоятельный хелпер: карточка
// добавляет его результат в свои кнопки роли одной строкой.

import type { Locale } from "@/lib/i18n/locale";
import shapeDict from "@/i18n/shape";

const EDITABLE = new Set(["AVAILABLE", "RESERVED", "RETURNED", "SHOWROOM", "SAMPLE"]);
const CUTTABLE = new Set(["AVAILABLE", "RESERVED", "RETURNED"]);

export function shapeCardLinks(
  kind: string,
  ids: { slabId?: string | null; pieceId?: string | null },
  locale: Locale,
  /** Статус единицы: проданной / разделённой кнопки не показываем. */
  status?: string | null,
): { href: string; label: string }[] {
  const q =
    kind === "SLAB" && ids.slabId
      ? `slab=${encodeURIComponent(ids.slabId)}`
      : kind === "PIECE" && ids.pieceId
        ? `piece=${encodeURIComponent(ids.pieceId)}`
        : null;
  if (!q) return [];
  const t = shapeDict[locale].card;
  // Те же статусы, что проверяет запись (razbit-shape.ts: EDITABLE / CUTTABLE).
  const canEdit = !status || EDITABLE.has(status);
  const canCut = !status || CUTTABLE.has(status);
  return [
    // Правка 44 — сломанные углы плиты (тот же экран, режим углов).
    ...(canEdit && kind === "SLAB"
      ? [{ href: `/razbit/forma?${q}&mode=ugly`, label: locale === "uz" ? "Singan burchaklar" : "Сломанные углы" }]
      : []),
    ...(canEdit ? [{ href: `/razbit/forma?${q}`, label: t.editShape }] : []),
    ...(canCut ? [{ href: `/razbit/rez?${q}`, label: t.cut }] : []),
  ];
}
