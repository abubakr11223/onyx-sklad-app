// W1-C — «Продажа по QR в шоу-руме».
//
// Менеджер сканирует QR на камне в шоу-руме (телефонная камера открывает
// /k/ONX-XXXXX) и жмёт «Продать». Продажа единицы со статусом SHOWROOM идёт
// ТОЛЬКО существующим путём шоу-рума: диалог ShowroomSellDialog →
// sellFromShowroomAction → sellUnit (SHOWROOM→SOLD + закрытие ShowroomPlacement
// в одной транзакции). Здесь — только ссылка на этот диалог и её разбор.
//
//   /shourum?sell=SLAB:<id>   — открыть диалог продажи этой плиты
//   /shourum?sell=PIECE:<id>  — того же куска боя / остатка
//
// Параметр из ссылки недоверенный: страница шоу-рума открывает диалог, только
// если единица реально стоит на витрине (есть в listShowroom) и у роли canSell.

export type ShowroomSellTarget = { targetType: "SLAB" | "PIECE"; unitId: string };

/** Ссылка «Продать» для единицы на витрине. */
export function showroomSellHref(targetType: "SLAB" | "PIECE", unitId: string): string {
  return `/shourum?sell=${encodeURIComponent(`${targetType}:${unitId}`)}`;
}

/** Разбор `?sell=` → единица или null (мусор, пусто, чужой тип). */
export function parseShowroomSellParam(
  raw: string | string[] | undefined | null,
): ShowroomSellTarget | null {
  const v = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
  const i = v.indexOf(":");
  if (i <= 0) return null;
  const targetType = v.slice(0, i);
  const unitId = v.slice(i + 1).trim();
  if (targetType !== "SLAB" && targetType !== "PIECE") return null;
  if (!unitId || unitId.length > 64 || !/^[A-Za-z0-9_-]+$/.test(unitId)) return null;
  return { targetType, unitId };
}

/**
 * Какой пункт витрины открыть сразу. null — параметра нет; `missing` — ссылка
 * есть, но камня на витрине уже нет (продан, возвращён) или роль не продаёт.
 */
export function pickShowroomSellItem<T extends { targetType: string; unitId: string }>(
  items: readonly T[],
  target: ShowroomSellTarget | null,
  canSell: boolean,
): { state: "none" } | { state: "missing" } | { state: "open"; item: T } {
  if (!target) return { state: "none" };
  if (!canSell) return { state: "missing" };
  const item = items.find(
    (it) => it.targetType === target.targetType && it.unitId === target.unitId,
  );
  return item ? { state: "open", item } : { state: "missing" };
}
