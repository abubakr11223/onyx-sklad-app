// W8-A — правка партии: добавить / убрать узор (подгруппу) после приёмки.
//  • добавить: итоги = Σ узоров, код узора выдаёт БД (create без code, как в
//    приёмке), запись в журнале;
//  • убрать: только узор без движений и связей; его локации удаляются в той же
//    транзакции; продажа / бронь / бой / … — отказ;
//  • только владелец (склад — отказ); минимум один узор остаётся.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    queryRaw: fn(),
    batchFindUnique: fn(),
    batchUpdateMany: fn(),
    patternUpdateMany: fn(),
    patternCreate: fn(),
    patternDeleteMany: fn(),
    patternFindMany: fn(),
    saleFindMany: fn(),
    reservationFindMany: fn(),
    slabFindMany: fn(),
    pieceFindMany: fn(),
    sampleFindMany: fn(),
    shipmentLineFindMany: fn(),
    photoRequestFindMany: fn(),
    photoRequestUpdateMany: fn(),
    collectionItemFindMany: fn(),
    locationDeleteMany: fn(),
    locationUpdate: fn(),
    locationCreate: fn(),
    photoCreate: fn(),
    auditCreate: fn(),
    getRemainders: fn(),
    getHolds: fn(),
  };
});

const tx = {
  $queryRaw: M.queryRaw,
  batch: { findUnique: M.batchFindUnique, updateMany: M.batchUpdateMany },
  batchPattern: {
    updateMany: M.patternUpdateMany,
    create: M.patternCreate,
    deleteMany: M.patternDeleteMany,
    findMany: M.patternFindMany,
  },
  saleRecord: { findMany: M.saleFindMany },
  reservation: { findMany: M.reservationFindMany },
  slab: { findMany: M.slabFindMany, groupBy: vi.fn().mockResolvedValue([]) },
  piece: { findMany: M.pieceFindMany, groupBy: vi.fn().mockResolvedValue([]) },
  sample: { findMany: M.sampleFindMany },
  shipmentLine: { findMany: M.shipmentLineFindMany },
  photoRequest: { findMany: M.photoRequestFindMany, updateMany: M.photoRequestUpdateMany },
  collectionItem: { findMany: M.collectionItemFindMany },
  batchLocation: {
    deleteMany: M.locationDeleteMany,
    update: M.locationUpdate,
    create: M.locationCreate,
  },
  photo: { create: M.photoCreate, updateMany: vi.fn() },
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

import {
  applyBatchEdit,
  BatchEditError,
  patternRemovalBlocks,
  type BatchEditInput,
} from "@/lib/batch-edit";
import { EMPTY_AGGREGATE, EMPTY_HOLD } from "@/lib/batch-remainders";

const dec = (v: number | string) => ({ toString: () => String(v) });

/** Узор в строке Batch (как его отдаёт Prisma). */
function pat(id: string, slabs: number, area: number, over: Record<string, unknown> = {}) {
  return {
    id,
    description: `Узор ${id}`,
    thicknessMm: dec(2),
    lengthMm: 280,
    widthMm: 160,
    slabsCount: slabs,
    areaM2: dec(area),
    areaManual: true,
    slabsSold: 0,
    areaSoldM2: dec(0),
    code: `ONX-${id.toUpperCase()}`,
    photos: [],
    ...over,
  };
}

/** Партия из трёх узоров: 10 + 6 + 4 плит, 44,8 + 26,88 + 17,92 м². */
function batchRow(over: Record<string, unknown> = {}) {
  return {
    id: "b1",
    stoneTypeId: "st1",
    slabsTotal: 20,
    areaTotalM2: dec(89.6),
    areaManual: false,
    slabsAdjusted: 0,
    areaAdjustedM2: dec(0),
    slabsSoldDirect: 0,
    areaSoldDirectM2: dec(0),
    lengthMm: null,
    widthMm: null,
    thicknessMm: null,
    supplierNote: null,
    arrivedAt: new Date("2026-12-01T12:00:00.000Z"),
    stoneType: { name: "Calacatta Gold" },
    patterns: [pat("p1", 10, 44.8), pat("p2", 6, 26.88), pat("p3", 4, 17.92)],
    locations: [
      { id: "l1", block: "A", landmark: "1", slabsHere: 10, areaHereM2: dec(44.8), batchPatternId: "p1" },
      { id: "l2", block: "A", landmark: "2", slabsHere: 6, areaHereM2: dec(26.88), batchPatternId: "p2" },
      { id: "l3", block: "B", landmark: "", slabsHere: 4, areaHereM2: dec(17.92), batchPatternId: "p3" },
    ],
    ...over,
  };
}

const keepPatterns = (ids: string[]): BatchEditInput["patterns"] =>
  batchRow()
    .patterns.filter((p) => ids.includes(p.id))
    .map((p) => ({
      id: p.id,
      description: p.description,
      thicknessMm: 2,
      lengthMm: 280,
      widthMm: 160,
      slabsCount: p.slabsCount,
      areaM2: Number(p.areaM2.toString()),
    }));

const loc = (id: string, block: string, landmark: string, slabs: number, area: number, pid: string) => ({
  id,
  block,
  landmark,
  slabsHere: slabs,
  areaHereM2: area,
  batchPatternId: pid,
});

function input(over: Partial<BatchEditInput> = {}): BatchEditInput {
  return {
    batchId: "b1",
    expected: {
      slabsTotal: 20,
      areaTotalM2: 89.6,
      slabsSoldDirect: 0,
      areaSoldDirectM2: 0,
      lengthMm: null,
      widthMm: null,
      thicknessMm: null,
      supplierNote: null,
      arrivedAtIso: "2026-12-01",
    },
    slabsTotal: 20,
    areaTotalM2: 89.6,
    lengthMm: null,
    widthMm: null,
    thicknessMm: null,
    supplierNote: null,
    arrivedAt: new Date("2026-12-01T12:00:00.000Z"),
    locations: [
      loc("l1", "A", "1", 10, 44.8, "p1"),
      loc("l2", "A", "2", 6, 26.88, "p2"),
      loc("l3", "B", "", 4, 17.92, "p3"),
    ],
    patterns: keepPatterns(["p1", "p2", "p3"]),
    actorId: "u-owner",
    canEditQuantity: true,
    ...over,
  };
}

const noLinks = () => {
  for (const f of [
    M.saleFindMany,
    M.reservationFindMany,
    M.slabFindMany,
    M.pieceFindMany,
    M.sampleFindMany,
    M.shipmentLineFindMany,
    M.collectionItemFindMany,
  ]) {
    f.mockResolvedValue([]);
  }
  M.photoRequestFindMany.mockResolvedValue([]);
};

beforeEach(() => {
  Object.values(M).forEach((f) => f.mockReset());
  M.queryRaw.mockResolvedValue([]);
  M.batchFindUnique.mockResolvedValue(batchRow());
  M.batchUpdateMany.mockResolvedValue({ count: 1 });
  M.patternUpdateMany.mockResolvedValue({ count: 1 });
  M.patternCreate.mockResolvedValue({ id: "p4", code: "ONX-NEW44" });
  M.patternDeleteMany.mockResolvedValue({ count: 1 });
  M.patternFindMany.mockResolvedValue([]);
  M.photoRequestUpdateMany.mockResolvedValue({ count: 1 });
  M.locationDeleteMany.mockResolvedValue({ count: 1 });
  M.locationUpdate.mockResolvedValue({});
  M.locationCreate.mockResolvedValue({ id: "l-new" });
  M.photoCreate.mockResolvedValue({ id: "ph1" });
  M.auditCreate.mockResolvedValue({});
  M.getRemainders.mockResolvedValue(new Map([["b1", { ...EMPTY_AGGREGATE }]]));
  M.getHolds.mockResolvedValue(new Map([["b1", { ...EMPTY_HOLD }]]));
  noLinks();
});

const newPat = (over: Partial<NonNullable<BatchEditInput["newPatterns"]>[number]> = {}) => ({
  key: "new:1",
  description: "Узор 4",
  thicknessMm: 2,
  lengthMm: 280,
  widthMm: 160,
  slabsCount: 5,
  areaM2: 22.4,
  areaManual: false,
  ...over,
});

async function expectRefused(p: Promise<unknown>, code: string): Promise<BatchEditError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(BatchEditError);
  expect((err as BatchEditError).code).toBe(code);
  // Отказ — ничего не записано.
  expect(M.batchUpdateMany).not.toHaveBeenCalled();
  expect(M.patternCreate).not.toHaveBeenCalled();
  expect(M.patternDeleteMany).not.toHaveBeenCalled();
  expect(M.auditCreate).not.toHaveBeenCalled();
  return err as BatchEditError;
}

