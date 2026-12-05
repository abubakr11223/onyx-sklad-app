// F1 — /poisk терял плиты смешанной партии вне узоров; каталог и Поиск должны
// совпадать. splitBatchByPatterns (pattern-stock.ts) — узоры + «не разнесено
// по узорам»; reconcileTypeWithPatterns (poisk-query.ts) — итог карточки вида.
import { describe, expect, it } from "vitest";
import {
  splitBatchByPatterns,
  type PatternStock,
} from "@/lib/pattern-stock";
import {
  buildTypeRows,
  formatUnassignedLine,
  reconcileTypeWithPatterns,
  type PoiskStoneTypeRow,
  type ReconcilePatternStock,
} from "@/lib/poisk-query";
import { stockLevelsFromBatches } from "@/lib/min-stock";
import {
  EMPTY_AGGREGATE,
  type BatchRemainderAggregate,
  type BatchReservationHold,
} from "@/lib/batch-remainders";

const NO_HOLD = { slabs: 0, areaM2: 0 };
type Pat = Pick<PatternStock, "slabsFree" | "areaFreeM2" | "hold">;
const pat = (slabsFree: number, areaFreeM2: number, hold = NO_HOLD): Pat => ({
  slabsFree,
  areaFreeM2,
  hold,
});

describe("F1 — splitBatchByPatterns", () => {
  it("смешанная партия: узор 6 пл. из 38 свободных → 32 пл. не разнесено", () => {
    const s = splitBatchByPatterns({
      batchFree: { slabs: 38, areaM2: 214.08 },
      batchHold: NO_HOLD,
      patterns: [pat(6, 31.92)],
    });
    expect(s.patternFree).toEqual({ slabs: 6, areaM2: 31.92 });
    expect(s.unassignedFree.slabs).toBe(32);
    expect(s.unassignedFree.areaM2).toBeCloseTo(182.16, 3);
    expect(s.totalFree.slabs).toBe(38);
    expect(s.totalFree.areaM2).toBeCloseTo(214.08, 3);
    expect(s.available.slabs).toBe(38);
    expect(s.unassignedAvailable.slabs).toBe(32);
  });

  it("партия полностью разнесена по узорам → не разнесено 0", () => {
    const s = splitBatchByPatterns({
      batchFree: { slabs: 38, areaM2: 214.08 },
      batchHold: NO_HOLD,
      patterns: [pat(8, 47.28), pat(30, 166.8)],
    });
    expect(s.unassignedFree).toEqual({ slabs: 0, areaM2: 0 });
    expect(s.totalFree.slabs).toBe(38);
    expect(s.totalFree.areaM2).toBeCloseTo(214.08, 3);
  });

  it("брони: партийные снимаются с итога, с «не разнесено» — только брони без узора", () => {
    // Бронь узора 2 пл. + бронь объёма без узора 3 пл. → партийная бронь 5.
    const s = splitBatchByPatterns({
      batchFree: { slabs: 20, areaM2: 100 },
      batchHold: { slabs: 5, areaM2: 25 },
      patterns: [pat(10, 50, { slabs: 2, areaM2: 10 })],
    });
    expect(s.unassignedFree).toEqual({ slabs: 10, areaM2: 50 });
    expect(s.patternAvailable).toEqual({ slabs: 8, areaM2: 40 });
    expect(s.unassignedAvailable).toEqual({ slabs: 7, areaM2: 35 });
    expect(s.available).toEqual({ slabs: 15, areaM2: 75 });
  });

  it("узоры больше партии (legacy) — итог = Σ узоров, не разнесено 0", () => {
    const s = splitBatchByPatterns({
      batchFree: { slabs: 19, areaM2: 39.7 },
      batchHold: NO_HOLD,
      patterns: [pat(12, 25.2), pat(8, 16.8)],
    });
    expect(s.unassignedFree).toEqual({ slabs: 0, areaM2: 0 });
    expect(s.totalFree.slabs).toBe(20);
    expect(s.totalFree.areaM2).toBeCloseTo(42, 3);
  });

  it("объём партии не ведётся (null) — итог = узоры", () => {
    const s = splitBatchByPatterns({
      batchFree: { slabs: null, areaM2: null },
      batchHold: NO_HOLD,
      patterns: [pat(4, 20)],
    });
    expect(s.totalFree).toEqual({ slabs: 4, areaM2: 20 });
    expect(s.unassignedFree).toEqual({ slabs: 0, areaM2: 0 });
  });

  it("отрицательный остаток узора в Σ не идёт", () => {
    const s = splitBatchByPatterns({
      batchFree: { slabs: 10, areaM2: 50 },
      batchHold: NO_HOLD,
      patterns: [pat(-2, -5), pat(6, 30)],
    });
    expect(s.patternFree).toEqual({ slabs: 6, areaM2: 30 });
    expect(s.unassignedFree).toEqual({ slabs: 4, areaM2: 20 });
  });
});

