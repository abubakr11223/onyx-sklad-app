// QA D — продажа по площади (м²) рассинхронизировала счётчики плит и м²:
// после «10 м²» из 4 плит 250×200 (по 5 м²) проходила продажа ещё 4 плит
// (чек «4 пл. / 10 м²»), «Выкупить целиком» продавал фантомные плиты, а у
// смешанной партии всплывало «не разнесено: 2 пл. / 0 м²».
//
// Модель (ТЗ №19 §2 п.4, pattern-stock.ts / batch-remainders.physicalSlabsRemaining):
// продажа «только м²» снимает с мест floor(м² / S) плит и НЕ трогает счётчик
// плит — свободных плит не больше floor(свободно м² / S). Охрана продажи (в
// транзакции, под row-lock) теперь считает плиты по этому числу.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    userFindUnique: fn(),
    batchFindUnique: fn(),
    batchUpdateMany: fn(),
    reservationUpdateMany: fn(),
    saleCreate: fn(),
    patternCount: fn(),
    patternFindMany: fn(),
    patternUpdateMany: fn(),
    slabGroupBy: fn(),
    pieceGroupBy: fn(),
    reservationFindMany: fn(),
    sampleFindMany: fn(),
    locationFindMany: fn(),
    locationFindUnique: fn(),
    locationUpdate: fn(),
    debtCreate: fn(),
    queryRaw: fn(),
    auditCreate: fn(),
    shipmentCreate: fn(),
  };
});

const tx = {
  user: { findUnique: M.userFindUnique },
  batch: { findUnique: M.batchFindUnique, updateMany: M.batchUpdateMany },
  reservation: { updateMany: M.reservationUpdateMany, findMany: M.reservationFindMany },
  sample: { findMany: M.sampleFindMany },
  saleRecord: { create: M.saleCreate },
  batchPattern: {
    count: M.patternCount,
    findMany: M.patternFindMany,
    updateMany: M.patternUpdateMany,
  },
  slab: { groupBy: M.slabGroupBy },
  piece: { groupBy: M.pieceGroupBy },
  batchLocation: {
    findMany: M.locationFindMany,
    findUnique: M.locationFindUnique,
    update: M.locationUpdate,
  },
  payment: { create: vi.fn(), groupBy: async () => [] },
  debt: { create: M.debtCreate },
  shipment: { create: M.shipmentCreate },
  auditLog: { create: M.auditCreate },
  $queryRaw: M.queryRaw,
};

vi.mock("@/lib/db", () => ({
  db: { $transaction: (cb: (t: unknown) => Promise<unknown>) => cb(tx) },
}));

import { sellBatchVolume, sellWholeBatch } from "@/lib/sales";
import {
  loadPatternStock,
  physicalBatchFree,
  splitBatchByPatterns,
} from "@/lib/pattern-stock";

beforeEach(() => {
  Object.values(M).forEach((f) => f.mockReset());
  M.userFindUnique.mockResolvedValue({ id: "mgr1", role: "MANAGER", isActive: true });
  M.patternCount.mockResolvedValue(0);
  M.patternFindMany.mockResolvedValue([]);
  M.patternUpdateMany.mockResolvedValue({ count: 1 });
  M.slabGroupBy.mockResolvedValue([]);
  M.pieceGroupBy.mockResolvedValue([]);
  M.reservationFindMany.mockResolvedValue([]);
  M.sampleFindMany.mockResolvedValue([]);
  M.locationFindMany.mockResolvedValue([]);
  M.batchUpdateMany.mockResolvedValue({ count: 1 });
  M.saleCreate.mockResolvedValue({ id: "sale1" });
  M.auditCreate.mockResolvedValue({});
  M.queryRaw.mockResolvedValue([]);
  M.shipmentCreate.mockResolvedValue({ id: "ship1" });
});

/** QA-партия: 4 плиты 250×200 (5 м²) = 20 м², уже продано 10 м² «только площадью». */
function batchAfterAreaSale(over: Record<string, unknown> = {}) {
  return {
    id: "b1",
    needsCheck: false,
    slabsTotal: 4,
    areaTotalM2: 20,
    slabsAdjusted: 0,
    areaAdjustedM2: 0,
    slabsSoldDirect: 0,
    areaSoldDirectM2: 10,
    lengthMm: 250,
    widthMm: 200,
    slabs: [],
    pieces: [],
    reservations: [],
    samples: [],
    ...over,
  };
}

