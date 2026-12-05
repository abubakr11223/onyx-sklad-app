// W10-A — правка партии после настоящей продажи.
// Продажа / бой / выделение плиты уменьшают slabsHere/areaHereM2 локаций
// (takeFromLocationsInTx), поэтому сверка раскладки в правке идёт с ОСТАТКОМ
// (freeRemainderFromAggregate у однородной партии, computePatternFree по
// каждому узору), а не с итогом приёмки. Раньше любая правка после продажи
// падала с «Разложено 7 из 10 плит».
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    queryRaw: fn(),
    batchFindUnique: fn(),
    batchUpdateMany: fn(),
    patternUpdateMany: fn(),
    patternFindMany: fn(),
    slabGroupBy: fn(),
    pieceGroupBy: fn(),
    reservationFindMany: fn(),
    sampleFindMany: fn(),
    locationFindMany: fn(),
    locationDeleteMany: fn(),
    locationUpdate: fn(),
    locationCreate: fn(),
    photoRequestFindMany: fn(),
    auditCreate: fn(),
    getRemainders: fn(),
    getHolds: fn(),
  };
});

const tx = {
  $queryRaw: M.queryRaw,
  batch: { findUnique: M.batchFindUnique, updateMany: M.batchUpdateMany },
  batchPattern: { updateMany: M.patternUpdateMany, findMany: M.patternFindMany },
  slab: { groupBy: M.slabGroupBy },
  piece: { groupBy: M.pieceGroupBy },
  reservation: { findMany: M.reservationFindMany },
  sample: { findMany: M.sampleFindMany },
  batchLocation: {
    findMany: M.locationFindMany,
    deleteMany: M.locationDeleteMany,
    update: M.locationUpdate,
    create: M.locationCreate,
  },
  photo: { create: vi.fn(), updateMany: vi.fn() },
  photoRequest: { findMany: M.photoRequestFindMany, updateMany: vi.fn() },
  auditLog: { create: M.auditCreate },
};

vi.mock("@/lib/db", () => ({
  db: { $transaction: (cb: (t: unknown) => Promise<unknown>) => cb(tx) },
}));

vi.mock("@/lib/batch-remainders", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/batch-remainders")>();
  return {
    ...actual,
    getBatchRemainders: M.getRemainders,
    getBatchReservationHolds: M.getHolds,
  };
});

import { applyBatchEdit, type BatchEditInput } from "@/lib/batch-edit";
import { EMPTY_AGGREGATE, EMPTY_HOLD } from "@/lib/batch-remainders";

const dec = (v: number | string) => ({ toString: () => String(v) });

beforeEach(() => {
  Object.values(M).forEach((f) => f.mockReset());
  M.queryRaw.mockResolvedValue([]);
  M.batchUpdateMany.mockResolvedValue({ count: 1 });
  M.patternUpdateMany.mockResolvedValue({ count: 1 });
  M.slabGroupBy.mockResolvedValue([]);
  M.pieceGroupBy.mockResolvedValue([]);
  M.reservationFindMany.mockResolvedValue([]);
  M.sampleFindMany.mockResolvedValue([]);
  M.locationFindMany.mockResolvedValue([]);
  M.locationDeleteMany.mockResolvedValue({ count: 0 });
  M.locationUpdate.mockResolvedValue({});
  M.locationCreate.mockResolvedValue({ id: "l-new" });
  M.photoRequestFindMany.mockResolvedValue([]);
  M.auditCreate.mockResolvedValue({});
  M.getRemainders.mockResolvedValue(new Map([["b1", { ...EMPTY_AGGREGATE }]]));
  M.getHolds.mockResolvedValue(new Map([["b1", { ...EMPTY_HOLD }]]));
});

// ── однородная партия: 10 плит 280×160 = 44,8 м², продано 3 (13,44 м²),
// в локации осталось 7 / 31,36 — ровно как после sellBatchVolume. ──

function uniformRow(over: Record<string, unknown> = {}) {
  return {
    id: "b1",
    stoneTypeId: "st1",
    slabsTotal: 10,
    areaTotalM2: dec(44.8),
    areaManual: false,
    slabsAdjusted: 0,
    areaAdjustedM2: dec(0),
    slabsSoldDirect: 3,
    areaSoldDirectM2: dec(13.44),
    lengthMm: 280,
    widthMm: 160,
    thicknessMm: dec(2),
    supplierNote: "TR-1",
    arrivedAt: new Date("2026-12-01T12:00:00.000Z"),
    stoneType: { name: "Calacatta Gold" },
    patterns: [],
    locations: [
      { id: "l1", block: "A", landmark: "1", slabsHere: 7, areaHereM2: dec(31.36), batchPatternId: null },
    ],
    ...over,
  };
}

