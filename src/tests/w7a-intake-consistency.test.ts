// W7-A — приёмка партии с разными размерами: площади согласованы везде.
//  B2  — остаток узора считает м² плиты по факту (ручная/иная площадь), а не
//        по номиналу L×W — иначе «теряется» свободная плита;
//  B3  — склад меняет размер авто-узора → сервер пересчитывает м² узора,
//        итог партии = Σ узоров; ниже занятого — понятный отказ;
//  B6/B8 — м² строки локации: пусто = доля по плитам (правка и приёмка);
//  B7  — пока узоры с ошибками, производные ошибки локаций молчат;
//  B9  — computeAreaM2 только из целых;
//  B10 — м² в сообщениях с запятой.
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
    photoRequestUpdateMany: fn(),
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
  photoRequest: {
    findMany: M.photoRequestFindMany,
    updateMany: M.photoRequestUpdateMany,
  },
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
import { computeAreaM2, shareAreaM2 } from "@/lib/dimensions";
import {
  computePatternFree,
  EMPTY_PATTERN_AGGREGATE,
  patternUnitAreaM2,
} from "@/lib/pattern-stock";
import { validateIntake, type IntakeInput } from "@/lib/validators/intake";

const dec = (v: number | string) => ({ toString: () => String(v) });

beforeEach(() => {
  Object.values(M).forEach((f) => f.mockReset());
  M.queryRaw.mockResolvedValue([]);
  M.batchUpdateMany.mockResolvedValue({ count: 1 });
  M.patternUpdateMany.mockResolvedValue({ count: 1 });
  M.locationDeleteMany.mockResolvedValue({ count: 0 });
  M.locationUpdate.mockResolvedValue({});
  M.locationCreate.mockResolvedValue({ id: "loc-new" });
  M.photoRequestFindMany.mockResolvedValue([]);
  M.photoRequestUpdateMany.mockResolvedValue({ count: 1 });
  M.auditCreate.mockResolvedValue({});
  M.getRemainders.mockResolvedValue(new Map([["b1", { ...EMPTY_AGGREGATE }]]));
  M.getHolds.mockResolvedValue(new Map([["b1", { ...EMPTY_HOLD }]]));
  M.slabGroupBy.mockResolvedValue([]);
  M.pieceGroupBy.mockResolvedValue([]);
  M.reservationFindMany.mockResolvedValue([]);
  M.sampleFindMany.mockResolvedValue([]);
  M.locationFindMany.mockResolvedValue([]);
});

// ─────────────────────────── B9 ───────────────────────────
describe("W7-A B9 — computeAreaM2 только из целых", () => {
  it("целые числа и строки — площадь", () => {
    expect(computeAreaM2(280, 160, 40)).toBeCloseTo(179.2, 9);
    expect(computeAreaM2("280", "160", "3")).toBeCloseTo(13.44, 9);
  });
  it("дроби (числом, с точкой, с запятой) — null", () => {
    expect(computeAreaM2(280.5, 160, 1)).toBeNull();
    expect(computeAreaM2("280,5", "160", "1")).toBeNull();
    expect(computeAreaM2("280.5", "160", "1")).toBeNull();
    expect(computeAreaM2("280", "160", "2,5")).toBeNull();
    expect(computeAreaM2(280, 160, 0)).toBeNull();
    expect(computeAreaM2("", "160", "1")).toBeNull();
  });
});

describe("W7-A B6/B8 — shareAreaM2 (м² одной локации)", () => {
  it("доля по плитам, 3 знака; null — не из чего", () => {
    expect(shareAreaM2(179.2, 40, 20)).toBe(89.6);
    expect(shareAreaM2(21, 5, 2)).toBe(8.4);
    expect(shareAreaM2(10, 3, 1)).toBe(3.333);
    expect(shareAreaM2(null, 3, 1)).toBeNull();
    expect(shareAreaM2(10, 0, 1)).toBeNull();
    expect(shareAreaM2(10, 3, null)).toBeNull();
  });
});