// ─────────────────────────── добавить ───────────────────────────
describe("W8-A — добавить узор", () => {
  it("4-й узор: итоги партии = Σ узоров, код — из БД, в журнале добавлен", async () => {
    const r = await applyBatchEdit(
      input({
        newPatterns: [newPat()],
        locations: [
          loc("l1", "A", "1", 10, 44.8, "p1"),
          loc("l2", "A", "2", 6, 26.88, "p2"),
          loc("l3", "B", "", 4, 17.92, "p3"),
          { id: null, block: "C", landmark: "", slabsHere: 5, areaHereM2: null, newPatternKey: "new:1" },
        ],
      }),
    );

    // Итоги: 20 + 5 плит, 89,6 + 22,4 м².
    const upd = M.batchUpdateMany.mock.calls[0][0];
    expect(upd.data.slabsTotal).toBe(25);
    expect(upd.data.areaTotalM2).toBe("112.000");

    // Код не передаём — его ставит БД (default onx_new_code()), как в приёмке.
    const created = M.patternCreate.mock.calls[0][0];
    expect(created.data).toMatchObject({
      batchId: "b1",
      description: "Узор 4",
      lengthMm: 280,
      widthMm: 160,
      thicknessMm: 2,
      slabsCount: 5,
      areaM2: "22.400",
      areaManual: false,
    });
    expect(created.data.code).toBeUndefined();
    expect(created.select).toMatchObject({ id: true, code: true });

    // Новая локация привязана к id нового узора; м² — авто (доля узора).
    const locData = M.locationCreate.mock.calls[0][0].data;
    expect(locData.batchPatternId).toBe("p4");
    expect(locData.areaHereM2).toBe("22.400");

    // Журнал: та же запись правки партии (ADJUSTMENT / BATCH_EDIT) + детали.
    const audit = M.auditCreate.mock.calls[0][0].data;
    expect(audit.action).toBe("ADJUSTMENT");
    expect(audit.payload.kind).toBe("BATCH_EDIT");
    expect(audit.payload.patternsAdded).toEqual([
      expect.objectContaining({ id: "p4", code: "ONX-NEW44", slabsCount: 5, areaM2: 22.4 }),
    ]);
    expect(r.changes).toContainEqual({ field: "patternAdded", old: null, new: "Узор 4 (ONX-NEW44)" });
    expect(r.changes).toContainEqual({ field: "slabsTotal", old: 20, new: 25 });
  });

  it("фото нового узора — строка Photo в той же транзакции", async () => {
    await applyBatchEdit(
      input({
        newPatterns: [newPat({ photo: { storageKey: "blob/x.jpg" } })],
        locations: [],
      }),
    );
    expect(M.photoCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        storageKey: "blob/x.jpg",
        kind: "SAMPLE",
        batchPatternId: "p4",
        stoneTypeId: "st1",
      }),
    });
  });

  it("однородной партии узоры здесь не добавляются", async () => {
    M.batchFindUnique.mockResolvedValue(batchRow({ patterns: [], locations: [] }));
    await expectRefused(
      applyBatchEdit(input({ patterns: [], locations: [], newPatterns: [newPat()] })),
      "INVALID_INPUT",
    );
  });
});

