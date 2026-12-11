// «Карта склада» — что физически лежит в ячейке (блок + ориентир).
//
// Камень на месте хранится в двух видах:
//   • «масса» партии — BatchLocation (slabsHere / areaHereM2);
//   • отдельная плита — Slab со СВОИМ block/landmark. Выделение плиты и перевод
//     партии в поштучный учёт (slab-tracking.ts) уменьшают счётчики BatchLocation,
//     поэтому у поштучной партии «масса» = 0, а весь камень — в плитах.
// Карта складывает оба источника: иначе поштучная партия видна строкой без
// количества. Формула остатка (inventory.ts §3) не трогается — здесь только
// «где лежит», а не «сколько свободно».

/** Статусы плиты, при которых она физически лежит на складе на своём месте. */
export const SLAB_ON_PLACE_STATUSES = ["AVAILABLE", "RESERVED", "RETURNED"] as const;

/** Сколько строк камня показывать в ячейке карты, пока её не раскрыли. */
export const MAP_CELL_LIMIT = 6;

export interface MapMassRow {
  block: string;
  landmark: string;
  batchId: string;
  batchPatternId: string | null;
  /** Batch.trackSlabs — партия ведётся поштучно. */
  tracked: boolean;
  slabsHere: number | null;
  areaHereM2: number | null;
}

export interface MapSlabGroup {
  block: string;
  landmark: string;
  batchId: string;
  batchPatternId: string | null;
  /** Плит на месте. */
  count: number;
  /** Σ areaM2 плит с известной площадью. */
  areaSum: number;
}

export interface MapCellRow {
  block: string;
  landmark: string;
  batchId: string;
  batchPatternId: string | null;
  slabsHere: number | null;
  areaHereM2: number | null;
}

const AREA_EPS = 0.0005;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * Строки карты: места партии + её плиты на тех же / своих местах.
 *
 * Плиты прибавляются к строке места той же партии и того же узора (или к
 * «весь приход», если строки узора нет). Строка места с НЕИЗВЕСТНЫМ числом
 * плит у обычной партии не трогается (сумма «? + 3» вводила бы в заблуждение) —
 * её плиты идут отдельной строкой. Пустая строка поштучной партии (все плиты
 * лежат в другом месте или ушли) на карту не попадает.
 */
export function mergeMapRows(
  mass: readonly MapMassRow[],
  slabGroups: readonly MapSlabGroup[],
): MapCellRow[] {
  type Row = MapCellRow & { tracked: boolean; fromSlabs: boolean };
  const rows: Row[] = mass.map((r) => ({
    block: r.block,
    landmark: r.landmark,
    batchId: r.batchId,
    batchPatternId: r.batchPatternId,
    slabsHere: r.slabsHere,
    areaHereM2: r.areaHereM2,
    tracked: r.tracked,
    fromSlabs: false,
  }));
  const cellKey = (r: { block: string; landmark: string; batchId: string }) =>
    `${r.block}\u0000${r.landmark.trim()}\u0000${r.batchId}`;
  const byCell = new Map<string, Row[]>();
  for (const r of rows) {
    const k = cellKey(r);
    const list = byCell.get(k);
    if (list) list.push(r);
    else byCell.set(k, [r]);
  }

  for (const g of slabGroups) {
    if (g.count <= 0) continue;
    const k = cellKey(g);
    const list = byCell.get(k) ?? [];
    const mergeable = (r: Row) => r.fromSlabs || r.tracked || r.slabsHere !== null;
    const target =
      list.find((r) => r.batchPatternId === g.batchPatternId && mergeable(r)) ??
      list.find((r) => r.batchPatternId === null && !r.fromSlabs && mergeable(r));
    if (target) {
      target.slabsHere = (target.slabsHere ?? 0) + g.count;
      if (g.areaSum > 0 || target.areaHereM2 !== null) {
        target.areaHereM2 = round3((target.areaHereM2 ?? 0) + g.areaSum);
      }
      continue;
    }
    const row: Row = {
      block: g.block,
      landmark: g.landmark,
      batchId: g.batchId,
      batchPatternId: g.batchPatternId,
      slabsHere: g.count,
      areaHereM2: g.areaSum > 0 ? round3(g.areaSum) : null,
      tracked: true,
      fromSlabs: true,
    };
    rows.push(row);
    list.push(row);
    byCell.set(k, list);
  }

  return rows
    .filter(
      (r) =>
        !r.tracked ||
        (r.slabsHere ?? 0) > 0 ||
        (r.areaHereM2 ?? 0) > AREA_EPS,
    )
    .map((r) => ({
      block: r.block,
      landmark: r.landmark,
      batchId: r.batchId,
      batchPatternId: r.batchPatternId,
      slabsHere: r.slabsHere,
      areaHereM2: r.areaHereM2,
    }));
}

/** Ключ ячейки в адресе карты (?cell=…): блок и ориентир ("" — без ориентира). */
export function mapCellParam(block: string, landmark: string): string {
  return `${block}~${landmark.trim()}`;
}

export interface MapStoneGroup<T> {
  stoneTypeId: string;
  /** Строки партий / узоров этого камня в ячейке, в исходном порядке. */
  items: T[];
  /** Σ плит; null — хотя бы у одной строки число плит неизвестно. */
  slabsHere: number | null;
  /** Σ м²; null — хотя бы у одной строки площадь неизвестна. */
  areaHereM2: number | null;
}

/**
 * Строки ячейки, собранные по камню: несколько партий одного камня в одной
 * ячейке — одна строка с итогом, партии — внутри. Порядок — по первому
 * появлению камня. Итог с неизвестным слагаемым не показываем («? + 3»).
 */
export function groupCellStones<
  T extends { stoneTypeId: string; slabsHere: number | null; areaHereM2: number | null },
>(stones: readonly T[]): MapStoneGroup<T>[] {
  const groups = new Map<string, MapStoneGroup<T>>();
  for (const s of stones) {
    const g = groups.get(s.stoneTypeId);
    if (!g) {
      groups.set(s.stoneTypeId, {
        stoneTypeId: s.stoneTypeId,
        items: [s],
        slabsHere: s.slabsHere,
        areaHereM2: s.areaHereM2,
      });
      continue;
    }
    g.items.push(s);
    g.slabsHere = g.slabsHere === null || s.slabsHere === null ? null : g.slabsHere + s.slabsHere;
    g.areaHereM2 =
      g.areaHereM2 === null || s.areaHereM2 === null ? null : round3(g.areaHereM2 + s.areaHereM2);
  }
  return [...groups.values()];
}