const SALE = {
  batchId: "b1",
  qtyAreaM2: null as number | null,
  customerName: "Оптовик",
  managerId: "mgr1",
};

const DARK = {
  id: "dark",
  batchId: "b1",
  description: "тёмный",
  lengthMm: 300,
  widthMm: 200,
  thicknessMm: null,
  slabsCount: 3,
  areaM2: 18,
  areaManual: false,
  slabsSold: 0,
  areaSoldM2: 6.5,
};
const LIGHT = {
  ...DARK,
  id: "light",
  description: "светлый",
  lengthMm: 250,
  slabsCount: 5,
  areaM2: 25,
  slabsSold: 2,
  areaSoldM2: 10,
};

describe("QA D — physicalBatchFree (§2 п.4)", () => {
  it("однородная: 4 плиты по счётчику, 10 м² → физически 2 плиты", () => {
    expect(physicalBatchFree({ slabsFree: 4, areaFreeM2: 10 }, [], 5)).toEqual({
      slabsFree: 2,
      areaFreeM2: 10,
    });
  });
  it("продали 6,5 м² из 4×5 м² → 2 целых плиты (13,5 м²)", () => {
    expect(physicalBatchFree({ slabsFree: 4, areaFreeM2: 13.5 }, [], 5).slabsFree).toBe(2);
  });
  it("площадь ≈0 → 0 плит (не «2 пл. / 0,001 м²»)", () => {
    expect(physicalBatchFree({ slabsFree: 2, areaFreeM2: 0.001 }, [], 5).slabsFree).toBe(0);
  });
  it("усечение площади при продаже плитами не теряет плиту (S = 20/3)", () => {
    // продали 1 плиту: списано floor(6,6667×1000)/1000 = 6,666 → остаток 13,334
    expect(
      physicalBatchFree({ slabsFree: 2, areaFreeM2: 13.334 }, [], 20 / 3).slabsFree,
    ).toBe(2);
  });
  it("без учёта м² / без S / без учёта плит — как было", () => {
    expect(physicalBatchFree({ slabsFree: 4, areaFreeM2: null }, [], 5).slabsFree).toBe(4);
    expect(physicalBatchFree({ slabsFree: 4, areaFreeM2: 10 }, [], 0).slabsFree).toBe(4);
    expect(
      physicalBatchFree({ slabsFree: null, areaFreeM2: 10 }, [], 5).slabsFree,
    ).toBeNull();
  });
  it("смешанная партия: минус плиты, «съеденные» узорами по площади", () => {
    expect(
      physicalBatchFree(
        { slabsFree: 6, areaFreeM2: 26.5 },
        [{ areaShortSlabs: 0 }, { areaShortSlabs: 2 }],
        5.375,
      ),
    ).toEqual({ slabsFree: 4, areaFreeM2: 26.5 });
  });
});

describe("QA D — sellBatchVolume: продажа плит после продажи м² (server guard)", () => {
  it("после 10 м² продать 4 плиты нельзя → INSUFFICIENT_REMAINDER, ничего не пишется", async () => {
    M.batchFindUnique.mockResolvedValue(batchAfterAreaSale());
    const res = await sellBatchVolume({ ...SALE, qtySlabs: 4 });
    expect(res.ok).toBe(false);
    expect((res as { error: { code: string } }).error.code).toBe(
      "INSUFFICIENT_REMAINDER",
    );
    expect(M.batchUpdateMany).not.toHaveBeenCalled();
    expect(M.saleCreate).not.toHaveBeenCalled();
  });

  it("3 плиты тоже нельзя (физически осталось 2)", async () => {
    M.batchFindUnique.mockResolvedValue(batchAfterAreaSale());
    const res = await sellBatchVolume({ ...SALE, qtySlabs: 3 });
    expect(res.ok).toBe(false);
    expect(M.batchUpdateMany).not.toHaveBeenCalled();
  });

  it("2 плиты можно: slabsSoldDirect +2, площадь +10 → партия сходится в 0/0", async () => {
    M.batchFindUnique.mockResolvedValue(batchAfterAreaSale());
    const res = await sellBatchVolume({ ...SALE, qtySlabs: 2 });
    expect(res.ok).toBe(true);
    const upd = M.batchUpdateMany.mock.calls[0][0];
    expect(upd.data.slabsSoldDirect).toEqual({ increment: 2 });
    expect(upd.data.areaSoldDirectM2).toEqual({ increment: "10.000" });
  });

  it("большая партия: 2 плиты по счётчику, но м² ≈0 → «2 пл. / 0,001 м²» отклоняется", async () => {
    M.batchFindUnique.mockResolvedValue(
      batchAfterAreaSale({
        slabsTotal: 20,
        areaTotalM2: 100,
        slabsSoldDirect: 18,
        areaSoldDirectM2: 99.999,
      }),
    );
    const res = await sellBatchVolume({ ...SALE, qtySlabs: 2 });
    expect(res.ok).toBe(false);
    expect(M.batchUpdateMany).not.toHaveBeenCalled();
  });

  it("продажа м² по-прежнему ограничена свободной площадью", async () => {
    M.batchFindUnique.mockResolvedValue(batchAfterAreaSale());
    expect((await sellBatchVolume({ ...SALE, qtySlabs: null, qtyAreaM2: 10 })).ok).toBe(true);
    expect(
      (await sellBatchVolume({ ...SALE, qtySlabs: null, qtyAreaM2: 10.5 })).ok,
    ).toBe(false);
  });
});

