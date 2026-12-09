// «Все этикетки склада» — перепечатать QR на всё, что физически лежит на складе
// (например, после переезда на свой домен, чтобы на бумаге был новый адрес).
//
// Что печатаем (как при приёмке, src/app/priemka/page.tsx):
//  • партия без узоров — её код, если есть свободный остаток (§3, та же формула,
//    что в остатках: freeRemainderFromAggregate);
//  • узор — его код, пока в нём остались не выделенные в плиты плиты;
//  • плита и бой/остаток — их коды, пока они на складе (в наличии, в брони,
//    на витрине, возврат). Проданные, выданные образцами и разбитые — нет.
// Порядок: по названию камня и дате прихода, внутри партии — партия/узоры,
// затем её плиты и бой. Так этикетки удобно раскладывать по местам.
import type { PrismaClient, UnitStatus } from "@prisma/client";
import {
  EMPTY_AGGREGATE,
  freeRemainderFromAggregate,
  getBatchRemainders,
  type BatchRemainderAggregate,
} from "./batch-remainders";

/** Статусы, при которых камень лежит на складе и ему нужна этикетка. */
export const ON_SITE_STATUSES: readonly UnitStatus[] = ["AVAILABLE", "RESERVED", "SHOWROOM", "RETURNED"];

export interface ReprintBatch {
  id: string;
  code: string;
  slabsTotal: number | null;
  areaTotalM2: number | null;
  slabsAdjusted: number;
  areaAdjustedM2: number;
  slabsSoldDirect: number;
  areaSoldDirectM2: number;
  patterns: { id: string; code: string; slabsCount: number; slabsSold: number }[];
}

export interface ReprintInput {
  /** Уже упорядочены (камень, дата прихода). */
  batches: ReprintBatch[];
  /** batchId → агрегат выделенных плит/боя (для остатка партии). */
  aggregates: Map<string, BatchRemainderAggregate>;
  /** batchPatternId → сколько плит выделено из узора (в любом статусе). */
  separatedByPattern: Map<string, number>;
  /** Плиты и бой на складе: код + партия (null — без партии). */
  units: { code: string; batchId: string | null }[];
}

/** Чистая выборка кодов — без БД, для тестов. */
export function pickReprintCodes(input: ReprintInput): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (c: string) => {
    if (!seen.has(c)) {
      seen.add(c);
      out.push(c);
    }
  };
  const unitsByBatch = new Map<string | null, string[]>();
  for (const u of input.units) {
    const list = unitsByBatch.get(u.batchId) ?? [];
    list.push(u.code);
    unitsByBatch.set(u.batchId, list);
  }

  for (const b of input.batches) {
    if (b.patterns.length > 0) {
      for (const p of b.patterns) {
        const left = p.slabsCount - p.slabsSold - (input.separatedByPattern.get(p.id) ?? 0);
        if (left > 0) push(p.code);
      }
    } else {
      const free = freeRemainderFromAggregate(b, input.aggregates.get(b.id) ?? EMPTY_AGGREGATE);
      const hasStock =
        free.slabsFree !== null ? free.slabsFree > 0 : (free.areaFreeM2 ?? 0) > 0.0005;
      if (hasStock) push(b.code);
    }
    for (const c of unitsByBatch.get(b.id) ?? []) push(c);
    unitsByBatch.delete(b.id);
  }
  // Плиты/бой без партии (или партии нет в выборке) — в конце.
  for (const list of unitsByBatch.values()) for (const c of list) push(c);
  return out;
}

const num = (d: { toString(): string } | null): number | null => (d === null ? null : Number(d.toString()));

/** Все коды этикеток склада, в порядке печати. */
export async function loadAllStockCodes(db: PrismaClient): Promise<string[]> {
  const [batchRows, slabs, pieces, separated] = await Promise.all([
    db.batch.findMany({
      orderBy: [{ stoneType: { name: "asc" } }, { arrivedAt: "asc" }, { code: "asc" }],
      select: {
        id: true,
        code: true,
        slabsTotal: true,
        areaTotalM2: true,
        slabsAdjusted: true,
        areaAdjustedM2: true,
        slabsSoldDirect: true,
        areaSoldDirectM2: true,
        patterns: {
          orderBy: { createdAt: "asc" },
          select: { id: true, code: true, slabsCount: true, slabsSold: true },
        },
      },
    }),
    db.slab.findMany({
      where: { status: { in: [...ON_SITE_STATUSES] } },
      orderBy: [{ createdAt: "asc" }, { code: "asc" }],
      select: { code: true, batchId: true },
    }),
    db.piece.findMany({
      where: { status: { in: [...ON_SITE_STATUSES] } },
      orderBy: [{ createdAt: "asc" }, { code: "asc" }],
      select: { code: true, batchId: true },
    }),
    db.slab.groupBy({
      by: ["batchPatternId"],
      where: { batchPatternId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  const batches: ReprintBatch[] = batchRows.map((b) => ({
    ...b,
    areaTotalM2: num(b.areaTotalM2),
    areaAdjustedM2: num(b.areaAdjustedM2) ?? 0,
    areaSoldDirectM2: num(b.areaSoldDirectM2) ?? 0,
  }));
  const plain = batches.filter((b) => b.patterns.length === 0).map((b) => b.id);
  const aggregates = await getBatchRemainders(db, plain);
  const separatedByPattern = new Map<string, number>();
  for (const g of separated) {
    if (g.batchPatternId) separatedByPattern.set(g.batchPatternId, g._count._all);
  }
  return pickReprintCodes({
    batches,
    aggregates,
    separatedByPattern,
    units: [...slabs, ...pieces],
  });
}