// ─────────────────────────── B2 ───────────────────────────
describe("W7-A B2 — м² плиты узора по факту, а не по номиналу", () => {
  const base = { slabsSold: 0, areaSoldM2: 0, lengthMm: 280, widthMm: 160 };

  it("ручная площадь меньше L×W: 5 плит / 21 м² — плита 4,2 м², все 5 свободны", () => {
    const p = { ...base, slabsCount: 5, areaM2: 21, areaManual: true };
    expect(patternUnitAreaM2(p)).toBeCloseTo(4.2, 9);
    const free = computePatternFree(p, EMPTY_PATTERN_AGGREGATE);
    // Раньше: 21 / 4,48 = 4,68 → 4 плиты — одна «пропадала».
    expect(free.slabsFree).toBe(5);
  });

  it("площадь отличается от L×W (старый узор без признака) — тоже по факту", () => {
    const p = { ...base, slabsCount: 5, areaM2: 21 };
    expect(patternUnitAreaM2(p)).toBeCloseTo(4.2, 9);
    expect(computePatternFree(p, EMPTY_PATTERN_AGGREGATE).slabsFree).toBe(5);
  });

  it("авто-узор с округлением: 3 × 275×185 = 15,26 м² → свободно 3, не 2", () => {
    const p = {
      ...base,
      lengthMm: 275,
      widthMm: 185,
      slabsCount: 3,
      areaM2: 15.26,
      areaManual: false,
    };
    expect(computePatternFree(p, EMPTY_PATTERN_AGGREGATE).slabsFree).toBe(3);
  });

  it("совпадает с L×W — номинал, как раньше", () => {
    const p = { ...base, slabsCount: 3, areaM2: 13.44, areaManual: false };
    expect(patternUnitAreaM2(p)).toBeCloseTo(4.48, 9);
    const sold = computePatternFree({ ...p, slabsSold: 2, areaSoldM2: 8.96 }, EMPTY_PATTERN_AGGREGATE);
    expect(sold.slabsFree).toBe(1);
  });
});

// ──────────────────────── B7 / B8 / B10 (приёмка) ────────────────────────
function intake(over: Partial<IntakeInput> = {}): IntakeInput {
  return {
    stoneTypeId: "st_1",
    newStoneType: false,
    newName: "",
    newRockType: "",
    newColor: "",
    newDescription: "",
    newBasePrice: "",
    slabsTotal: "40",
    areaTotalM2: "179.2",
    lengthMm: "280",
    widthMm: "160",
    thicknessMm: "2",
    supplierNote: "",
    arrivedAt: "2026-12-01",
    patternsEnabled: false,
    patterns: [],
    locations: [{ block: "A", landmark: "", slabsHere: "40", areaHereM2: "", pattern: "" }],
    ...over,
  };
}