describe("QA D — sellWholeBatch после продажи м²", () => {
  const WHOLE = { batchId: "b1", customerName: "Оптовик", managerId: "mgr1" };

  it("однородная: «целиком» уносит 2 плиты + 10 м², а не 4 плиты", async () => {
    M.batchFindUnique.mockResolvedValue(batchAfterAreaSale());
    const res = await sellWholeBatch(WHOLE);
    expect(res.ok).toBe(true);
    const upd = M.batchUpdateMany.mock.calls[0][0];
    expect(upd.data.slabsSoldDirect).toEqual({ increment: 2 });
    expect(upd.data.areaSoldDirectM2).toEqual({ increment: "10.000" });
  });

  it("смешанная (данные QA): узор 3×6 м² продал 6,5 м² — фантомных плит «не разнесено» нет", async () => {
    // Партия 8 плит / 43 м²: светлый 5×5 м² (продано 2 пл. / 10 м²),
    // тёмный 3×6 м² (продано 6,5 м²). Счётчик партии: 6 плит / 26,5 м².
    M.batchFindUnique.mockResolvedValue(
      batchAfterAreaSale({
        slabsTotal: 8,
        areaTotalM2: 43,
        slabsSoldDirect: 2,
        areaSoldDirectM2: 16.5,
      }),
    );
    M.patternFindMany.mockResolvedValue([LIGHT, DARK]);
    const res = await sellWholeBatch(WHOLE);
    expect(res.ok).toBe(true);
    // 3 светлых + 1 целая тёмная = 4 плиты (а не 6: 2 фантома «не разнесено»).
    expect(M.batchUpdateMany.mock.calls[0][0].data.slabsSoldDirect).toEqual({
      increment: 4,
    });
    const created = M.shipmentCreate.mock.calls[0][0].data.lines.create;
    const lines = (Array.isArray(created) ? created : [created]) as {
      batchPatternId: string | null;
    }[];
    expect(lines.every((l) => l.batchPatternId !== null)).toBe(true);
  });
});

describe("QA D — смешанная партия: «не разнесено по узорам» без фантома", () => {
  it("loadPatternStock: узор 3×6 м² после 6,5 м² — свободно 1 плита, areaShortSlabs = 2", async () => {
    M.patternFindMany.mockResolvedValue([DARK]);
    const ps = (await loadPatternStock(tx as never, ["b1"])).get("dark")!;
    // 11,5 м² = 1 целая плита 6 м² + обрезок 5,5 м² разрезанной плиты (§2 п.4).
    expect(ps.slabsFree).toBe(1);
    expect(ps.areaFreeM2).toBeCloseTo(11.5, 3);
    expect(ps.areaShortSlabs).toBe(2);
  });

  it("splitBatchByPatterns: партия 6 пл. / 26,5 м², узоры 3+1 пл. → не разнесено 0", () => {
    const hold = { slabs: 0, areaM2: 0 };
    const s = splitBatchByPatterns({
      batchFree: { slabs: 6, areaM2: 26.5 },
      batchHold: { slabs: 0, areaM2: 0 },
      patterns: [
        { slabsFree: 3, areaFreeM2: 15, hold, areaShortSlabs: 0 },
        { slabsFree: 1, areaFreeM2: 11.5, hold, areaShortSlabs: 2 },
      ],
    });
    expect(s.unassignedFree).toEqual({ slabs: 0, areaM2: 0 });
    expect(s.totalFree.slabs).toBe(4);
  });
});
