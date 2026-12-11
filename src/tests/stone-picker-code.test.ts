// Единый выбор камня — код ONX плиты / куска ведёт прямо к единице.
// Одна развязка (resolvePickerCode) и для набранного в поиске кода, и для
// камеры QR (StonePicker.onScanText → /api/stone-picker?op=code). БД — фейк:
// проверяем правила контекстов, а не SQL.
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { resolvePickerCode, slabUnit, pieceUnit } from "@/lib/stone-picker";

const TYPE = { id: "st1", name: "Оникс Мёд", rockType: "оникс", color: "медовый", code: "ONX-22222" };

function slabRow(over: Record<string, unknown> = {}) {
  return {
    id: "s1",
    label: "Плита №3",
    code: "ONX-AAAAA",
    status: "AVAILABLE",
    needsCheck: false,
    lengthMm: 276,
    widthMm: 148,
    thicknessMm: { toString: () => "2" },
    areaM2: { toString: () => "4.08" },
    isAreaEstimated: false,
    block: "A",
    landmark: "3",
    batchId: "b1",
    batchPatternId: null,
    stoneTypeId: "st1",
    stoneType: { name: TYPE.name },
    _count: { defects: 0 },
    photos: [],
    reservations: [],
    ...over,
  };
}

function pieceRow(over: Record<string, unknown> = {}) {
  return {
    id: "p1",
    kind: "OFFCUT",
    code: "ONX-BBBBB",
    status: "AVAILABLE",
    needsCheck: false,
    boundingLengthMm: 118,
    boundingWidthMm: 64,
    thicknessMm: { toString: () => "2" },
    areaM2: { toString: () => "0.7" },
    block: "B",
    landmark: "",
    batchId: "b1",
    batchPatternId: null,
    stoneTypeId: "st1",
    stoneType: { name: TYPE.name },
    _count: { defects: 0 },
    photos: [],
    ...over,
  };
}

type Where = Record<string, unknown>;

/** Фейк Prisma: одна плита и один кусок вида TYPE; статусы задаёт тест. */
function fakeDb(slab = slabRow(), piece = pieceRow()): PrismaClient {
  const statusOk = (row: { status: string; needsCheck: boolean }, where: Where) => {
    const st = (where.status as { in?: string[] } | undefined)?.in;
    if (st && !st.includes(row.status)) return false;
    if (where.needsCheck === false && row.needsCheck) return false;
    return true;
  };
  const none = async () => null;
  const db = {
    stoneType: {
      findUnique: none,
      findFirst: async () => TYPE,
    },
    batch: { findUnique: none, findFirst: none, groupBy: async () => [] },
    batchPattern: { findUnique: none },
    slab: {
      findUnique: async ({ where }: { where: Where }) =>
        where.code === slab.code || where.id === slab.id ? slab : null,
      findFirst: async ({ where }: { where: Where }) =>
        where.id === slab.id && statusOk(slab, where) ? slab : null,
      groupBy: async () => [],
    },
    piece: {
      findUnique: async ({ where }: { where: Where }) =>
        where.code === piece.code || where.id === piece.id ? piece : null,
      findFirst: async ({ where }: { where: Where }) =>
        where.id === piece.id && statusOk(piece, where) ? piece : null,
      groupBy: async () => [],
    },
    photo: { findMany: async () => [] },
  };
  return db as unknown as PrismaClient;
}

describe("строка единицы несёт код ONX", () => {
  it("плита и кусок: code — в данных строки (показывается рядом с местом)", () => {
    expect(slabUnit("reserve", slabRow(), "ru").code).toBe("ONX-AAAAA");
    expect(pieceUnit("reserve", pieceRow(), "ru").code).toBe("ONX-BBBBB");
    expect(slabUnit("reserve", slabRow({ code: "  " }), "ru").code).toBeNull();
  });
});

describe("код ONX → единица (поиск и скан QR — одна функция)", () => {
  it("бронь: код плиты выбирает саму плиту, значение поля — «SLAB:<id>»", async () => {
    const hit = await resolvePickerCode(fakeDb(), { context: "reserve", code: "onx aaaaa", locale: "ru" });
    expect(hit?.target).toEqual({ kind: "SLAB", id: "s1" });
    expect(hit?.unit?.value).toBe("SLAB:s1");
    expect(hit?.unit?.code).toBe("ONX-AAAAA");
    expect(hit?.targetLabel).toBe("Плита №3 · 276×148 см · ONX-AAAAA");
    expect(hit?.type.id).toBe("st1");
  });

  it("ссылка с этикетки (…/k/ONX-…) разбирается так же", async () => {
    const hit = await resolvePickerCode(fakeDb(), {
      context: "showroomSlab",
      code: "https://onyxstone.uz/k/ONX-AAAAA",
      locale: "ru",
    });
    expect(hit?.unit?.value).toBe("SLAB:s1");
  });

  it("разбить: значение поля плиты — голый id", async () => {
    const hit = await resolvePickerCode(fakeDb(), { context: "breakSlab", code: "ONX-AAAAA", locale: "ru" });
    expect(hit?.unit?.value).toBe("s1");
  });

  it("бронь и шоу-рум «Бой»: код куска выбирает кусок", async () => {
    for (const context of ["reserve", "showroomPiece"] as const) {
      const hit = await resolvePickerCode(fakeDb(), { context, code: "ONX-BBBBB", locale: "ru" });
      expect(hit?.unit?.value, context).toBe("PIECE:p1");
      expect(hit?.targetLabel, context).toBe("Остаток · 118×64 см · ONX-BBBBB");
    }
  });

  it("продажа и образцы (цель выбирает форма): единицы нет, но цель и подпись есть", async () => {
    for (const context of ["sale", "sample"] as const) {
      const hit = await resolvePickerCode(fakeDb(), { context, code: "ONX-AAAAA", locale: "ru" });
      expect(hit?.unit, context).toBeNull();
      expect(hit?.target, context).toEqual({ kind: "SLAB", id: "s1" });
      expect(hit?.targetLabel, context).toContain("ONX-AAAAA");
    }
  });

  it("проданная плита и кусок в контексте плит — единицей не выбираются", async () => {
    const sold = await resolvePickerCode(fakeDb(slabRow({ status: "SOLD" })), {
      context: "reserve",
      code: "ONX-AAAAA",
      locale: "ru",
    });
    expect(sold?.unit).toBeNull();
    expect(sold?.target.kind).toBe("SLAB");
    const wrongKind = await resolvePickerCode(fakeDb(), { context: "showroomSlab", code: "ONX-BBBBB", locale: "ru" });
    expect(wrongKind?.unit).toBeNull();
  });

  it("«нужна сверка»: бронь не выбирает, «Разбить» — выбирает", async () => {
    const db = fakeDb(slabRow({ needsCheck: true }));
    expect((await resolvePickerCode(db, { context: "reserve", code: "ONX-AAAAA", locale: "ru" }))?.unit).toBeNull();
    expect((await resolvePickerCode(db, { context: "breakSlab", code: "ONX-AAAAA", locale: "ru" }))?.unit?.id).toBe("s1");
  });

  it("не код и неизвестный код → null", async () => {
    expect(await resolvePickerCode(fakeDb(), { context: "reserve", code: "оникс", locale: "ru" })).toBeNull();
    expect(await resolvePickerCode(fakeDb(), { context: "reserve", code: "ONX-ZZZZZ", locale: "ru" })).toBeNull();
  });
});