describe("W7-A B8 — однородная партия в 2+ местах: м² локаций не NULL", () => {
  it("пустые м² = плит здесь × м² плиты", () => {
    const r = validateIntake(
      intake({
        locations: [
          { block: "A", landmark: "", slabsHere: "25", areaHereM2: "", pattern: "" },
          { block: "B", landmark: "", slabsHere: "15", areaHereM2: "", pattern: "" },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.locations.map((l) => l.areaHereM2)).toEqual([112, 67.2]);
    }
  });

  it("ручная м² в одной строке, вторая авто; сумма не сошлась — сообщение с запятой (B10)", () => {
    const r = validateIntake(
      intake({
        locations: [
          { block: "A", landmark: "", slabsHere: "25", areaHereM2: "100,5", pattern: "" },
          { block: "B", landmark: "", slabsHere: "15", areaHereM2: "", pattern: "" },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.locationsSum).toBe(
        "По локациям 167,70 м², а в партии 179,20 м² — исправьте площадь по локациям",
      );
    }
  });
});

describe("W7-A B7 — ошибки узоров первыми, производные ошибки локаций молчат", () => {
  const pats = (slabs2: string): IntakeInput["patterns"] => [
    { description: "", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "10", areaM2: "" },
    { description: "", lengthMm: "250", widthMm: "150", thicknessMm: "3", slabs: slabs2, areaM2: "" },
  ];

  it("узор 2 без плит: ошибка у узора, у локаций нет «сколько плит» / «м² для весь приход»", () => {
    const r = validateIntake(
      intake({
        slabsTotal: "",
        areaTotalM2: "",
        lengthMm: "",
        widthMm: "",
        thicknessMm: "",
        patternsEnabled: true,
        patterns: pats(""),
        locations: [
          { block: "A", landmark: "", slabsHere: "", areaHereM2: "", pattern: "1" },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors["pattern-1-slabs"]).toBeTruthy();
      expect(r.errors["loc-0-slabsHere"]).toBeUndefined();
      expect(r.errors["loc-0-areaHereM2"]).toBeUndefined();
    }
  });

  it("узоры верны — та же строка без плит снова ошибка (не потеряна)", () => {
    const r = validateIntake(
      intake({
        slabsTotal: "",
        areaTotalM2: "",
        lengthMm: "",
        widthMm: "",
        thicknessMm: "",
        patternsEnabled: true,
        patterns: pats("6"),
        locations: [
          { block: "A", landmark: "", slabsHere: "", areaHereM2: "", pattern: "1" },
          { block: "B", landmark: "", slabsHere: "", areaHereM2: "", pattern: "0" },
          { block: "C", landmark: "", slabsHere: "", areaHereM2: "", pattern: "0" },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors["loc-1-slabsHere"]).toBeTruthy();
  });

  it("3 узора разных размеров/толщин, один с ручной м², по 2 местам → ok, м² мест из узоров", () => {
    const r = validateIntake(
      intake({
        slabsTotal: "",
        areaTotalM2: "",
        lengthMm: "",
        widthMm: "",
        thicknessMm: "",
        patternsEnabled: true,
        patterns: [
          { description: "", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "10", areaM2: "" },
          { description: "", lengthMm: "250", widthMm: "150", thicknessMm: "3", slabs: "6", areaM2: "" },
          { description: "", lengthMm: "300", widthMm: "180", thicknessMm: "1.8", slabs: "5", areaM2: "21" },
        ],
        locations: [
          { block: "A", landmark: "", slabsHere: "", areaHereM2: "", pattern: "0" },
          { block: "B", landmark: "", slabsHere: "6", areaHereM2: "", pattern: "1" },
          { block: "B", landmark: "", slabsHere: "", areaHereM2: "", pattern: "2" },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.locations.map((l) => l.areaHereM2)).toEqual([44.8, 22.5, 21]);
    }
  });
});

// ─────────────────────── B3 / B6 (правка партии) ───────────────────────
const pat = (over: Record<string, unknown> = {}) => ({
  id: "pat1",
  description: "светлый",
  thicknessMm: 2,
  lengthMm: 280,
  widthMm: 160,
  slabsCount: 10,
  areaM2: dec("44.800"),
  areaManual: false,
  slabsSold: 0,
  areaSoldM2: dec("0"),
  photos: [] as { id: string }[],
  ...over,
});

function batchRow(over: Record<string, unknown> = {}) {
  return {
    id: "b1",
    stoneTypeId: "st1",
    slabsTotal: 16,
    areaTotalM2: dec("67.300"),
    areaManual: false,
    slabsAdjusted: 0,
    areaAdjustedM2: dec("0"),
    slabsSoldDirect: 0,
    areaSoldDirectM2: dec("0"),
    lengthMm: null,
    widthMm: null,
    thicknessMm: null,
    supplierNote: null,
    arrivedAt: new Date("2026-12-01T12:00:00Z"),
    stoneType: { name: "Травертин" },
    patterns: [
      pat(),
      pat({
        id: "pat2",
        description: "тёмный",
        lengthMm: 250,
        widthMm: 150,
        thicknessMm: 3,
        slabsCount: 6,
        areaM2: dec("22.500"),
        areaManual: true,
      }),
    ],
    locations: [
      { id: "loc1", block: "A", landmark: "", slabsHere: 10, areaHereM2: dec("44.800"), batchPatternId: "pat1" },
      { id: "loc2", block: "B", landmark: "", slabsHere: 6, areaHereM2: dec("22.500"), batchPatternId: "pat2" },
    ],
    ...over,
  };
}

function editInput(over: Partial<BatchEditInput> = {}): BatchEditInput {
  return {
    batchId: "b1",
    expected: {
      slabsTotal: 16,
      areaTotalM2: 67.3,
      slabsSoldDirect: 0,
      areaSoldDirectM2: 0,
      lengthMm: null,
      widthMm: null,
      thicknessMm: null,
      supplierNote: null,
      arrivedAtIso: "2026-12-01",
    },
    slabsTotal: 16,
    areaTotalM2: 67.3,
    lengthMm: null,
    widthMm: null,
    thicknessMm: null,
    supplierNote: null,
    arrivedAt: new Date("2026-12-01T12:00:00Z"),
    locations: [
      // Форма шлёт пусто (= авто) — сервер подставит долю нового м² узора.
      { id: "loc1", block: "A", landmark: "", slabsHere: 10, areaHereM2: null, batchPatternId: "pat1" },
      { id: "loc2", block: "B", landmark: "", slabsHere: 6, areaHereM2: null, batchPatternId: "pat2" },
    ],
    patterns: [
      { id: "pat1", description: "светлый", thicknessMm: 2, lengthMm: 280, widthMm: 150, slabsCount: 10, areaM2: 44.8 },
      { id: "pat2", description: "тёмный", thicknessMm: 3, lengthMm: 250, widthMm: 150, slabsCount: 6, areaM2: 22.5 },
    ],
    actorId: "u-wh",
    canEditQuantity: false,
    ...over,
  };
}

/** loadPatternStock видит узоры партии как в БД (до правки). */
function stockPatterns(row = batchRow()) {
  M.patternFindMany.mockResolvedValue(
    (row.patterns as ReturnType<typeof pat>[]).map((p) => ({ ...p, batchId: "b1" })),
  );
}

describe("W7-A B3 — склад меняет размер авто-узора", () => {
  it("м² узора пересчитаны (10 × 280×150 = 42,00), итог партии = Σ узоров, м² локации — новая доля", async () => {
    M.batchFindUnique.mockResolvedValue(batchRow());
    stockPatterns();
    await applyBatchEdit(editInput());

    const p1 = M.patternUpdateMany.mock.calls.find((c) => c[0].where.id === "pat1")!;
    expect(p1[0].data.areaM2).toBe("42.000");
    expect(p1[0].data.widthMm).toBe(150);
    // Признак склад не трогает (остаётся «авто»).
    expect(p1[0].data.areaManual).toBeUndefined();
    const p2 = M.patternUpdateMany.mock.calls.find((c) => c[0].where.id === "pat2")!;
    expect(p2[0].data.areaM2).toBe("22.500");

    const batchData = M.batchUpdateMany.mock.calls[0][0].data;
    expect(batchData.slabsTotal).toBe(16);
    expect(batchData.areaTotalM2).toBe("64.500"); // 42 + 22,5

    const loc1 = M.locationUpdate.mock.calls.find((c) => c[0].where.id === "loc1")!;
    expect(Number(loc1[0].data.areaHereM2)).toBeCloseTo(42, 3);
  });

  it("ручной узор: размер меняется, м² — нет", async () => {
    M.batchFindUnique.mockResolvedValue(batchRow());
    stockPatterns();
    await applyBatchEdit(
      editInput({
        patterns: [
          { id: "pat1", description: "светлый", thicknessMm: 2, lengthMm: 280, widthMm: 160, slabsCount: 10, areaM2: 44.8 },
          { id: "pat2", description: "тёмный", thicknessMm: 3, lengthMm: 250, widthMm: 140, slabsCount: 6, areaM2: 22.5 },
        ],
      }),
    );
    const p2 = M.patternUpdateMany.mock.calls.find((c) => c[0].where.id === "pat2")!;
    expect(p2[0].data.areaM2).toBe("22.500");
    expect(M.batchUpdateMany.mock.calls[0][0].data.areaTotalM2).toBe("67.300");
  });

  it("склад вписал м² узора руками — по-прежнему запрещено (только владелец)", async () => {
    M.batchFindUnique.mockResolvedValue(batchRow());
    stockPatterns();
    await expect(
      applyBatchEdit(
        editInput({
          patterns: [
            { id: "pat1", description: "светлый", thicknessMm: 2, lengthMm: 280, widthMm: 160, slabsCount: 10, areaM2: 40 },
            { id: "pat2", description: "тёмный", thicknessMm: 3, lengthMm: 250, widthMm: 150, slabsCount: 6, areaM2: 22.5 },
          ],
        }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN_QTY", field: "pat-0-area" });
  });

  it("новая площадь меньше проданного/забронированного — отказ с понятным текстом", async () => {
    const row = batchRow();
    M.batchFindUnique.mockResolvedValue(row);
    stockPatterns(row);
    // Из узора 1 бронь на 43 м² (почти весь узор).
    M.reservationFindMany.mockResolvedValue([
      {
        batchPatternId: "pat1",
        qtySlabs: 9,
        qtyAreaM2: dec("43"),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    ]);
    await expect(applyBatchEdit(editInput())).rejects.toMatchObject({
      code: "BELOW_FLOOR",
      field: "pat-0-len",
      message: "Узор «светлый»: по размеру выходит 42,00 м², а продано или забронировано 43,00 м² — так нельзя",
    });
    expect(M.patternUpdateMany).not.toHaveBeenCalled();
  });

  it("однородная авто-партия: склад сменил размер → м² партии = плит × новый размер", async () => {
    M.batchFindUnique.mockResolvedValue(
      batchRow({
        slabsTotal: 40,
        areaTotalM2: dec("179.200"),
        lengthMm: 280,
        widthMm: 160,
        thicknessMm: 2,
        patterns: [],
        locations: [
          { id: "loc1", block: "A", landmark: "", slabsHere: 40, areaHereM2: dec("179.200"), batchPatternId: null },
        ],
      }),
    );
    await applyBatchEdit(
      editInput({
        expected: {
          slabsTotal: 40,
          areaTotalM2: 179.2,
          slabsSoldDirect: 0,
          areaSoldDirectM2: 0,
          lengthMm: 280,
          widthMm: 160,
          thicknessMm: 2,
          supplierNote: null,
          arrivedAtIso: "2026-12-01",
        },
        slabsTotal: 40,
        areaTotalM2: 112,
        lengthMm: 280,
        widthMm: 100,
        thicknessMm: 2,
        patterns: [],
        locations: [
          { id: "loc1", block: "A", landmark: "", slabsHere: 40, areaHereM2: null, batchPatternId: null },
        ],
      }),
    );
    const data = M.batchUpdateMany.mock.calls[0][0].data;
    expect(data.areaTotalM2).toBe("112.000");
    const loc1 = M.locationUpdate.mock.calls.find((c) => c[0].where.id === "loc1")!;
    expect(Number(loc1[0].data.areaHereM2)).toBeCloseTo(112, 3);
  });
});

describe("W7-A B6 — правка: м² локации однородной партии по плитам", () => {
  it("две строки без м² → доли, сумма сходится; ручное число — как ввели", async () => {
    M.batchFindUnique.mockResolvedValue(
      batchRow({
        slabsTotal: 40,
        areaTotalM2: dec("179.200"),
        lengthMm: 280,
        widthMm: 160,
        thicknessMm: 2,
        patterns: [],
        locations: [
          { id: "loc1", block: "A", landmark: "", slabsHere: 40, areaHereM2: dec("179.200"), batchPatternId: null },
        ],
      }),
    );
    await applyBatchEdit(
      editInput({
        canEditQuantity: true,
        expected: {
          slabsTotal: 40,
          areaTotalM2: 179.2,
          slabsSoldDirect: 0,
          areaSoldDirectM2: 0,
          lengthMm: 280,
          widthMm: 160,
          thicknessMm: 2,
          supplierNote: null,
          arrivedAtIso: "2026-12-01",
        },
        slabsTotal: 40,
        areaTotalM2: 179.2,
        lengthMm: 280,
        widthMm: 160,
        thicknessMm: 2,
        patterns: [],
        locations: [
          { id: "loc1", block: "A", landmark: "", slabsHere: 25, areaHereM2: null, batchPatternId: null },
          { id: null, block: "B", landmark: "", slabsHere: 15, areaHereM2: null, batchPatternId: null },
        ],
      }),
    );
    const loc1 = M.locationUpdate.mock.calls.find((c) => c[0].where.id === "loc1")!;
    expect(Number(loc1[0].data.areaHereM2)).toBeCloseTo(112, 3);
    expect(Number(M.locationCreate.mock.calls[0][0].data.areaHereM2)).toBeCloseTo(67.2, 3);
  });

  it("сумма м² по местам не сошлась — сообщение с запятыми (B10)", async () => {
    M.batchFindUnique.mockResolvedValue(
      batchRow({
        slabsTotal: 40,
        areaTotalM2: dec("179.200"),
        lengthMm: 280,
        widthMm: 160,
        thicknessMm: 2,
        patterns: [],
        locations: [],
      }),
    );
    await expect(
      applyBatchEdit(
        editInput({
          canEditQuantity: true,
          expected: {
            slabsTotal: 40,
            areaTotalM2: 179.2,
            slabsSoldDirect: 0,
            areaSoldDirectM2: 0,
            lengthMm: 280,
            widthMm: 160,
            thicknessMm: 2,
            supplierNote: null,
            arrivedAtIso: "2026-12-01",
          },
          slabsTotal: 40,
          areaTotalM2: 179.2,
          lengthMm: 280,
          widthMm: 160,
          thicknessMm: 2,
          patterns: [],
          locations: [
            { id: null, block: "A", landmark: "", slabsHere: 25, areaHereM2: 100.5, batchPatternId: null },
            { id: null, block: "B", landmark: "", slabsHere: 15, areaHereM2: null, batchPatternId: null },
          ],
        }),
      ),
    ).rejects.toMatchObject({
      message: "По локациям 167,70 м², а в партии 179,20 м² — суммы должны сойтись",
    });
  });
});
