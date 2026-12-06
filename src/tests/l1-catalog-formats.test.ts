// L1 — каталог и /poisk по одному камню: размеры и толщины карточки каталога
// строятся из того же остатка, что итог вида в Поиске. Смешанная партия, узор
// которой покрывает только часть плит: остаток вне узоров («не разнесено по
// узорам» в Поиске) — форматом самой партии. Раньше каталог его терял: размер
// 300×200 и толщина 2 см пропадали, фильтр «2 см» прятал камень.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/min-stock", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/min-stock")>()),
  loadStockLevels: vi.fn(async (_db: unknown, ids: readonly string[]) =>
    new Map([...ids].map((id) => [id, { slabs: 18, areaM2: 107.73 }])),
  ),
}));
vi.mock("@/lib/pattern-stock", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pattern-stock")>()),
  loadPatternStock: vi.fn(),
}));
vi.mock("@/lib/poisk-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/poisk-query")>()),
  loadBatchAvailability: vi.fn(),
}));

import type { PrismaClient } from "@prisma/client";
import { EMPTY_PATTERN_AGGREGATE, loadPatternStock, type PatternStock } from "@/lib/pattern-stock";
import {
  buildTypeRows,
  formatTypeFormatsLine,
  formatUnassignedLine,
  loadBatchAvailability,
  reconcileTypeWithPatterns,
  typeFormatSummary,
  type BatchAvailable,
  type PoiskStoneTypeRow,
} from "@/lib/poisk-query";
import {
  buildCatalogItem,
  loadCatalogFacts,
  matchesThickness,
} from "@/lib/catalog";
import { EMPTY_AGGREGATE } from "@/lib/batch-remainders";

const dec = (n: number) => ({ toString: () => String(n) });

// Партия 20 пл. / 120 м², 300×200×2; узор «Серые волны» 6 пл. 280×190×1,8
// (31,92 м²). Бронь узора 1 пл. (5,32 м²) и бронь объёма без узора 2 пл. (12 м²).
const BATCH = {
  id: "b1",
  stoneTypeId: "st1",
  lengthMm: 300,
  widthMm: 200,
  thicknessMm: dec(2),
  slabsTotal: 20,
  areaTotalM2: dec(120),
  slabsAdjusted: 0,
  areaAdjustedM2: dec(0),
  slabsSoldDirect: 0,
  areaSoldDirectM2: dec(0),
  patterns: [{ id: "p1", lengthMm: 280, widthMm: 190, thicknessMm: dec(1.8) }],
  _count: { patterns: 1 },
};
const PATTERN: PatternStock = {
  id: "p1",
  batchId: "b1",
  description: "Серые волны",
  lengthMm: 280,
  widthMm: 190,
  thicknessMm: 1.8,
  slabsCount: 6,
  areaM2: 31.92,
  slabsSold: 0,
  areaSoldM2: 0,
  unitAreaM2: 5.32,
  slabsFree: 6,
  areaFreeM2: 31.92,
  hold: { slabs: 1, areaM2: 5.32 },
  movements: { ...EMPTY_PATTERN_AGGREGATE },
  availableSlabs: 5,
  availableAreaM2: 26.6,
  locations: [],
};
const AVAIL: BatchAvailable = {
  batchId: "b1",
  slabs: 17,
  areaM2: 102.68,
  free: { slabs: 20, areaM2: 120 },
  held: { slabs: 3, areaM2: 17.32 },
};

describe("L1 — typeFormatSummary: остаток вне узоров форматом партии", () => {
  const stock = new Map([["p1", PATTERN]]);

  it("без флага (Поиск) — только узор; «не разнесено» — отдельной строкой", () => {
    const f = typeFormatSummary([BATCH], [AVAIL], stock);
    expect(f).toEqual([{ lengthMm: 280, widthMm: 190, thicknessMm: 1.8, slabs: 5 }]);
  });

  it("includeUnassigned (каталог) — + 300×200×2: 20 − 6 узора − 2 брони без узора = 12", () => {
    const f = typeFormatSummary([BATCH], [AVAIL], stock, { includeUnassigned: true });
    expect(f).toEqual([
      { lengthMm: 280, widthMm: 190, thicknessMm: 1.8, slabs: 5 },
      { lengthMm: 300, widthMm: 200, thicknessMm: 2, slabs: 12 },
    ]);
  });

  it("узор без полей остатка (старые фикстуры) — «не разнесено» не добавляется", () => {
    const thin = new Map([
      ["p1", { batchId: "b1", lengthMm: 280, widthMm: 190, thicknessMm: 1.8, availableSlabs: 5 }],
    ]);
    expect(typeFormatSummary([BATCH], [AVAIL], thin, { includeUnassigned: true })).toHaveLength(1);
  });
});

describe("L1 — loadCatalogFacts = /poisk для того же камня", () => {
  it("Σ плит по форматам каталога = итог вида Поиска; размеры и толщины — обе партии", async () => {
    vi.mocked(loadPatternStock).mockResolvedValue(new Map([["p1", PATTERN]]));
    vi.mocked(loadBatchAvailability).mockResolvedValue(new Map([["b1", AVAIL]]));
    const db = {
      photo: { findMany: vi.fn(async () => []) },
      piece: { groupBy: vi.fn(async () => []) },
      slab: { groupBy: vi.fn(async () => []) },
      batch: { findMany: vi.fn(async () => [BATCH]) },
    } as unknown as PrismaClient;
    const [facts] = await loadCatalogFacts(
      db,
      [{ id: "st1", code: "ONX-L1AAA", name: "Мрамор L1", rockType: "мрамор", color: null, showInCatalog: true }],
      new Date(),
      "staff",
    );
    // Та же партия в Поиске: buildTypeRows → reconcileTypeWithPatterns.
    const st: PoiskStoneTypeRow = {
      id: "st1",
      name: "Мрамор L1",
      rockType: "мрамор",
      color: null,
      batches: [BATCH],
    };
    const [t0] = buildTypeRows(
      [st],
      new Map([["b1", { ...EMPTY_AGGREGATE }]]),
      new Map([["b1", { reservedSlabs: 3, reservedAreaM2: 17.32 }]]),
      new Map(),
      new Map(),
    );
    const t = reconcileTypeWithPatterns(t0, new Map([["p1", PATTERN]]));
    expect(t.slabsFreeSum).toBe(17);
    // Поиск: «280×190×1,8 — 5 пл.» + «не разнесено по узорам — 12 пл. · …».
    expect(formatTypeFormatsLine(typeFormatSummary(st.batches, t.batchStock, new Map([["p1", PATTERN]])))).toBe(
      "280×190×1,8 — 5 пл.",
    );
    expect(formatUnassignedLine(t.unassigned)).toMatch(/^не разнесено по узорам — 12 пл\./);
    // Каталог: те же 17 плит по форматам.
    expect(facts.formats.reduce((s, e) => s + e.slabs, 0)).toBe(t.slabsFreeSum);
    const item = buildCatalogItem(facts, "staff");
    expect(item.sizes).toEqual(["280 × 190", "300 × 200"]); // было: только 280 × 190
    expect(item.thicknesses).toEqual(["1,8", "2"]); // было: только 1,8
    expect(matchesThickness(facts, 2)).toBe(true); // фильтр «2 см» больше не прячет камень
  });
});
