// Тендер ТЗ §4.3.1 (T-21) — подсказка места при приёмке.
//
// Когда складчик выбрал вид камня, форма приёмки показывает чипы-подсказки:
//   1) блоки, где уже лежат партии этого вида (сначала — того же размера плиты);
//   2) затем блоки карты склада, у которых есть место (WarehouseBlock.isFull=false).
// Тап по чипу заполняет блок (и ориентир, если он известен) — ничего не
// навязывается, поле можно выбрать руками.
//
// Данные грузит loadPlaceHints (один запрос на страницу приёмки), решение —
// чистая suggestLocations (тестируется без БД).

import type { PrismaClient } from "@prisma/client";

/** Плиты «того же размера», если каждая сторона отличается не больше чем на 10 см. */
export const SIZE_TOLERANCE_CM = 10;
/** Сколько подсказок «где уже лежит этот камень» и «есть место» показывать. */
export const MAX_SAME_STONE = 3;
export const MAX_FREE = 2;

export interface PlaceHintEntry {
  block: string;
  landmark: string;
  /** Габарит плиты партии, см (Batch.lengthMm/widthMm — имя legacy). */
  lengthCm: number | null;
  widthCm: number | null;
  /** Сколько строк локаций с этим местом и размером. */
  count: number;
  /** Последняя приёмка в это место (ms). */
  lastAt: number;
}

export interface PlaceHintBlock {
  letter: string;
  isFull: boolean;
  landmarks: string[];
}

export interface PlaceHints {
  /** stoneTypeId → места, где лежат его партии. */
  byStone: Record<string, PlaceHintEntry[]>;
  /** Блоки карты склада в порядке экрана (sortOrder). */
  blocks: PlaceHintBlock[];
}

export const EMPTY_PLACE_HINTS: PlaceHints = { byStone: {}, blocks: [] };

export type SuggestionReason = "sameSize" | "sameStone" | "free";

export interface LocationSuggestion {
  block: string;
  /** Ориентир, если он есть в карте этого блока; иначе null (выбрать руками). */
  landmark: string | null;
  reason: SuggestionReason;
}