function uniformInput(over: Partial<BatchEditInput> = {}): BatchEditInput {
  return {
    batchId: "b1",
    expected: {
      slabsTotal: 10,
      areaTotalM2: 44.8,
      slabsSoldDirect: 3,
      areaSoldDirectM2: 13.44,
      lengthMm: 280,
      widthMm: 160,
      thicknessMm: 2,
      supplierNote: "TR-1",
      arrivedAtIso: "2026-12-01",
    },
    slabsTotal: 10,
    areaTotalM2: 44.8,
    lengthMm: 280,
    widthMm: 160,
    thicknessMm: 2,
    supplierNote: "TR-1 исправлено",
    arrivedAt: new Date("2026-12-01T12:00:00.000Z"),
    locations: [
      { id: "l1", block: "A", landmark: "1", slabsHere: 7, areaHereM2: 31.36, batchPatternId: null },
    ],
    patterns: [],
    actorId: "u1",
    canEditQuantity: false,
    ...over,
  };
}

describe("W10-A — однородная партия после продажи", () => {
  it("склад правит только поставщика после продажи 3 плит → сохраняется", async () => {
    M.batchFindUnique.mockResolvedValue(uniformRow());
    const res = await applyBatchEdit(uniformInput());
    expect(res.changes.map((c) => c.field)).toEqual(["supplierNote"]);
    expect(M.batchUpdateMany).toHaveBeenCalledTimes(1);
  });

  it("локации = остаток (7 из 10) → сохраняется; сумма ≠ остатку → понятная ошибка «(остаток)»", async () => {
    M.batchFindUnique.mockResolvedValue(uniformRow());
    await expect(
      applyBatchEdit(
        uniformInput({
          locations: [
            { id: "l1", block: "A", landmark: "1", slabsHere: 4, areaHereM2: null, batchPatternId: null },
            { id: null, block: "A", landmark: "1", slabsHere: 3, areaHereM2: null, batchPatternId: null },
          ],
        }),
      ),
    ).resolves.toMatchObject({ batchId: "b1" });

    M.batchUpdateMany.mockClear();
    await expect(
      applyBatchEdit(
        uniformInput({
          locations: [
            { id: "l1", block: "A", landmark: "1", slabsHere: 5, areaHereM2: null, batchPatternId: null },
          ],
        }),
      ),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
      field: "locations",
      message: "Разложено 5 из 7 плит (остаток) — по локациям должно быть столько, сколько осталось",
    });
    expect(M.batchUpdateMany).not.toHaveBeenCalled();
  });

  it("м² по локациям сверяются с остатком м² (44,8 − 13,44 = 31,36)", async () => {
    M.batchFindUnique.mockResolvedValue(uniformRow());
    await expect(
      applyBatchEdit(
        uniformInput({
          locations: [
            { id: "l1", block: "A", landmark: "1", slabsHere: 7, areaHereM2: 44.8, batchPatternId: null },
          ],
        }),
      ),
    ).rejects.toMatchObject({
      message: "По локациям 44,80 м², а осталось 31,36 м² — суммы должны сойтись",
    });
  });

  it("владелец увеличил итог до 12 → в локациях должно быть 12 − 3 = 9", async () => {
    M.batchFindUnique.mockResolvedValue(uniformRow());
    const owner = { canEditQuantity: true, slabsTotal: 12, areaTotalM2: 53.76, areaManual: false };
    await expect(
      applyBatchEdit(
        uniformInput({
          ...owner,
          locations: [
            { id: "l1", block: "A", landmark: "1", slabsHere: 9, areaHereM2: null, batchPatternId: null },
          ],
        }),
      ),
    ).resolves.toMatchObject({ batchId: "b1" });
    await expect(
      applyBatchEdit(uniformInput(owner)),
    ).rejects.toMatchObject({ message: expect.stringMatching(/^Разложено 7 из 9 плит \(остаток\)/) });
  });

  it("выделенная плита и бой тоже ушли из локаций: 10 − 3 − 1 − 1 = 5", async () => {
    M.batchFindUnique.mockResolvedValue(
      uniformRow({
        locations: [
          { id: "l1", block: "A", landmark: "1", slabsHere: 5, areaHereM2: dec(22.4), batchPatternId: null },
        ],
      }),
    );
    M.getRemainders.mockResolvedValue(
      new Map([
        ["b1", { ...EMPTY_AGGREGATE, slabCount: 1, slabAreaSum: 4.48, pieceCount: 1, pieceAreaSum: 4.48 }],
      ]),
    );
    await expect(
      applyBatchEdit(
        uniformInput({
          locations: [
            { id: "l1", block: "A", landmark: "1", slabsHere: 5, areaHereM2: 22.4, batchPatternId: null },
          ],
        }),
      ),
    ).resolves.toMatchObject({ batchId: "b1" });
  });

  it("бронь лежит на месте — остаток для локаций без вычета брони", async () => {
    M.batchFindUnique.mockResolvedValue(uniformRow());
    M.getHolds.mockResolvedValue(new Map([["b1", { reservedSlabs: 2, reservedAreaM2: 8.96 }]]));
    await expect(applyBatchEdit(uniformInput())).resolves.toMatchObject({ batchId: "b1" });
  });

  it("UZ: текст ошибки из словаря", async () => {
    M.batchFindUnique.mockResolvedValue(uniformRow());
    await expect(
      applyBatchEdit(
        uniformInput({
          locale: "uz",
          locations: [
            { id: "l1", block: "A", landmark: "1", slabsHere: 5, areaHereM2: null, batchPatternId: null },
          ],
        }),
      ),
    ).rejects.toMatchObject({ message: expect.stringMatching(/^5 \/ 7 plita joylashtirildi \(qoldiq\)/) });
  });
});

