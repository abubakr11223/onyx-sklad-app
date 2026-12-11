// W7-C — TZ §7 «похожие варианты» after a failed reservation.
// Pure helpers + findReservationAlternatives with a mock db (no real DB).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CUTTING_MARGIN_MM } from "@/lib/inventory";
import {
  gabaritNeedFromDims,
  presentReservationAlternative,
  presentReservationAlternatives,
  similarAvailablePiecesWhere,
  findReservationAlternatives,
  MAX_RESERVATION_ALTERNATIVES,
  type ReservationAlternativeRaw,
} from "@/lib/reservations";

describe("gabaritNeedFromDims — same margin as /poisk", () => {
  it("adds CUTTING_MARGIN_MM (2 см) and orders max/min", () => {
    expect(gabaritNeedFromDims(120, 70)).toEqual({
      needMax: 120 + CUTTING_MARGIN_MM,
      needMin: 70 + CUTTING_MARGIN_MM,
    });
    expect(gabaritNeedFromDims(70, 120)).toEqual({
      needMax: 120 + CUTTING_MARGIN_MM,
      needMin: 70 + CUTTING_MARGIN_MM,
    });
  });

  it("null/invalid dims → null (type-only similarity)", () => {
    expect(gabaritNeedFromDims(null, 70)).toBeNull();
    expect(gabaritNeedFromDims(120, null)).toBeNull();
    expect(gabaritNeedFromDims(0, 70)).toBeNull();
    expect(gabaritNeedFromDims(-1, 70)).toBeNull();
  });
});

describe("similarAvailablePiecesWhere — reuses poisk OR rotation", () => {
  it("without need: AVAILABLE + type + exclude, no OR", () => {
    const w = similarAvailablePiecesWhere("st1", "p-failed", null);
    expect(w).toMatchObject({
      status: "AVAILABLE",
      needsCheck: false,
      stoneTypeId: "st1",
      id: { not: "p-failed" },
    });
    expect(w.OR).toBeUndefined();
  });

  it("with need: same 90° OR as piecesWhere (poisk-search)", () => {
    const need = { needMax: 122, needMin: 72 };
    const w = similarAvailablePiecesWhere("st1", "p1", need);
    expect(w.OR).toEqual([
      {
        boundingLengthMm: { gte: 122 },
        boundingWidthMm: { gte: 72 },
      },
      {
        boundingLengthMm: { gte: 72 },
        boundingWidthMm: { gte: 122 },
      },
    ]);
  });
});

describe("presentReservationAlternative — canSeeExactRemainder gate", () => {
  const raw: ReservationAlternativeRaw = {
    target: "SLAB:s2",
    kind: "SLAB",
    stoneTypeName: "Травертин Classic",
    kindRu: "Плита №2",
    detail: "280×190 см",
    place: "Блок А · ориентир 2",
    freeText: null,
  };

  it("high visibility: place kept (manager/owner)", () => {
    const a = presentReservationAlternative(raw, true);
    expect(a.place).toBe("Блок А · ориентир 2");
    expect(a.detail).toBe("280×190 см");
    expect(a.inStockLabel).toBeNull();
  });

  it("low visibility: place and freeText stripped, neutral stock label", () => {
    const withFree: ReservationAlternativeRaw = {
      ...raw,
      freeText: "~5 плит",
    };
    const a = presentReservationAlternative(withFree, false);
    expect(a.place).toBeNull();
    expect(a.freeText).toBeNull();
    expect(a.inStockLabel).toBe("В наличии");
    // dimensions are not warehouse remainder secrets
    expect(a.detail).toBe("280×190 см");
    expect(a.stoneTypeName).toBe("Травертин Classic");
  });

  it("presentReservationAlternatives maps a list", () => {
    const out = presentReservationAlternatives([raw], false);
    expect(out).toHaveLength(1);
    expect(out[0].place).toBeNull();
    expect(out[0].inStockLabel).toBe("В наличии");
  });
});

