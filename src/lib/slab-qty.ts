// Правка №32 (этап 1) — «плиты ⇄ м²» в формах количества (продажа, бронь,
// бронь по заявке, заявка дизайнера на объём). Чистые функции без React и БД:
//   • ввели плиты → м² = плиты × площадь одной плиты (подсказка);
//   • ввели м²    → плиты = м² / площадь плиты, ВСЕГДА вверх (51 м² при
//     3,09 м²/пл. = 16,5 → 17 плит: полплиты целой не продашь).
// Пересчитывается только ДРУГОЕ поле — то, что набирает человек, не трогаем.
//
// Что уходит на сервер: выведенное число плит — да (это и есть исправление);
// выведенные м² — нет (пусто, как раньше): площадь по плитам сервер считает
// сам (areaForSlabs / areaForHomogeneousSlabs — усечение и потолок остатка),
// поэтому прежняя логика списания и охраны остатка не меняется.

/** Какое поле человек правил последним (второе — вычислено). null — связи нет. */
export type QtySource = "slabs" | "area" | null;

export interface LinkedQty {
  qtySlabs: string;
  qtyAreaM2: string;
  source: QtySource;
}

/** Допуск на двоичную арифметику: 30,9 м² / 3,09 = 10 плит, а не 11. */
const SLAB_EPS = 1e-6;

function validUnit(unitAreaM2: number | null | undefined): number | null {
  return typeof unitAreaM2 === "number" && Number.isFinite(unitAreaM2) && unitAreaM2 > 0
    ? unitAreaM2
    : null;
}

/** «12» → 12; пусто / дробь / ноль / мусор → null. */
export function parseSlabCount(raw: string): number | null {
  const s = raw.trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** «12,5» / «12.5» → 12.5; пусто / ноль / мусор → null. */
export function parseAreaM2(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, "").replace(",", ".");
  // «12,» — человек ещё печатает дробь: уже 12.
  if (!/^\d+(\.\d*)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Сколько плит нужно на площадь: всегда вверх (51 / 3,09 → 17). */
export function slabsForAreaM2(areaM2: number, unitAreaM2: number): number | null {
  const unit = validUnit(unitAreaM2);
  if (unit === null || !Number.isFinite(areaM2) || areaM2 <= 0) return null;
  return Math.max(1, Math.ceil(areaM2 / unit - SLAB_EPS));
}

/** Площадь N плит (до 0,01 м² — подсказка в поле). */
export function areaM2ForSlabCount(slabs: number, unitAreaM2: number): number | null {
  const unit = validUnit(unitAreaM2);
  if (unit === null || !Number.isFinite(slabs) || slabs <= 0) return null;
  return Math.round(slabs * unit * 100) / 100;
}

/** 15.45 → «15,45»; 12 → «12» (как набирают в поле м²). */
export function formatAreaInput(n: number): string {
  return String(Math.round(n * 100) / 100).replace(".", ",");
}

/**
 * Человек набрал `raw` в поле `field`. Возвращает новые значения обоих полей:
 * набранное — как есть, второе — пересчитано (или пусто, если набранное не
 * число). Площадь плиты неизвестна → связи нет, второе поле не трогаем.
 */
export function editLinkedQty(
  prev: LinkedQty,
  field: "slabs" | "area",
  raw: string,
  unitAreaM2: number | null | undefined,
): LinkedQty {
  const unit = validUnit(unitAreaM2);
  if (unit === null) {
    return field === "slabs"
      ? { ...prev, qtySlabs: raw, source: null }
      : { ...prev, qtyAreaM2: raw, source: null };
  }
  if (field === "slabs") {
    const n = parseSlabCount(raw);
    const area = n === null ? null : areaM2ForSlabCount(n, unit);
    return { qtySlabs: raw, qtyAreaM2: area === null ? "" : formatAreaInput(area), source: "slabs" };
  }
  const a = parseAreaM2(raw);
  const slabs = a === null ? null : slabsForAreaM2(a, unit);
  return { qtySlabs: slabs === null ? "" : String(slabs), qtyAreaM2: raw, source: "area" };
}

/**
 * Площадь плиты сменилась (выбрали другую партию / узор): вычисленное поле
 * пересчитываем от набранного; без связи — всё как есть. Заранее заполнены
 * только м² (заявка дизайнера) — плиты считаем по ним (вверх).
 */
export function relinkQty(q: LinkedQty, unitAreaM2: number | null | undefined): LinkedQty {
  if (validUnit(unitAreaM2) === null) return q.source === null ? q : { ...q, source: null };
  if (q.source === null) {
    return q.qtySlabs.trim() === "" && parseAreaM2(q.qtyAreaM2) !== null
      ? editLinkedQty(q, "area", q.qtyAreaM2, unitAreaM2)
      : q;
  }
  return q.source === "slabs"
    ? editLinkedQty(q, "slabs", q.qtySlabs, unitAreaM2)
    : editLinkedQty(q, "area", q.qtyAreaM2, unitAreaM2);
}

/**
 * Что отправить на сервер: вычисленные м² — пусто (сервер считает площадь по
 * плитам сам, как раньше); всё остальное — как в полях.
 */
export function submittedQty(q: LinkedQty): { qtySlabs: string; qtyAreaM2: string } {
  return {
    qtySlabs: q.qtySlabs,
    qtyAreaM2: q.source === "slabs" ? "" : q.qtyAreaM2,
  };
}

/**
 * Средняя площадь плиты по партиям вида (Σ м² приёмки / Σ плит) — когда
 * конкретная партия не выбрана (заявка дизайнера на вид камня).
 */
export function averageSlabAreaM2(
  batches: readonly { slabsTotal: number | null; areaTotalM2: number | null }[],
): number | null {
  let slabs = 0;
  let area = 0;
  for (const b of batches) {
    if (b.slabsTotal && b.slabsTotal > 0 && b.areaTotalM2 && b.areaTotalM2 > 0) {
      slabs += b.slabsTotal;
      area += b.areaTotalM2;
    }
  }
  return slabs > 0 ? area / slabs : null;
}