// ── Поиск vs каталог на живой форме данных (без БД) ──

function batchRow(id: string, slabsTotal: number, areaTotalM2: number) {
  return {
    id,
    slabsTotal,
    areaTotalM2: { toString: () => String(areaTotalM2) },
    slabsAdjusted: 0,
    areaAdjustedM2: { toString: () => "0" },
    slabsSoldDirect: 0,
    areaSoldDirectM2: { toString: () => "0" },
    _count: { patterns: 1 },
  };
}

/** Каталог: stockLevelsFromBatches — та же формула, что loadStockLevels. */
function catalogLevel(
  st: PoiskStoneTypeRow,
  remainders: Map<string, BatchRemainderAggregate>,
  holds: Map<string, BatchReservationHold>,
  separated: Map<string, { count: number; areaSum: number; nullAreaCount: number }>,
) {
  const levels = stockLevelsFromBatches(
    st.batches.map((b) => ({
      id: b.id,
      stoneTypeId: st.id,
      slabsTotal: b.slabsTotal,
      areaTotalM2: b.areaTotalM2,
      slabsAdjusted: b.slabsAdjusted,
      areaAdjustedM2: b.areaAdjustedM2,
      slabsSoldDirect: b.slabsSoldDirect,
      areaSoldDirectM2: b.areaSoldDirectM2,
    })),
    remainders,
    holds,
    separated,
  );
  return levels.get(st.id)!;
}

