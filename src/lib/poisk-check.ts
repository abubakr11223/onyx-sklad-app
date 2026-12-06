// «Требует проверки» — один набор для плитки на главной и списка /poisk?check=1.
//
// Аудит U1 (баг 4): плитка «Требует проверки» вела на обычный /poisk, где
// этих партий/плит/боя не видно. Теперь и счётчик, и список берут ОДНО условие
// (NEEDS_CHECK_WHERE) — число на плитке всегда равно числу строк в списке.
// Снимают пометку на карточке камня /kamen/<вид> (setNeedsCheck).

import type { PrismaClient } from "@prisma/client";

/** Условие пометки — одно на партии, плиты и бой/остатки. */
export const NEEDS_CHECK_WHERE = { needsCheck: true } as const;

/** Строк каждого вида в списке (дальше — «показаны первые N»). */
export const NEEDS_CHECK_LIST_LIMIT = 100;

export type NeedsCheckCounts = {
  batches: number;
  slabs: number;
  pieces: number;
  total: number;
};

type CountDb = {
  batch: Pick<PrismaClient["batch"], "count">;
  slab: Pick<PrismaClient["slab"], "count">;
  piece: Pick<PrismaClient["piece"], "count">;
};

/** Три count() одним Promise.all — без выборки строк. */
export async function countNeedsCheck(db: CountDb): Promise<NeedsCheckCounts> {
  const [batches, slabs, pieces] = await Promise.all([
    db.batch.count({ where: NEEDS_CHECK_WHERE }),
    db.slab.count({ where: NEEDS_CHECK_WHERE }),
    db.piece.count({ where: NEEDS_CHECK_WHERE }),
  ]);
  return { batches, slabs, pieces, total: batches + slabs + pieces };
}

export type NeedsCheckBatchRow = {
  id: string;
  code: string;
  arrivedAt: Date;
  stoneType: { id: string; name: string };
};
export type NeedsCheckSlabRow = {
  id: string;
  code: string;
  label: string;
  block: string;
  landmark: string;
  stoneType: { id: string; name: string };
};
export type NeedsCheckPieceRow = {
  id: string;
  code: string;
  kind: string;
  boundingLengthMm: number;
  boundingWidthMm: number;
  block: string;
  landmark: string;
  stoneType: { id: string; name: string };
};

export type NeedsCheckList = {
  counts: NeedsCheckCounts;
  batches: NeedsCheckBatchRow[];
  slabs: NeedsCheckSlabRow[];
  pieces: NeedsCheckPieceRow[];
};

/** Список для /poisk?check=1: счётчики + первые N строк каждого вида. */
export async function loadNeedsCheck(
  db: PrismaClient,
  limit: number = NEEDS_CHECK_LIST_LIMIT,
): Promise<NeedsCheckList> {
  const stoneType = { select: { id: true, name: true } } as const;
  const [counts, batches, slabs, pieces] = await Promise.all([
    countNeedsCheck(db),
    db.batch.findMany({
      where: NEEDS_CHECK_WHERE,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: limit,
      select: { id: true, code: true, arrivedAt: true, stoneType },
    }),
    db.slab.findMany({
      where: NEEDS_CHECK_WHERE,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: limit,
      select: { id: true, code: true, label: true, block: true, landmark: true, stoneType },
    }),
    db.piece.findMany({
      where: NEEDS_CHECK_WHERE,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: limit,
      select: {
        id: true,
        code: true,
        kind: true,
        boundingLengthMm: true,
        boundingWidthMm: true,
        block: true,
        landmark: true,
        stoneType,
      },
    }),
  ]);
  return { counts, batches, slabs, pieces };
}