// ─────────────────────────── убрать ───────────────────────────
describe("W8-A — убрать узор", () => {
  it("узор без движений: удалён, его локация удалена, итоги без него", async () => {
    const r = await applyBatchEdit(
      input({
        removePatternIds: ["p2"],
        patterns: keepPatterns(["p1", "p3"]),
        // Форма шлёт локации без строки убранного узора.
        locations: [loc("l1", "A", "1", 10, 44.8, "p1"), loc("l3", "B", "", 4, 17.92, "p3")],
      }),
    );
    const upd = M.batchUpdateMany.mock.calls[0][0];
    expect(upd.data.slabsTotal).toBe(14);
    expect(upd.data.areaTotalM2).toBe("62.720");

    expect(M.locationDeleteMany).toHaveBeenCalledWith({ where: { id: { in: ["l2"] } } });
    expect(M.patternDeleteMany).toHaveBeenCalledWith({
      where: { id: "p2", batchId: "b1", slabsSold: 0, areaSoldM2: 0 },
    });
    const audit = M.auditCreate.mock.calls[0][0].data.payload;
    expect(audit.patternsRemoved).toEqual([
      expect.objectContaining({
        id: "p2",
        code: "ONX-P2",
        locations: [{ block: "A", landmark: "2", slabsHere: 6 }],
      }),
    ]);
    expect(r.changes).toContainEqual({ field: "patternRemoved", old: "Узор p2 (ONX-P2)", new: null });
  });

  it("локация убранного узора, присланная формой, всё равно удаляется", async () => {
    await applyBatchEdit(
      input({
        removePatternIds: ["p2"],
        patterns: keepPatterns(["p1", "p3"]),
      }),
    );
    expect(M.locationUpdate.mock.calls.map((c) => c[0].where.id)).toEqual(["l1", "l3"]);
    expect(M.locationDeleteMany).toHaveBeenCalledWith({ where: { id: { in: ["l2"] } } });
  });

  it("локация убранного узора с фотозапросом и без замены — понятный отказ", async () => {
    M.photoRequestFindMany.mockImplementation(async (q: { where: Record<string, unknown> }) =>
      "batchLocationId" in q.where ? [{ batchLocationId: "l2" }] : [],
    );
    const err = await applyBatchEdit(
      input({ removePatternIds: ["p2"], patterns: keepPatterns(["p1", "p3"]) }),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BatchEditError);
    expect((err as BatchEditError).field).toBe("locations");
    expect(M.patternDeleteMany).not.toHaveBeenCalled();
  });

  // Каждая связь, которую держит узор → отказ, ничего не записано.
  const links: Array<[string, () => void, RegExp]> = [
    ["продажа", () => M.saleFindMany.mockResolvedValue([{ batchPatternId: "p2" }]), /продажи/],
    ["бронь", () => M.reservationFindMany.mockResolvedValue([{ batchPatternId: "p2" }]), /брони/],
    ["бой", () => M.pieceFindMany.mockResolvedValue([{ batchPatternId: "p2" }]), /бой/],
    ["выделенная плита", () => M.slabFindMany.mockResolvedValue([{ batchPatternId: "p2" }]), /выделенные плиты/],
    ["образец", () => M.sampleFindMany.mockResolvedValue([{ batchPatternId: "p2" }]), /образцы/],
    ["отгрузка", () => M.shipmentLineFindMany.mockResolvedValue([{ batchPatternId: "p2" }]), /отгрузки/],
    [
      "фотозапрос",
      () => M.photoRequestFindMany.mockResolvedValue([{ batchPatternId: "p2" }]),
      /фотозапросы/,
    ],
    [
      "подборка",
      () => M.collectionItemFindMany.mockResolvedValue([{ stoneCode: "ONX-P2" }]),
      /подборки/,
    ],
  ];
  it.each(links)("есть %s → отказ", async (_name, arrange, text) => {
    arrange();
    const err = await expectRefused(
      applyBatchEdit(
        input({
          removePatternIds: ["p2"],
          patterns: keepPatterns(["p1", "p3"]),
          locations: [loc("l1", "A", "1", 10, 44.8, "p1"), loc("l3", "B", "", 4, 17.92, "p3")],
        }),
      ),
      "BELOW_FLOOR",
    );
    expect(err.message).toMatch(text);
    expect(err.message).toContain("убрать нельзя");
    expect(err.field).toBe("patterns");
  });

  it("счётчик продаж узора > 0 (старая продажа без строки) → отказ", async () => {
    M.batchFindUnique.mockResolvedValue(
      batchRow({
        patterns: [pat("p1", 10, 44.8), pat("p2", 6, 26.88, { slabsSold: 1 }), pat("p3", 4, 17.92)],
      }),
    );
    await expectRefused(
      applyBatchEdit(input({ removePatternIds: ["p2"], patterns: keepPatterns(["p1", "p3"]) })),
      "BELOW_FLOOR",
    );
  });

  it("склад (без права на количество) — отказ и на добавление, и на удаление", async () => {
    await expectRefused(
      applyBatchEdit(
        input({ canEditQuantity: false, removePatternIds: ["p2"], patterns: keepPatterns(["p1", "p3"]) }),
      ),
      "FORBIDDEN_QTY",
    );
    await expectRefused(
      applyBatchEdit(input({ canEditQuantity: false, newPatterns: [newPat()] })),
      "FORBIDDEN_QTY",
    );
  });

  it("до одного узора — можно; последний узор — нельзя", async () => {
    await applyBatchEdit(
      input({
        removePatternIds: ["p2", "p3"],
        patterns: keepPatterns(["p1"]),
        locations: [loc("l1", "A", "1", 10, 44.8, "p1")],
      }),
    );
    expect(M.patternDeleteMany).toHaveBeenCalledTimes(2);
    expect(M.batchUpdateMany.mock.calls[0][0].data.slabsTotal).toBe(10);

    Object.values(M).forEach((f) => f.mockClear());
    M.batchFindUnique.mockResolvedValue(
      batchRow({
        slabsTotal: 10,
        areaTotalM2: dec(44.8),
        patterns: [pat("p1", 10, 44.8)],
        locations: [],
      }),
    );
    const err = await expectRefused(
      applyBatchEdit(
        input({
          expected: { ...input().expected, slabsTotal: 10, areaTotalM2: 44.8 },
          removePatternIds: ["p1"],
          patterns: [],
          locations: [],
        }),
      ),
      "INVALID_INPUT",
    );
    expect(err.message).toContain("хотя бы один узор");
  });

  it("чужой узор — отказ", async () => {
    await expectRefused(
      applyBatchEdit(input({ removePatternIds: ["zzz"] })),
      "INVALID_INPUT",
    );
  });

  it("гонка: узор продали между проверкой и удалением → CONFLICT", async () => {
    M.patternDeleteMany.mockResolvedValue({ count: 0 });
    const err = await applyBatchEdit(
      input({
        removePatternIds: ["p2"],
        patterns: keepPatterns(["p1", "p3"]),
        locations: [loc("l1", "A", "1", 10, 44.8, "p1"), loc("l3", "B", "", 4, 17.92, "p3")],
      }),
    ).catch((e: unknown) => e);
    expect((err as BatchEditError).code).toBe("CONFLICT");
  });
});

describe("W8-A — patternRemovalBlocks (страница и сервер — одна проверка)", () => {
  it("причины по каждому узору, в порядке списка", async () => {
    M.saleFindMany.mockResolvedValue([{ batchPatternId: "p1" }]);
    M.reservationFindMany.mockResolvedValue([{ batchPatternId: "p1" }]);
    M.pieceFindMany.mockResolvedValue([{ batchPatternId: "p3" }]);
    const res = await patternRemovalBlocks(tx as never, [
      { id: "p1", code: "ONX-P1", slabsSold: 0, areaSoldM2: 0 },
      { id: "p2", code: "ONX-P2", slabsSold: 0, areaSoldM2: dec(0) },
      { id: "p3", code: "ONX-P3", slabsSold: 0, areaSoldM2: 0 },
      { id: "p4", code: null, slabsSold: 0, areaSoldM2: dec("1.500") },
    ]);
    expect(res.get("p1")).toEqual(["sale", "reservation"]);
    expect(res.get("p2")).toEqual([]);
    expect(res.get("p3")).toEqual(["broken"]);
    expect(res.get("p4")).toEqual(["sale"]);
  });
});