// ── findReservationAlternatives with mock db ──

const M = vi.hoisted(() => ({
  slabFindUnique: vi.fn(),
  slabFindMany: vi.fn(),
  pieceFindUnique: vi.fn(),
  pieceFindMany: vi.fn(),
  batchFindUnique: vi.fn(),
}));

function mockDb() {
  return {
    slab: {
      findUnique: M.slabFindUnique,
      findMany: M.slabFindMany,
    },
    piece: {
      findUnique: M.pieceFindUnique,
      findMany: M.pieceFindMany,
    },
    batch: {
      findUnique: M.batchFindUnique,
    },
  };
}

beforeEach(() => {
  Object.values(M).forEach((f) => f.mockReset());
  M.slabFindMany.mockResolvedValue([]);
  M.pieceFindMany.mockResolvedValue([]);
});

describe("findReservationAlternatives", () => {
  it("no alternatives exist → empty list (failure stays a failure)", async () => {
    M.slabFindUnique.mockResolvedValue({
      id: "s1",
      lengthMm: 2000,
      widthMm: 1000,
      stoneTypeId: "st1",
      stoneType: { name: "Мрамор" },
    });
    M.slabFindMany.mockResolvedValue([]);
    M.pieceFindMany.mockResolvedValue([]);

    const alts = await findReservationAlternatives(
      {
        targetType: "SLAB",
        unitId: "s1",
        canSeeExactRemainder: true,
      },
      { db: mockDb() },
    );
    expect(alts).toEqual([]);
    expect(M.slabFindMany).toHaveBeenCalled();
    // Bound: чтение ограничено (естественный порядок номеров считается в
    // памяти, поэтому читаем больше, чем показываем, но не без предела).
    const call = M.slabFindMany.mock.calls[0][0] as { take: number };
    expect(call.take).toBeGreaterThanOrEqual(MAX_RESERVATION_ALTERNATIVES);
    expect(call.take).toBeLessThanOrEqual(500);
  });

  it("alternatives exist → same type units, failure not reserved", async () => {
    M.slabFindUnique.mockResolvedValue({
      id: "s1",
      lengthMm: 2000,
      widthMm: 1000,
      stoneTypeId: "st1",
      stoneType: { name: "Мрамор" },
    });
    M.slabFindMany.mockResolvedValue([
      {
        id: "s2",
        label: "Плита №2",
        lengthMm: 2100,
        widthMm: 1100,
        block: "Б",
        landmark: "3",
        stoneType: { name: "Мрамор" },
      },
    ]);
    M.pieceFindMany.mockResolvedValue([]);

    const alts = await findReservationAlternatives(
      {
        targetType: "SLAB",
        unitId: "s1",
        canSeeExactRemainder: true,
      },
      { db: mockDb() },
    );
    expect(alts).toHaveLength(1);
    expect(alts[0].target).toBe("SLAB:s2");
    expect(alts[0].place).toBe("Блок Б · ориентир 3");
    // Имя плиты — как в бронях и долгах: номер · размер (· код).
    expect(alts[0].kindRu).toBe("Плита №2 · 2100×1100 см");
    expect(alts[0].detail).toBeNull();
    // where: exclude failed + AVAILABLE only
    const where = (M.slabFindMany.mock.calls[0][0] as { where: Record<string, unknown> })
      .where;
    expect(where).toMatchObject({
      status: "AVAILABLE",
      needsCheck: false,
      stoneTypeId: "st1",
      id: { not: "s1" },
    });
  });

  it("low-visibility role: no place, has «В наличии»", async () => {
    M.pieceFindUnique.mockResolvedValue({
      id: "p1",
      boundingLengthMm: 1200,
      boundingWidthMm: 700,
      stoneTypeId: "st1",
      stoneType: { name: "Оникс" },
    });
    M.pieceFindMany.mockResolvedValue([
      {
        id: "p2",
        kind: "OFFCUT",
        boundingLengthMm: 1300,
        boundingWidthMm: 800,
        block: "А",
        landmark: "1",
        stoneType: { name: "Оникс" },
      },
    ]);
    M.slabFindMany.mockResolvedValue([]);

    const alts = await findReservationAlternatives(
      {
        targetType: "PIECE",
        unitId: "p1",
        canSeeExactRemainder: false,
      },
      { db: mockDb() },
    );
    expect(alts).toHaveLength(1);
    expect(alts[0].place).toBeNull();
    expect(alts[0].inStockLabel).toBe("В наличии");
    expect(alts[0].detail).toBe("1300×800 см");
    expect(alts[0].stoneTypeName).toBe("Оникс");
  });

  it("unknown failed unit → empty (no throw)", async () => {
    M.slabFindUnique.mockResolvedValue(null);
    const alts = await findReservationAlternatives(
      {
        targetType: "SLAB",
        unitId: "missing",
        canSeeExactRemainder: true,
      },
      { db: mockDb() },
    );
    expect(alts).toEqual([]);
    expect(M.slabFindMany).not.toHaveBeenCalled();
  });

  it("piece path uses gabarit where (margin + rotation OR)", async () => {
    M.pieceFindUnique.mockResolvedValue({
      id: "p1",
      boundingLengthMm: 100,
      boundingWidthMm: 50,
      stoneTypeId: "st9",
      stoneType: { name: "X" },
    });
    M.pieceFindMany.mockResolvedValue([]);
    M.slabFindMany.mockResolvedValue([]);

    await findReservationAlternatives(
      {
        targetType: "PIECE",
        unitId: "p1",
        canSeeExactRemainder: true,
      },
      { db: mockDb() },
    );

    const where = (M.pieceFindMany.mock.calls[0][0] as { where: PrismaLike }).where;
    expect(where.OR).toBeDefined();
    const needMax = 100 + CUTTING_MARGIN_MM;
    const needMin = 50 + CUTTING_MARGIN_MM;
    expect(where.OR).toEqual([
      {
        boundingLengthMm: { gte: needMax },
        boundingWidthMm: { gte: needMin },
      },
      {
        boundingLengthMm: { gte: needMin },
        boundingWidthMm: { gte: needMax },
      },
    ]);
  });
});

