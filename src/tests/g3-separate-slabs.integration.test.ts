// G3 — integration: приёмка «20 плит + 2 отдельные плиты» через НАСТОЯЩИЙ
// server action и НАСТОЯЩУЮ БД: итог 22 плиты, 2 Slab со своими размерами,
// остаток считается без двойного счёта, отдельная плита продаётся плитой.
//
// Darvoza: DATABASE_URL bo'lmasa (CI, oddiy `npm test`) — o'tkazib yuboriladi.
// Yurgizish (lokal, o'z bazangiz bilan):
//   DATABASE_URL="postgresql://…/onyx_g3?schema=public" \
//     npx vitest run src/tests/g3-separate-slabs.integration.test.ts
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const DB_URL = process.env.DATABASE_URL;

const S = vi.hoisted(() => ({ actorId: null as string | null, canSeePrices: true }));

vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({
    canManageWarehouse: true,
    canSeePrices: S.canSeePrices,
    canEditBatchQuantity: true,
  }),
  currentActorId: async () => S.actorId,
}));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "ru" }));
vi.mock("@/lib/warehouse-grid", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/warehouse-grid")>();
  return {
    ...actual,
    validateLocationsAgainstGrid: async () => ({}),
    findUnknownLocations: async () => [],
  };
});
vi.mock("@/lib/telegram", () => ({ sendMessage: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: vi.fn() }));
vi.mock("@/lib/traits-hook", () => ({ scheduleTraitsRefresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  RedirectType: { push: "push", replace: "replace" },
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

describe.skipIf(!DB_URL)("G3 — отдельные плиты на приёмке (БД)", () => {
  let db: typeof import("@/lib/db").db;
  const batchIds: string[] = [];
  const saleIds: string[] = [];
  const mutationIds: string[] = [];

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
    const owner = await db.user.findFirst({
      where: { email: "owner@onyx.local" },
      select: { id: true },
    });
    S.actorId = owner!.id;
  });

  afterAll(async () => {
    if (!db) return;
    for (const saleId of saleIds) {
      const lines = await db.shipmentLine.findMany({
        where: { shipment: { saleRecordId: saleId } },
        select: { id: true },
      });
      await db.shipmentLine.deleteMany({ where: { id: { in: lines.map((l) => l.id) } } });
      await db.shipment.deleteMany({ where: { saleRecordId: saleId } });
      await db.payment.deleteMany({ where: { saleRecordId: saleId } });
      await db.saleRecord.deleteMany({ where: { id: saleId } });
    }
    for (const batchId of batchIds) {
      const slabs = await db.slab.findMany({ where: { batchId }, select: { id: true } });
      const slabIds = slabs.map((s) => s.id);
      await db.auditLog.deleteMany({ where: { entityId: { in: [batchId, ...slabIds] } } });
      await db.slab.deleteMany({ where: { batchId } });
      // Авто-фотозапросы по узорам партии (приёмка с узорами).
      await db.photoRequest.deleteMany({ where: { batchId } });
      await db.batchLocation.deleteMany({ where: { batchId } });
      await db.batchPattern.deleteMany({ where: { batchId } });
      await db.batch.deleteMany({ where: { id: batchId } });
    }
    await db.mutationReceipt.deleteMany({ where: { mutationId: { in: mutationIds } } });
  });

  async function submit(fill: (set: (k: string, v: string) => void) => void): Promise<string> {
    const { submitIntake } = await import("@/app/priemka/actions");
    const st = await db.stoneType.findFirst({
      where: { name: "Оникс Медовый" },
      select: { id: true },
    });
    expect(st).not.toBeNull();
    const mutationId = randomUUID();
    mutationIds.push(mutationId);
    const fd = new FormData();
    const set = (k: string, v: string) => fd.append(k, v);
    set("stoneTypeId", st!.id);
    set("mutationId", mutationId);
    set("arrivedAt", "2026-12-07");
    set("supplierNote", "G3 integration");
    fill(set);
    let url = "";
    try {
      const res = await submitIntake({ errors: {} }, fd);
      throw new Error("no redirect: " + JSON.stringify(res));
    } catch (e) {
      url = (e as { url?: string }).url ?? "";
      if (!url) throw e;
    }
    const params = new URLSearchParams(url.split("?")[1] ?? "");
    expect(params.get("ok")).toBe("1");
    const batchId = params.get("batch")!;
    batchIds.push(batchId);
    return url;
  }

  it("20 плит + 2 отдельные → 22 плиты, 2 Slab со своими размерами, остаток верный, продаётся плитой", async () => {
    const url = await submit((set) => {
      set("slabsTotal", "20");
      set("areaTotalM2", "");
      set("areaManual", "0");
      set("lengthMm", "280");
      set("widthMm", "160");
      set("thicknessMm", "2");
      set("locBlock", "A");
      set("locLandmark", "");
      set("locSlabsHere", "");
      set("locAreaHereM2", "");
      set("locPattern", "");
      // Отдельная плита 1: 305×187, толщина как у партии, заметка о цене.
      set("sepLength", "305");
      set("sepWidth", "187");
      set("sepThickness", "");
      set("sepPriceNote", "от $900");
      // Отдельная плита 2: 290×170×3.
      set("sepLength", "290");
      set("sepWidth", "170");
      set("sepThickness", "3");
      set("sepPriceNote", "");
    });
    const params = new URLSearchParams(url.split("?")[1]);
    // Баннер: итог партии вместе с отдельными плитами.
    expect(params.get("slabs")).toBe("22");
    expect(params.get("sep")).toBe("2");
    const batchId = params.get("batch")!;

    const batch = await db.batch.findUniqueOrThrow({
      where: { id: batchId },
      include: {
        patterns: { orderBy: { createdAt: "asc" } },
        locations: true,
        slabs: { orderBy: { label: "asc" } },
      },
    });
    expect(batch.slabsTotal).toBe(22);
    expect(Number(batch.areaTotalM2)).toBe(100.23); // 89,6 + 5,7 + 4,93
    expect(batch.patterns.map((p) => [p.description, p.slabsCount, Number(p.areaM2)])).toEqual([
      ["Основная часть", 20, 89.6],
      ["Отдельная плита 1", 1, 5.7],
      ["Отдельная плита 2", 1, 4.93],
    ]);
    // Место партии — у «Основной части», 20 плит (отдельные плиты его не трогают).
    expect(batch.locations).toHaveLength(1);
    expect(batch.locations[0].batchPatternId).toBe(batch.patterns[0].id);
    expect(batch.locations[0].slabsHere).toBe(20);

    // 2 Slab: свой размер, толщина, точная площадь, место партии, свой код.
    expect(batch.slabs).toHaveLength(2);
    const [s1, s2] = batch.slabs;
    expect([s1.label, s1.lengthMm, s1.widthMm, Number(s1.thicknessMm), Number(s1.areaM2)]).toEqual([
      "Плита №1", 305, 187, 2, 5.7,
    ]);
    expect([s2.label, s2.lengthMm, s2.widthMm, Number(s2.thicknessMm), Number(s2.areaM2)]).toEqual([
      "Плита №2", 290, 170, 3, 4.93,
    ]);
    expect(s1.isAreaEstimated).toBe(false);
    expect(s1.status).toBe("AVAILABLE");
    expect(s1.block).toBe("A");
    expect(s1.batchPatternId).toBe(batch.patterns[1].id);
    expect(s2.batchPatternId).toBe(batch.patterns[2].id);
    expect(s1.priceNote).toBe("от $900");
    expect(s2.priceNote).toBeNull();
    expect(s1.code).toMatch(/^ONX-/);

    // Остаток: партия (§3) и узоры сходятся — 20 плит / 89,6 м² свободно,
    // отдельные плиты не считаются дважды, «не разнесено по узорам» = 0.
    const { getBatchRemainders, freeRemainderFromAggregate } = await import("@/lib/batch-remainders");
    const { loadPatternStock, patternsOfBatch, splitBatchByPatterns } = await import("@/lib/pattern-stock");
    const agg = (await getBatchRemainders(db, [batchId])).get(batchId)!;
    const free = freeRemainderFromAggregate(
      {
        slabsTotal: batch.slabsTotal,
        areaTotalM2: Number(batch.areaTotalM2),
        slabsAdjusted: 0,
        areaAdjustedM2: 0,
        slabsSoldDirect: 0,
        areaSoldDirectM2: 0,
      },
      agg,
    );
    expect(free.slabsFree).toBe(20);
    expect(free.areaFreeM2).toBeCloseTo(89.6, 6);
    const pats = patternsOfBatch(await loadPatternStock(db, [batchId]), batchId);
    expect(pats.map((p) => [p.description, p.availableSlabs])).toEqual([
      ["Основная часть", 20],
      ["Отдельная плита 1", 0],
      ["Отдельная плита 2", 0],
    ]);
    const split = splitBatchByPatterns({
      batchFree: { slabs: free.slabsFree, areaM2: free.areaFreeM2 },
      batchHold: { slabs: 0, areaM2: 0 },
      patterns: pats,
    });
    expect(split.unassignedFree).toEqual({ slabs: 0, areaM2: 0 });
    expect(split.totalFree.slabs).toBe(20);
    // Правка партии владельцем считает итог как Σ узоров — те же 22 плиты.
    const { patternDerivedTotals } = await import("@/lib/batch-edit");
    const cur = batch.patterns.map((p) => ({
      id: p.id,
      slabsCount: p.slabsCount,
      areaM2: Number(p.areaM2),
    }));
    expect(patternDerivedTotals(cur, cur)).toEqual({ slabsTotal: 22, areaTotalM2: 100.23 });

    // Продажа отдельной плиты плитой (как любая выделенная плита).
    const manager = await db.user.findFirst({
      where: { email: "manager@onyx.local" },
      select: { id: true },
    });
    const { sellUnit } = await import("@/lib/sales");
    const sale = await sellUnit({
      targetType: "SLAB",
      unitId: s1.id,
      customerName: "G3 тест",
      price: 900,
      paymentMethod: "CASH",
      currency: "USD",
      managerId: manager!.id,
    });
    expect(sale.ok).toBe(true);
    if (sale.ok) saleIds.push(sale.saleId);
    const sold = await db.slab.findUniqueOrThrow({ where: { id: s1.id }, select: { status: true } });
    expect(sold.status).toBe("SOLD");
    // Остаток партии после продажи плиты не меняется: 20 плит основной части.
    const agg2 = (await getBatchRemainders(db, [batchId])).get(batchId)!;
    expect(agg2.slabCount).toBe(2);
    const pats2 = patternsOfBatch(await loadPatternStock(db, [batchId]), batchId);
    expect(pats2[0].availableSlabs).toBe(20);
  });

  it("партия с узорами + отдельная плита: узоры как ввели, плита — свой узор и Slab; без canSeePrices заметка не пишется", async () => {
    S.canSeePrices = false;
    const url = await submit((set) => {
      set("slabsTotal", "");
      set("areaTotalM2", "");
      set("lengthMm", "");
      set("widthMm", "");
      set("thicknessMm", "");
      set("patternsEnabled", "1");
      for (const [d, l, w, n] of [
        ["светлый", "280", "160", "10"],
        ["тёмный", "270", "150", "8"],
      ]) {
        set("patDescription", d);
        set("patThickness", "2");
        set("patLength", l);
        set("patWidth", w);
        set("patSlabs", n);
        set("patArea", "");
        set("patAreaManual", "0");
        set("patSizes", "");
      }
      set("locBlock", "A");
      set("locLandmark", "");
      set("locSlabsHere", "");
      set("locAreaHereM2", "");
      set("locPattern", "");
      set("sepLength", "300");
      set("sepWidth", "200");
      set("sepThickness", "");
      set("sepPriceNote", "секрет");
    });
    S.canSeePrices = true;
    const batchId = new URLSearchParams(url.split("?")[1]).get("batch")!;
    const batch = await db.batch.findUniqueOrThrow({
      where: { id: batchId },
      include: { patterns: { orderBy: { createdAt: "asc" } }, locations: true, slabs: true },
    });
    expect(batch.slabsTotal).toBe(19);
    expect(batch.patterns.map((p) => [p.description, p.slabsCount])).toEqual([
      ["светлый", 10],
      ["тёмный", 8],
      ["Отдельная плита 1", 1],
    ]);
    // «Весь приход» — 18 плит (раскладка мест без отдельной плиты).
    expect(batch.locations).toHaveLength(1);
    expect(batch.locations[0].batchPatternId).toBeNull();
    expect(batch.locations[0].slabsHere).toBe(18);
    expect(batch.slabs).toHaveLength(1);
    expect([batch.slabs[0].lengthMm, batch.slabs[0].widthMm, Number(batch.slabs[0].areaM2)]).toEqual([
      300, 200, 6,
    ]);
    expect(batch.slabs[0].thicknessMm).toBeNull();
    expect(batch.slabs[0].priceNote).toBeNull();

    const { loadPatternStock, patternsOfBatch } = await import("@/lib/pattern-stock");
    const pats = patternsOfBatch(await loadPatternStock(db, [batchId]), batchId);
    expect(pats.map((p) => p.availableSlabs)).toEqual([10, 8, 0]);
  });
});