describe("F1 — reconcileTypeWithPatterns: Поиск = каталог", () => {
  // «Травертин Classic» из seed до исправления: партия 40 пл. / 220 м²,
  // выделенная плита №1 (5,32 м², RESERVED) и бой 0,6 м² — без узора;
  // единственный узор «Тёмные прожилки» 6 пл. / 31,92 м².
  const travertin: PoiskStoneTypeRow = {
    id: "trav",
    name: "Травертин Classic",
    rockType: "травертин",
    color: null,
    batches: [batchRow("b1", 40, 220)],
  };
  const remainders = new Map<string, BatchRemainderAggregate>([
    [
      "b1",
      { ...EMPTY_AGGREGATE, slabCount: 1, slabAreaSum: 5.32, pieceCount: 1, pieceAreaSum: 0.6 },
    ],
  ]);
  const patternStock = new Map<string, ReconcilePatternStock>([
    ["u1", { batchId: "b1", slabsFree: 6, areaFreeM2: 31.92, hold: NO_HOLD }],
  ]);

  it("воспроизведение: было 6 пл. / 31,92 м², стало 38 / 214,08 как в каталоге", () => {
    const [t0] = buildTypeRows([travertin], remainders, new Map(), new Map(), new Map());
    const t = reconcileTypeWithPatterns(t0, patternStock);
    const cat = catalogLevel(travertin, remainders, new Map(), new Map());
    expect(cat.slabs).toBe(38);
    expect(cat.areaM2).toBeCloseTo(214.08, 3);
    expect(t.slabsFreeSum).toBe(38); // раньше: 6 (Σ узоров заменяла партию)
    expect(t.areaFreeSum).toBeCloseTo(214.08, 3); // раньше: 31,92
    expect(t.slabsFreeSum).toBe(cat.slabs);
    expect(t.areaFreeSum).toBeCloseTo(cat.areaM2, 6);
    expect(t.unassigned?.slabs).toBe(32);
    expect(t.unassigned?.areaM2).toBeCloseTo(182.16, 3);
    expect(t.batchStock[0]).toMatchObject({ batchId: "b1", slabs: 38 });
  });

  it("с бронью объёма — итоги всё равно совпадают с каталогом", () => {
    const holds = new Map<string, BatchReservationHold>([
      ["b1", { reservedSlabs: 3, reservedAreaM2: 16.5 }],
    ]);
    const [t0] = buildTypeRows([travertin], remainders, holds, new Map(), new Map());
    const t = reconcileTypeWithPatterns(t0, patternStock);
    const cat = catalogLevel(travertin, remainders, holds, new Map());
    expect(t.slabsFreeSum).toBe(35);
    expect(t.slabsFreeSum).toBe(cat.slabs);
    expect(t.areaFreeSum).toBeCloseTo(cat.areaM2, 6);
    expect(t.reservedSlabsSum).toBe(3);
    expect(t.slabsTotalSum).toBe(38);
    // Бронь без узора съедает «не разнесено».
    expect(t.unassigned?.slabs).toBe(29);
  });

  it("выделенная AVAILABLE плита: итог Поиска + «отдельных плит» = каталог", () => {
    // Calacatta Gold: 25 пл. / 130 м², продано объёмом 2 пл. / 10,4 м²,
    // выделенная плита 5,2 м² (AVAILABLE) и остаток 1,16 м² — узоров нет.
    const calacatta: PoiskStoneTypeRow = {
      id: "cal",
      name: "Calacatta Gold",
      rockType: "мрамор",
      color: null,
      batches: [
        {
          ...batchRow("b2", 25, 130),
          slabsSoldDirect: 2,
          areaSoldDirectM2: { toString: () => "10.4" },
          _count: { patterns: 0 },
        },
      ],
    };
    const rem = new Map<string, BatchRemainderAggregate>([
      [
        "b2",
        { ...EMPTY_AGGREGATE, slabCount: 1, slabAreaSum: 5.2, pieceCount: 1, pieceAreaSum: 1.16 },
      ],
    ]);
    const separated = new Map([["b2", { count: 1, areaSum: 5.2, nullAreaCount: 0 }]]);
    const [t0] = buildTypeRows([calacatta], rem, new Map(), new Map([["cal", 1]]), new Map());
    const t = reconcileTypeWithPatterns(t0, new Map());
    const cat = catalogLevel(calacatta, rem, new Map(), separated);
    expect(t.slabsFreeSum).toBe(21);
    expect(t.countedSlabs).toBe(1); // строка «1 отдельная плита»
    expect(t.slabsFreeSum + t.countedSlabs).toBe(cat.slabs);
    expect(t.areaFreeSum + 5.2).toBeCloseTo(cat.areaM2, 6);
    expect(t.unassigned).toBeUndefined();
  });
});

describe("F1 — строка «не разнесено по узорам»", () => {
  it("RU и UZ", () => {
    expect(formatUnassignedLine({ slabs: 32, areaM2: 182.16 })).toBe(
      "не разнесено по узорам — 32 пл. · 182,2 м²",
    );
    expect(formatUnassignedLine({ slabs: 32, areaM2: 182.16 }, "uz")).toBe(
      "naqshlarga taqsimlanmagan — 32 plita · 182,2 m²",
    );
  });
  it("только м² / ничего — без пустых частей", () => {
    expect(formatUnassignedLine({ slabs: 0, areaM2: 1.2 })).toBe(
      "не разнесено по узорам — 1,2 м²",
    );
    expect(formatUnassignedLine({ slabs: 0, areaM2: 0 })).toBeNull();
    expect(formatUnassignedLine(undefined)).toBeNull();
  });
});