type PrismaLike = {
  OR?: unknown;
  status?: string;
  stoneTypeId?: string;
};

describe("похожие плиты — естественный порядок номеров и предел", () => {
  it("«№2» раньше «№10»; показываем не больше предела; код плиты — в имени", async () => {
    M.slabFindUnique.mockResolvedValue({
      id: "s0",
      lengthMm: 2000,
      widthMm: 1000,
      stoneTypeId: "st1",
      stoneType: { name: "Мрамор" },
    });
    // БД отдаёт строковый порядок: №1, №10, №11, №12, №2, №3, №4.
    M.slabFindMany.mockResolvedValue(
      ["1", "10", "11", "12", "2", "3", "4"].map((n) => ({
        id: `s${n}`,
        label: `Плита №${n}`,
        code: `ONX-AAA${n.padStart(2, "2")}`,
        lengthMm: 276,
        widthMm: 148,
        block: "A",
        landmark: "1",
        stoneType: { name: "Мрамор" },
      })),
    );
    const alts = await findReservationAlternatives(
      { targetType: "SLAB", unitId: "s0", canSeeExactRemainder: true },
      { db: mockDb() },
    );
    expect(alts).toHaveLength(MAX_RESERVATION_ALTERNATIVES);
    expect(alts.map((a) => a.target)).toEqual(["SLAB:s1", "SLAB:s2", "SLAB:s3", "SLAB:s4", "SLAB:s10"]);
    expect(alts[1].kindRu).toBe("Плита №2 · 276×148 см · ONX-AAA22");
    // Место занято плитами — куски не добираем.
    expect(M.pieceFindMany).not.toHaveBeenCalled();
  });
});