function num(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(String(v).trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Размер «тот же» (с поворотом плиты на 90°). */
export function similarSize(
  a: { lengthCm: number | null; widthCm: number | null },
  b: { lengthCm: number | null; widthCm: number | null },
  tol = SIZE_TOLERANCE_CM,
): boolean {
  if (a.lengthCm === null || a.widthCm === null || b.lengthCm === null || b.widthCm === null) {
    return false;
  }
  const close = (x: number, y: number) => Math.abs(x - y) <= tol;
  return (
    (close(a.lengthCm, b.lengthCm) && close(a.widthCm, b.widthCm)) ||
    (close(a.lengthCm, b.widthCm) && close(a.widthCm, b.lengthCm))
  );
}

/**
 * Подсказки места для вида камня. Без вида — пусто. Блоки, которых нет на
 * карте склада (старые записи) или помеченные «заполнен», в «где уже лежит»
 * не попадают: туда класть нельзя / некуда.
 */
export function suggestLocations(
  hints: PlaceHints,
  args: {
    stoneTypeId: string;
    lengthCm?: string | number | null;
    widthCm?: string | number | null;
  },
): LocationSuggestion[] {
  if (!args.stoneTypeId) return [];
  const grid = new Map(hints.blocks.map((b) => [b.letter, b]));
  const want = { lengthCm: num(args.lengthCm), widthCm: num(args.widthCm) };

  type Agg = {
    block: string;
    count: number;
    lastAt: number;
    sizeMatch: boolean;
    landmarks: Map<string, { count: number; lastAt: number }>;
  };
  const byBlock = new Map<string, Agg>();
  for (const e of hints.byStone[args.stoneTypeId] ?? []) {
    const g = grid.get(e.block);
    if (!g || g.isFull) continue;
    const a =
      byBlock.get(e.block) ??
      ({ block: e.block, count: 0, lastAt: 0, sizeMatch: false, landmarks: new Map() } as Agg);
    a.count += e.count;
    a.lastAt = Math.max(a.lastAt, e.lastAt);
    if (similarSize(e, want)) a.sizeMatch = true;
    if (e.landmark && g.landmarks.includes(e.landmark)) {
      const l = a.landmarks.get(e.landmark) ?? { count: 0, lastAt: 0 };
      l.count += e.count;
      l.lastAt = Math.max(l.lastAt, e.lastAt);
      a.landmarks.set(e.landmark, l);
    }
    byBlock.set(e.block, a);
  }

  const same = [...byBlock.values()]
    .sort(
      (x, y) =>
        Number(y.sizeMatch) - Number(x.sizeMatch) ||
        y.count - x.count ||
        y.lastAt - x.lastAt ||
        x.block.localeCompare(y.block),
    )
    .slice(0, MAX_SAME_STONE)
    .map<LocationSuggestion>((a) => {
      const best = [...a.landmarks.entries()].sort(
        (x, y) => y[1].count - x[1].count || y[1].lastAt - x[1].lastAt,
      )[0];
      return {
        block: a.block,
        landmark: best ? best[0] : null,
        reason: a.sizeMatch ? "sameSize" : "sameStone",
      };
    });

  const taken = new Set(same.map((s) => s.block));
  const free = hints.blocks
    .filter((b) => !b.isFull && !taken.has(b.letter))
    .slice(0, MAX_FREE)
    .map<LocationSuggestion>((b) => ({ block: b.letter, landmark: null, reason: "free" }));

  return [...same, ...free];
}

// ───────────────────────── Загрузка ─────────────────────────

/** Сколько последних строк локаций читать (склад — сотни партий, не миллионы). */
export const PLACE_HINT_SCAN = 3000;

export type PlaceHintsDb = Pick<PrismaClient, "warehouseBlock" | "batchLocation">;

/**
 * Подсказки для формы приёмки: блоки карты + где лежат партии каждого вида.
 * Пустые строки локаций (0 плит и 0 м² — место освобождено) не считаются.
 * Сбой чтения не ломает приёмку — подсказок просто нет.
 */
export async function loadPlaceHints(db: PlaceHintsDb): Promise<PlaceHints> {
  try {
    const [blocks, locs] = await Promise.all([
      db.warehouseBlock.findMany({
        orderBy: { sortOrder: "asc" },
        select: { letter: true, isFull: true, landmarks: { select: { number: true } } },
      }),
      db.batchLocation.findMany({
        where: {
          batch: { stoneType: { isArchived: false } },
          NOT: { AND: [{ slabsHere: 0 }, { OR: [{ areaHereM2: null }, { areaHereM2: 0 }] }] },
        },
        orderBy: { createdAt: "desc" },
        take: PLACE_HINT_SCAN,
        select: {
          block: true,
          landmark: true,
          createdAt: true,
          batch: { select: { stoneTypeId: true, lengthMm: true, widthMm: true } },
        },
      }),
    ]);
    const byStone: Record<string, PlaceHintEntry[]> = {};
    const index = new Map<string, PlaceHintEntry>();
    for (const l of locs) {
      const st = l.batch.stoneTypeId;
      const key = `${st}|${l.block}|${l.landmark}|${l.batch.lengthMm ?? ""}x${l.batch.widthMm ?? ""}`;
      const at = l.createdAt.getTime();
      const hit = index.get(key);
      if (hit) {
        hit.count += 1;
        hit.lastAt = Math.max(hit.lastAt, at);
        continue;
      }
      const e: PlaceHintEntry = {
        block: l.block,
        landmark: l.landmark,
        lengthCm: l.batch.lengthMm,
        widthCm: l.batch.widthMm,
        count: 1,
        lastAt: at,
      };
      index.set(key, e);
      (byStone[st] ??= []).push(e);
    }
    return {
      byStone,
      blocks: blocks.map((b) => ({
        letter: b.letter,
        isFull: b.isFull,
        landmarks: b.landmarks.map((x) => x.number),
      })),
    };
  } catch (err) {
    console.error("[priemka] place hints:", err);
    return EMPTY_PLACE_HINTS;
  }
}
