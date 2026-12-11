// Как назвать плиту в списке, чтобы её отличили от соседней.
//
// Номер плиты уникален только ВНУТРИ партии: у одного камня «Плита №3» есть в
// каждой партии, и строки броней / продаж / отгрузок выглядели одинаково.
// Сотрудники различают плиты по размеру и коду с этикетки (ONX-…), поэтому
// имя в списках — «Плита №3 · 276×148 см · ONX-QWAUQ».
// Чистый модуль (client-safe).

import { formatGabarit } from "@/lib/dimensions";
import type { Locale } from "@/lib/i18n/locale";

export interface SlabNameInput {
  label: string;
  /** Постоянный код плиты (этикетка / QR). */
  code?: string | null;
  /** Размеры в см (поля схемы исторически названы *Mm). */
  lengthMm?: number | null;
  widthMm?: number | null;
}

/** Prisma select под slabName — чтобы запросы не расходились с подписью. */
export const SLAB_NAME_SELECT = {
  label: true,
  code: true,
  lengthMm: true,
  widthMm: true,
} as const;

/** «Плита №3 · 276×148 см · ONX-QWAUQ» (без размера / кода — только то, что есть). */
export function slabName(slab: SlabNameInput, locale: Locale = "ru"): string {
  const size =
    slab.lengthMm != null && slab.widthMm != null
      ? formatGabarit(slab.lengthMm, slab.widthMm, null, locale)
      : null;
  return [slab.label, size, slab.code?.trim() || null].filter(Boolean).join(" · ");
}

/** «Травертин Classic — Плита №3 · 276×148 см · ONX-QWAUQ». */
export function stoneSlabName(stoneName: string, slab: SlabNameInput, locale: Locale = "ru"): string {
  return `${stoneName} — ${slabName(slab, locale)}`;
}
