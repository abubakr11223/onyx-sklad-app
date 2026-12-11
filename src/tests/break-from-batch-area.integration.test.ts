// QA C — «0 плит / 33,66 м²»: после боя из партии свободные м² завышались.
// Шаги QA через настоящий submitBreak (/razbit «Из партии», mode=direct) и
// домен breaking.ts на реальной БД: партия 10 плит 300×150 = 45 м²; бой 1
// куском, бой 2 кусками, затем разбить все плиты. Каждая разбитая плита списывает 1 плиту И её
// площадь, куски несут свою площадь. Когда плит 0 — свободных м² тоже 0.
// Смешанная партия: плита узора 280×160 списывает 4,48 м² (не среднюю 3,72), и
// остаток партии = сумма остатков узоров.
//
// Darvoza: DATABASE_URL bo'lmasa — o'tkazib yuboriladi.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const DB_URL = process.env.DATABASE_URL;

const S = vi.hoisted(() => ({ actorId: null as string | null }));

vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({ canManageWarehouse: true }),
  currentActorId: async () => S.actorId,
}));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "ru" }));
vi.mock("@/lib/warehouse-grid", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/warehouse-grid")>();
  return { ...actual, findUnknownLocations: async () => [] };
});
vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: vi.fn(async () => null) }));
vi.mock("next/navigation", () => ({
  RedirectType: { push: "push", replace: "replace" },
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

describe.skipIf(!DB_URL)("QA C — бой из партии списывает площадь плиты (БД)", () => {
  let db: typeof import("@/lib/db").db;
  let actorId = "";
  let stoneTypeId = "";
  const batchIds: string[] = [];
  const mutationIds: string[] = [];

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
    const owner = await db.user.findFirst({
      where: { email: "owner@onyx.local" },
      select: { id: true },
    });
    actorId = owner!.id;
    S.actorId = actorId;
    const st = await db.stoneType.findFirst({ select: { id: true } });
    stoneTypeId = st!.id;
  });

  afterAll(async () => {
    if (!db) return;
    for (const batchId of batchIds) {
      const slabs = await db.slab.findMany({ where: { batchId }, select: { id: true } });
      const pieces = await db.piece.findMany({ where: { batchId }, select: { id: true } });
      await db.auditLog.deleteMany({
        where: {
          entityId: { in: [batchId, ...slabs.map((s) => s.id), ...pieces.map((p) => p.id)] },
        },
      });
      await db.piece.deleteMany({ where: { batchId } });
      await db.slab.deleteMany({ where: { batchId } });
      await db.batchLocation.deleteMany({ where: { batchId } });
      await db.batchPattern.deleteMany({ where: { batchId } });
      await db.batch.deleteMany({ where: { id: batchId } });
    }
    await db.mutationReceipt.deleteMany({ where: { mutationId: { in: mutationIds } } });
  });

  /** Бой «Из партии» через экран /razbit: куски [длина, ширина] в см. */
  async function breakViaRazbit(
    batchId: string,
    rows: Array<[number, number]>,
    batchPatternId = "",
  ): Promise<string> {
    const { submitBreak } = await import("@/app/razbit/actions");
    const mutationId = randomUUID();
    mutationIds.push(mutationId);
    const f = new FormData();
    f.set("mode", "direct");
    f.set("batchId", batchId);
    f.set("batchPatternId", batchPatternId);
    f.set("breakCause", "MOVE_BREAK");
    f.set("mutationId", mutationId);
    for (const [len, w] of rows) {
      f.append("pKind", "BROKEN");
      f.append("pSides", "");
      f.append("pBoundLen", String(len));
      f.append("pBoundWidth", String(w));
      f.append("pThickness", "2");
      f.append("pArea", "");
      f.append("pBlock", "A");
      f.append("pLandmark", "");
      f.append("pPhoto", "");
      f.append("pOutline", "");
    }
    try {
      const state = await submitBreak({ errors: {} }, f);
      throw new Error(`no redirect: ${JSON.stringify(state)}`);
    } catch (e) {
      const url = (e as { url?: string }).url;
      if (!url) throw e;
      expect(url).toMatch(/ok=1/);
      return url;
    }
  }


  /** Свободный остаток так же, как его показывает список /razbit (и /kamen, /poisk). */
  async function free(batchId: string) {
    const { getBatchRemainders, freeRemainderFromAggregate, EMPTY_AGGREGATE } =
      await import("@/lib/batch-remainders");
    const b = await db.batch.findUniqueOrThrow({ where: { id: batchId } });
    const agg = (await getBatchRemainders(db, [batchId])).get(batchId) ?? EMPTY_AGGREGATE;
    const r = freeRemainderFromAggregate(
      {
        slabsTotal: b.slabsTotal,
        areaTotalM2: b.areaTotalM2 === null ? null : Number(b.areaTotalM2),
        slabsAdjusted: b.slabsAdjusted,
        areaAdjustedM2: Number(b.areaAdjustedM2),
        slabsSoldDirect: b.slabsSoldDirect,
        areaSoldDirectM2: Number(b.areaSoldDirectM2),
      },
      agg,
    );
    return { slabs: r.slabsFree, area: Math.round((r.areaFreeM2 ?? NaN) * 1000) / 1000 };
  }

  it("однородная партия 10 × 300×150 (45 м²): 1 кусок, 2 куска, затем все → 0 плит / 0 м²", async () => {
    const batch = await db.batch.create({
      data: {
        stoneTypeId,
        arrivedAt: new Date("2026-12-08"),
        supplierNote: "QA C break-from-batch area",
        slabsTotal: 10,
        areaTotalM2: "45.000",
        areaManual: false,
        lengthMm: 300,
        widthMm: 150,
        thicknessMm: "2.0",
        locations: { create: [{ block: "A", landmark: "", slabsHere: 10, areaHereM2: "45.000" }] },
      },
      select: { id: true },
    });
    batchIds.push(batch.id);
    // Шаг 2: один кусок 100×60 — списывается плита 4,5 м², а не кусок 0,6 м²
    // (было «9 плит / 44,40 м²»).
    await breakViaRazbit(batch.id, [[100, 60]]);
    expect(await free(batch.id)).toEqual({ slabs: 9, area: 40.5 });
    const [p1] = await db.piece.findMany({ where: { batchId: batch.id } });
    expect(Number(p1.areaM2)).toBeCloseTo(0.6, 3); // кусок — своя площадь
    expect(p1.originSlabId).not.toBeNull(); // кусок разбитой плиты, вне §3

    // Шаг 3: два куска — тоже одна плита и её площадь.
    await breakViaRazbit(batch.id, [[100, 60], [50, 40]]);
    expect(await free(batch.id)).toEqual({ slabs: 8, area: 36 });

    // Шаг 4: разбить все оставшиеся плиты по одному куску (было «0 / 33,66 м²»).
    for (let i = 0; i < 8; i++) await breakViaRazbit(batch.id, [[100, 60]]);
    expect(await free(batch.id)).toEqual({ slabs: 0, area: 0 });
  });

  it("смешанная партия: плита узора 280×160 списывает 4,48 м²; партия = Σ узоров; всё разбито → 0 / 0", async () => {
    const batch = await db.batch.create({
      data: {
        stoneTypeId,
        arrivedAt: new Date("2026-12-08"),
        supplierNote: "QA C break-from-batch area (patterns)",
        slabsTotal: 10,
        areaTotalM2: "37.200",
        areaManual: false,
        lengthMm: 280,
        widthMm: 160,
        thicknessMm: "2.0",
      },
      select: { id: true },
    });
    batchIds.push(batch.id);
    const pa = await db.batchPattern.create({
      data: {
        batchId: batch.id,
        description: "QA-C светлый",
        lengthMm: 280,
        widthMm: 160,
        thicknessMm: "2.0",
        slabsCount: 5,
        areaM2: "22.400",
        areaManual: false,
      },
    });
    const pb = await db.batchPattern.create({
      data: {
        batchId: batch.id,
        description: "QA-C тёмный",
        lengthMm: 185,
        widthMm: 160,
        thicknessMm: "2.0",
        slabsCount: 5,
        areaM2: "14.800",
        areaManual: false,
      },
    });
    await db.batchLocation.createMany({
      data: [
        { batchId: batch.id, block: "A", landmark: "", slabsHere: 5, areaHereM2: "22.400", batchPatternId: pa.id },
        { batchId: batch.id, block: "A", landmark: "", slabsHere: 5, areaHereM2: "14.800", batchPatternId: pb.id },
      ],
    });
    const { loadPatternStock, patternsOfBatch } = await import("@/lib/pattern-stock");
    const patternFree = async () =>
      patternsOfBatch(await loadPatternStock(db, [batch.id]), batch.id).map((p) => ({
        slabs: p.slabsFree,
        area: Math.round(p.areaFreeM2 * 1000) / 1000,
      }));

    await breakViaRazbit(batch.id, [[100, 60]], pa.id);
    expect(await free(batch.id)).toEqual({ slabs: 9, area: 32.72 }); // 37,2 − 4,48
    expect(await patternFree()).toEqual([
      { slabs: 4, area: 17.92 },
      { slabs: 5, area: 14.8 },
    ]);

    for (let i = 0; i < 4; i++) await breakViaRazbit(batch.id, [[100, 60], [50, 40]], pa.id);
    for (let i = 0; i < 5; i++) await breakViaRazbit(batch.id, [[90, 50]], pb.id);
    expect(await free(batch.id)).toEqual({ slabs: 0, area: 0 });
    expect(await patternFree()).toEqual([
      { slabs: 0, area: 0 },
      { slabs: 0, area: 0 },
    ]);
  });
});
