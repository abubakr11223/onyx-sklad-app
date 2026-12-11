// Volume qty parsing for /prodazha (BATCH_VOLUME / PATTERN_VOLUME).
// Separated from intake parsePositiveDecimal so we can give clear UX messages
// for the common typo: spaces inside the area field (e.g. "55 12.5" from
// typing two numbers, or paste of a formatted string).
//
// CRITICAL: we do NOT strip internal spaces and re-parse. "55 12.5" must NOT
// become 5512.5 — that would silently sell far more m² than the user meant.

import { parsePositiveDecimal, parsePositiveInt } from "@/lib/validators/intake";
import type { Locale } from "@/lib/i18n/locale";
import salesLabels from "@/i18n/sales-labels";

/** Internal whitespace (regular + NBSP / thin space from Intl formatting). */
const INTERNAL_SPACE = /[\s\u00A0\u202F\u2009]/;

export type VolumeQtyParse =
  | { ok: true; qtySlabs: number | null; qtyAreaM2: number | null }
  | { ok: false; errors: Record<string, string> };

/**
 * Parse slab count + area for a volume sale.
 * Empty both → error. Invalid → field errors (never silent).
 */
export function parseVolumeQtyFields(
  rawSlabs: string,
  rawArea: string,
  locale: Locale = "ru",
): VolumeQtyParse {
  const L = salesLabels[locale];
  const errors: Record<string, string> = {};
  const slabsTrim = rawSlabs.trim();
  const areaTrim = rawArea.trim();

  let qtySlabs: number | null = null;
  let qtyAreaM2: number | null = null;

  if (slabsTrim !== "") {
    if (INTERNAL_SPACE.test(slabsTrim)) {
      errors.qtySlabs = L.v.slabsNoSpaces;
    } else {
      const qs = parsePositiveInt(slabsTrim);
      if (qs === undefined) {
        errors.qtySlabs = L.sale.slabsPositiveInt;
      } else {
        qtySlabs = qs;
      }
    }
  }

  if (areaTrim !== "") {
    if (INTERNAL_SPACE.test(areaTrim)) {
      // Explicit: do not collapse "55 12.5" → 5512.5
      errors.qtyAreaM2 = L.v.areaNoSpaces;
    } else {
      const qa = parsePositiveDecimal(areaTrim);
      // Площадь хранится с точностью 0,001 м²: «0,0004» округлилось бы до 0 и
      // записало продажу «0 м²» — такое количество отклоняем.
      const rounded = typeof qa === "number" ? Math.round(qa * 1000) / 1000 : qa;
      if (rounded === undefined || rounded === null || rounded <= 0) {
        errors.qtyAreaM2 = L.v.areaPositive;
      } else {
        qtyAreaM2 = rounded;
      }
    }
  }

  if (qtySlabs === null && qtyAreaM2 === null && Object.keys(errors).length === 0) {
    errors.qty = L.sale.volumeRequired;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, qtySlabs, qtyAreaM2 };
}

/**
 * Human-readable volume line for confirmation (same rules as the form).
 * Joins with " · " so two numbers never look like one broken value.
 */
export function formatVolumeQtyDisplay(
  qtySlabs: string,
  qtyAreaM2: string,
  locale: Locale = "ru",
): string {
  const t = salesLabels[locale];
  const parts = [
    qtySlabs.trim() && t.slabsTyped(qtySlabs.trim()),
    qtyAreaM2.trim() && `${qtyAreaM2.trim()} ${t.m2}`,
  ].filter(Boolean);
  return parts.join(" · ");
}