// ── партия с узорами: p1 5 пл. 280×160 (22,4 м²), продано 2 (8,96 м²);
// p2 4 пл. 300×180 (21,6 м²). Локации: p1 — 3, p2 — 4 (как после продажи). ──

function pat(id: string, slabs: number, area: number, l: number, w: number, over: Record<string, unknown> = {}) {
  return {
    id,
    description: `Узор ${id}`,
    thicknessMm: dec(2),
    lengthMm: l,
    widthMm: w,
    slabsCount: slabs,
    areaM2: dec(area),
    areaManual: false,
    slabsSold: 0,
    areaSoldM2: dec(0),
    code: `ONX-${id}`,
    photos: [],
    ...over,
  };
}

function multiRow(over: Record<string, unknown> = {}) {
  return {
    id: "b1",
    stoneTypeId: "st1",
    slabsTotal: 9,
    areaTotalM2: dec(44),
    areaManual: false,
    slabsAdjusted: 0,
    areaAdjustedM2: dec(0),
    slabsSoldDirect: 2,
    areaSoldDirectM2: dec(8.96),
    lengthMm: null,
    widthMm: null,
    thicknessMm: null,
    supplierNote: null,
    arrivedAt: new Date("2026-12-01T12:00:00.000Z"),
    stoneType: { name: "Calacatta Gold" },
    patterns: [
      pat("p1", 5, 22.4, 280, 160, { slabsSold: 2, areaSoldM2: dec(8.96) }),
      pat("p2", 4, 21.6, 300, 180),
    ],
    locations: [
      { id: "l1", block: "A", landmark: "1", slabsHere: 3, areaHereM2: dec(13.44), batchPatternId: "p1" },
      { id: "l2", block: "A", landmark: "1", slabsHere: 4, areaHereM2: dec(21.6), batchPatternId: "p2" },
    ],
    ...over,
  };
}

const multiPatterns = (over: Record<string, Partial<BatchEditInput["patterns"][number]>> = {}) =>
  [
    { id: "p1", description: "Узор p1", thicknessMm: 2, lengthMm: 280, widthMm: 160, slabsCount: 5, areaM2: 22.4 },
    { id: "p2", description: "Узор p2", thicknessMm: 2, lengthMm: 300, widthMm: 180, slabsCount: 4, areaM2: 21.6 },
  ].map((p) => ({ ...p, ...(over[p.id] ?? {}) }));

function multiInput(over: Partial<BatchEditInput> = {}): BatchEditInput {
  return {
    batchId: "b1",
    expected: {
      slabsTotal: 9,
      areaTotalM2: 44,
      slabsSoldDirect: 2,
      areaSoldDirectM2: 8.96,
      lengthMm: null,
      widthMm: null,
      thicknessMm: null,
      supplierNote: null,
      arrivedAtIso: "2026-12-01",
    },
    slabsTotal: 9,
    areaTotalM2: 44,
    lengthMm: null,
    widthMm: null,
    thicknessMm: null,
    supplierNote: null,
    arrivedAt: new Date("2026-12-01T12:00:00.000Z"),
    locations: [
      { id: "l1", block: "A", landmark: "1", slabsHere: 3, areaHereM2: 13.44, batchPatternId: "p1" },
      { id: "l2", block: "A", landmark: "1", slabsHere: 4, areaHereM2: 21.6, batchPatternId: "p2" },
    ],
    patterns: multiPatterns({ p1: { description: "светлый" } }),
    actorId: "u1",
    canEditQuantity: false,
    ...over,
  };
}

