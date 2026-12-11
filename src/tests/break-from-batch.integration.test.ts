// Элёр (в.3) — integration: «плита разбилась — сколько кусков, столько
// размеров, в одной партии». Партия 20 плит, бьём одну плиту на 3 куска:
// из остатка уходит РОВНО 1 плита, кусков 3, у каждого свой размер.
//
// Darvoza: DATABASE_URL bo'lmasa — o'tkazib yuboriladi.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const DB_URL = process.env.DATABASE_URL;

const S = vi.hoisted(() => ({ actorId: null as string | null }));

vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({
    canManageWarehouse: true,
    canSeePrices: true,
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

describe.skipIf(!DB_URL)("Разбить из партии: 1 плита → N кусков (БД)", () => {
  let db: typeof import("@/lib/db").db;
  const batchIds: string[] = [];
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
    for (const batchId of batchIds) {
      const slabs = await db.slab.findMany({ where: { batchId }, select: { id: true } });
      const slabIds = slabs.map((s) => s.id);
      const pieces = await db.piece.findMany({ where: { batchId }, select: { id: true } });
      await db.auditLog.deleteMany({
        where: { entityId: { in: [batchId, ...slabIds, ...pieces.map((p) => p.id)] } },
      });
      await db.photo.deleteMany({ where: { pieceId: { in: pieces.map((p) => p.id) } } });
      await db.piece.deleteMany({ where: { batchId } });
      await db.slab.deleteMany({ where: { batchId } });
      await db.photoRequest.deleteMany({ where: { batchId } });
      await db.batchLocation.deleteMany({ where: { batchId } });
      await db.batchPattern.deleteMany({ where: { batchId } });
      await db.batch.deleteMany({ where: { id: batchId } });
    }
    await db.mutationReceipt.deleteMany({ where: { mutationId: { in: mutationIds } } });
  });

  async function makeBatch(): Promise<string> {
    const { submitIntake } = await import("@/app/priemka/actions");
    const st = await db.stoneType.findFirst({
      where: { name: "Оникс Медовый" },
      select: { id: true },
    });
    const mutationId = randomUUID();
    mutationIds.push(mutationId);
    const fd = new FormData();
    const set = (k: string, v: string) => fd.append(k, v);
    set("stoneTypeId", st!.id);
    set("mutationId", mutationId);
    set("arrivedAt", "2026-12-07");
    set("supplierNote", "break-from-batch integration");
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
    let url = "";
    try {
      await submitIntake({ errors: {} }, fd);
    } catch (e) {
      url = (e as { url?: string }).url ?? "";
      if (!url) throw e;
    }
    const batchId = new URLSearchParams(url.split("?")[1] ?? "").get("batch")!;
    batchIds.push(batchId);
    return batchId;
  }

  async function slabsFree(batchId: string): Promise<number | null> {
    const { computeFreeRemainder } = await import("@/lib/inventory");
    const b = await db.batch.findUniqueOrThrow({
      where: { id: batchId },
      select: {
        slabsTotal: true,
        areaTotalM2: true,
        slabsAdjusted: true,
        areaAdjustedM2: true,
        slabsSoldDirect: true,
        areaSoldDirectM2: true,
        slabs: { select: { areaM2: true } },
        pieces: { where: { originSlabId: null }, select: { areaM2: true } },
      },
    });
    const n = (d: { toString(): string } | null) => (d == null ? null : Number(d.toString()));
    return computeFreeRemainder(
      {
        slabsTotal: b.slabsTotal,
        areaTotalM2: n(b.areaTotalM2),
        slabsAdjusted: b.slabsAdjusted,
        areaAdjustedM2: n(b.areaAdjustedM2) ?? 0,
        slabsSoldDirect: b.slabsSoldDirect,
        areaSoldDirectM2: n(b.areaSoldDirectM2) ?? 0,
      },
      b.slabs.map((s) => ({ areaM2: n(s.areaM2) })),
      b.pieces.map((p) => ({ areaM2: n(p.areaM2) })),
    ).slabsFree;
  }

  it("20 плит, одну разбили на 3 куска → свободно 19, 3 куска со своими размерами", async () => {
    const batchId = await makeBatch();
    expect(await slabsFree(batchId)).toBe(20);

    const { breakSlabFromBatch } = await import("@/lib/breaking");
    const piece = (len: number, w: number) => ({
      kind: "BROKEN" as const,
      sidesMm: [len, w, len, w],
      boundingLengthMm: len,
      boundingWidthMm: w,
      thicknessMm: null,
      areaM2: null,
      block: "A",
      landmark: "",
    });
    const res = await breakSlabFromBatch({
      batchId,
      pieces: [piece(120, 80), piece(90, 60), piece(50, 40)],
      byUserId: S.actorId!,
      cause: { code: "MOVE_BREAK", labelRu: "Бой при перемещении", otherNote: null },
    });

    expect(res.pieceIds).toHaveLength(3);
    expect(res.slabsFreeAfter).toBe(19);
    expect(await slabsFree(batchId)).toBe(19);

    const slab = await db.slab.findUniqueOrThrow({
      where: { id: res.slabId },
      select: { status: true, batchId: true },
    });
    expect(slab).toEqual({ status: "BROKEN_OFFCUT", batchId });

    const pieces = await db.piece.findMany({
      where: { id: { in: res.pieceIds } },
      select: {
        originSlabId: true,
        boundingLengthMm: true,
        boundingWidthMm: true,
        thicknessMm: true,
        areaM2: true,
      },
      orderBy: { boundingLengthMm: "desc" },
    });
    expect(pieces.map((p) => [p.boundingLengthMm, p.boundingWidthMm])).toEqual([
      [120, 80],
      [90, 60],
      [50, 40],
    ]);
    for (const p of pieces) {
      expect(p.originSlabId).toBe(res.slabId);
      expect(Number(p.thicknessMm)).toBe(2); // толщина партии
    }
    expect(Number(pieces[0].areaM2)).toBeCloseTo(0.96, 3);

    // Место партии: в блоке A стало на 1 плиту меньше.
    const locs = await db.batchLocation.findMany({ where: { batchId }, select: { slabsHere: true } });
    expect(locs.reduce((s, l) => s + (l.slabsHere ?? 0), 0)).toBe(19);
  });
});