describe("W10-A — партия с узорами после продажи (по каждому узору)", () => {
  it("склад правит описание узора после продажи 2 плит из p1 → сохраняется", async () => {
    M.batchFindUnique.mockResolvedValue(multiRow());
    const res = await applyBatchEdit(multiInput());
    expect(res.changes.map((c) => c.field)).toEqual(["pattern.p1.description"]);
  });

  it("в узор p1 положили больше остатка (4 > 3) → ошибка по узору", async () => {
    M.batchFindUnique.mockResolvedValue(multiRow());
    await expect(
      applyBatchEdit(
        multiInput({
          locations: [
            { id: "l1", block: "A", landmark: "1", slabsHere: 4, areaHereM2: null, batchPatternId: "p1" },
            { id: "l2", block: "A", landmark: "1", slabsHere: 3, areaHereM2: null, batchPatternId: "p2" },
          ],
        }),
      ),
    ).rejects.toMatchObject({
      field: "locations",
      message: "Узор «светлый»: разложено 4 пл., а осталось только 3",
    });
  });

  it("недобор: всего 6 при остатке 7 → «Разложено 6 из 7 плит (остаток)»", async () => {
    M.batchFindUnique.mockResolvedValue(multiRow());
    await expect(
      applyBatchEdit(
        multiInput({
          locations: [
            { id: "l1", block: "A", landmark: "1", slabsHere: 3, areaHereM2: null, batchPatternId: "p1" },
            { id: "l2", block: "A", landmark: "1", slabsHere: 3, areaHereM2: null, batchPatternId: "p2" },
          ],
        }),
      ),
    ).rejects.toMatchObject({ message: expect.stringMatching(/^Разложено 6 из 7 плит \(остаток\)/) });
  });

  it("бой узора p1 (кусок из партии) — остаток узора 2, читается из pattern-stock", async () => {
    M.batchFindUnique.mockResolvedValue(
      multiRow({
        locations: [
          { id: "l1", block: "A", landmark: "1", slabsHere: 2, areaHereM2: dec(8.96), batchPatternId: "p1" },
          { id: "l2", block: "A", landmark: "1", slabsHere: 4, areaHereM2: dec(21.6), batchPatternId: "p2" },
        ],
      }),
    );
    M.getRemainders.mockResolvedValue(
      new Map([["b1", { ...EMPTY_AGGREGATE, pieceCount: 1, pieceAreaSum: 4.48 }]]),
    );
    M.patternFindMany.mockResolvedValue(multiRow().patterns.map((p) => ({ ...p, batchId: "b1" })));
    M.pieceGroupBy.mockResolvedValue([
      { batchPatternId: "p1", _count: { _all: 1, areaM2: 1 }, _sum: { areaM2: dec(4.48) } },
    ]);
    const ok = multiInput({
      locations: [
        { id: "l1", block: "A", landmark: "1", slabsHere: 2, areaHereM2: 8.96, batchPatternId: "p1" },
        { id: "l2", block: "A", landmark: "1", slabsHere: 4, areaHereM2: 21.6, batchPatternId: "p2" },
      ],
    });
    await expect(applyBatchEdit(ok)).resolves.toMatchObject({ batchId: "b1" });
    expect(M.pieceGroupBy).toHaveBeenCalled();
    await expect(applyBatchEdit(multiInput())).rejects.toMatchObject({
      message: "Узор «светлый»: разложено 3 пл., а осталось только 2",
    });
  });

  it("владелец добавил плиту в p1 (5 → 6): остаток p1 = 6 − 2 = 4", async () => {
    M.batchFindUnique.mockResolvedValue(multiRow());
    const owner = {
      canEditQuantity: true,
      patterns: multiPatterns({ p1: { slabsCount: 6, areaM2: 26.88 } }),
    };
    await expect(
      applyBatchEdit(
        multiInput({
          ...owner,
          locations: [
            { id: "l1", block: "A", landmark: "1", slabsHere: 4, areaHereM2: null, batchPatternId: "p1" },
            { id: "l2", block: "A", landmark: "1", slabsHere: 4, areaHereM2: null, batchPatternId: "p2" },
          ],
        }),
      ),
    ).resolves.toMatchObject({ batchId: "b1" });
    await expect(applyBatchEdit(multiInput(owner))).rejects.toMatchObject({
      message: expect.stringMatching(/^Разложено 7 из 8 плит \(остаток\)/),
    });
  });
});

// Продажа «только м²» (13,44 м² без числа плит) снимает с мест floor(13,44 /
// 4,48) = 3 плиты, но slabsSoldDirect не растёт → остаток плит = min(10,
// floor(31,36 / 4,48)) = 7, а не 10.
describe("однородная партия, продажа только в м²", () => {
  it("правка поставщика после продажи 13,44 м² без плит → сохраняется (7 плит на месте)", async () => {
    M.batchFindUnique.mockResolvedValue(uniformRow({ slabsSoldDirect: 0 }));
    const res = await applyBatchEdit(
      uniformInput({ expected: { ...uniformInput().expected, slabsSoldDirect: 0 } }),
    );
    expect(res.changes.map((c) => c.field)).toEqual(["supplierNote"]);
  });
});
