// Тендер ТЗ T-18/T-19 — разрез по чертежу и правка формы на живой БД:
// инвариант партии §3 (свободный остаток до = после), статус SPLIT, части с
// формой и габаритом на месте исходной, продажа части одной транзакцией,
// гонка двух разрезов одной плиты.
//
// Darvoza: DATABASE_URL bo'lmasa — o'tkazib yuboriladi.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DB_URL = process.env.DATABASE_URL;

describe.skipIf(!DB_URL)("Разрез по чертежу / форма — БД", () => {
  let db: typeof import("@/lib/db").db;
  let lib: typeof import("@/lib/razbit-shape");
  let rem: typeof import("@/lib/batch-remainders");
  const tag = randomUUID().slice(0, 8);
  let userId = "";
  let stoneTypeId = "";
  let batchId = "";

  async function free() {
    const b = await db.batch.findUniqueOrThrow({ where: { id: batchId } });
    const agg = (await rem.getBatchRemainders(db, [batchId])).get(batchId) ?? rem.EMPTY_AGGREGATE;
    return rem.freeRemainderFromAggregate(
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
  }

  async function newSlab(label: string, areaM2 = 6) {
    return db.slab.create({
      data: {
        batchId,
        stoneTypeId,
        label: `${label}-${tag}`,
        lengthMm: 300,
        widthMm: 200,
        thicknessMm: "2",
        areaM2: String(areaM2),
        isAreaEstimated: false,
        block: "А",
        landmark: "1",
        separatedById: userId,
      },
    });
  }

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
    lib = await import("@/lib/razbit-shape");
    rem = await import("@/lib/batch-remainders");
    const u = await db.user.create({ data: { name: `cut-test-${tag}`, role: "OWNER" } });
    userId = u.id;
    const st = await db.stoneType.create({
      data: { name: `Тест разреза ${tag}`, rockType: "мрамор", qrSlug: `cut-${tag}` },
    });
    stoneTypeId = st.id;
    const b = await db.batch.create({
      data: { stoneTypeId, arrivedAt: new Date(), slabsTotal: 10, areaTotalM2: "60" },
    });
    batchId = b.id;
  });

  afterAll(async () => {
    if (!db || !batchId) return;
    const pieces = await db.piece.findMany({ where: { stoneTypeId }, select: { id: true } });
    const slabs = await db.slab.findMany({ where: { stoneTypeId }, select: { id: true } });
    const ids = [...pieces.map((p) => p.id), ...slabs.map((s) => s.id)];
    const sales = await db.saleRecord.findMany({
      where: { OR: [{ pieceId: { in: ids } }, { slabId: { in: ids } }] },
      select: { id: true },
    });
    const saleIds = sales.map((s) => s.id);
    await db.shipmentLine.deleteMany({ where: { OR: [{ pieceId: { in: ids } }, { slabId: { in: ids } }] } });
    await db.shipment.deleteMany({ where: { saleRecordId: { in: saleIds } } });
    await db.payment.deleteMany({ where: { saleRecordId: { in: saleIds } } });
    await db.debt.deleteMany({ where: { saleRecordId: { in: saleIds } } });
    await db.saleRecord.deleteMany({ where: { id: { in: saleIds } } });
    await db.auditLog.deleteMany({ where: { userId } });
    await db.reservation.deleteMany({ where: { OR: [{ pieceId: { in: ids } }, { slabId: { in: ids } }] } });
    await db.piece.deleteMany({ where: { stoneTypeId } });
    await db.slab.deleteMany({ where: { stoneTypeId } });
    await db.batch.deleteMany({ where: { id: batchId } });
    await db.stoneType.deleteMany({ where: { id: stoneTypeId } });
    await db.user.deleteMany({ where: { id: userId } });
  });

  it("плита: отрезать полосу 60 см → SPLIT, 2 остатка с формой, остаток партии не изменился", async () => {
    const slab = await newSlab("S1");
    const before = await free();
    const res = await lib.cutUnit({
      unit: { type: "SLAB", id: slab.id },
      lines: [{ type: "offset", side: 0, distance: 60 }],
      purpose: "KEEP",
      part: 1,
      byUserId: userId,
    });
    expect(res.parts).toHaveLength(2);
    const after = await free();
    expect(after).toEqual(before);

    const s = await db.slab.findUniqueOrThrow({ where: { id: slab.id } });
    expect(s.status).toBe("SPLIT");
    const pieces = await db.piece.findMany({ where: { originSlabId: slab.id }, orderBy: { areaM2: "desc" } });
    expect(pieces).toHaveLength(2);
    expect(pieces.map((p) => [p.boundingLengthMm, p.boundingWidthMm])).toEqual([
      [300, 140],
      [300, 60],
    ]);
    expect(pieces.map((p) => Number(p.areaM2))).toEqual([4.2, 1.8]);
    expect(pieces.every((p) => p.kind === "OFFCUT" && p.block === "А" && p.landmark === "1")).toBe(true);
    expect(pieces.every((p) => p.batchId === batchId && Number(p.thicknessMm) === 2)).toBe(true);
    expect((pieces[0].shape as { points: unknown[] }).points).toHaveLength(4);
    const audit = await db.auditLog.findFirst({ where: { entityId: slab.id, action: "CUT" } });
    expect(audit).not.toBeNull();

    // SPLIT — терминал: второй разрез отказан.
    await expect(
      lib.cutUnit({
        unit: { type: "SLAB", id: slab.id },
        lines: [{ type: "offset", side: 0, distance: 10 }],
        purpose: "BREAK",
        part: null,
        byUserId: userId,
      }),
    ).rejects.toMatchObject({ code: "BAD_STATUS" });
  });

  it("прямой кусок партии: бой на 4 осколка → части без партии, остаток партии тот же", async () => {
    const direct = await db.piece.create({
      data: {
        stoneTypeId,
        batchId,
        kind: "BROKEN",
        sidesMm: [100, 80, 100, 80],
        boundingLengthMm: 100,
        boundingWidthMm: 80,
        areaM2: "0.8",
        block: "Б",
        landmark: "2",
        createdById: userId,
      },
    });
    const before = await free();
    const res = await lib.cutUnit({
      unit: { type: "PIECE", id: direct.id },
      lines: [
        { type: "offset", side: 0, distance: 30 },
        { type: "offset", side: 1, distance: 40 },
      ],
      purpose: "BREAK",
      part: null,
      byUserId: userId,
    });
    expect(res.parts).toHaveLength(4);
    expect(res.parts.every((p) => p.kind === "BROKEN" && p.role === "SHARD")).toBe(true);
    expect(await free()).toEqual(before);
    const kids = await db.piece.findMany({ where: { id: { in: res.parts.map((p) => p.pieceId) } } });
    expect(kids.every((k) => k.batchId === null && k.originSlabId === null && k.block === "Б")).toBe(true);
    expect(kids.reduce((s, k) => s + Number(k.areaM2), 0)).toBeCloseTo(0.8, 6);
    expect((await db.piece.findUniqueOrThrow({ where: { id: direct.id } })).status).toBe("SPLIT");
  });

  it("продажа части: SaleRecord на кусок + отгрузка в той же транзакции, остаток — OFFCUT", async () => {
    const slab = await newSlab("S2");
    const before = await free();
    const res = await lib.cutUnit({
      unit: { type: "SLAB", id: slab.id },
      lines: [{ type: "points", sideA: 0, offsetA: 120, sideB: 2, offsetB: 180 }],
      purpose: "SELL",
      part: 1,
      sale: {
        customerName: "Клиент разреза",
        customerContact: null,
        price: 150,
        paymentMethod: "CASH",
        currency: "USD",
      },
      byUserId: userId,
    });
    expect(res.sale?.saleId).toBeTruthy();
    const sold = res.parts.find((p) => p.role === "SOLD")!;
    expect(sold.boundingLengthMm).toBe(200);
    expect(sold.boundingWidthMm).toBe(120);
    const soldPiece = await db.piece.findUniqueOrThrow({ where: { id: sold.pieceId } });
    expect(soldPiece.status).toBe("SOLD");
    const sale = await db.saleRecord.findUniqueOrThrow({ where: { id: res.sale!.saleId } });
    expect(sale.targetType).toBe("PIECE");
    expect(sale.pieceId).toBe(sold.pieceId);
    expect(Number(sale.price)).toBe(150);
    const remainder = res.parts.find((p) => p.role === "REMAINDER")!;
    expect((await db.piece.findUniqueOrThrow({ where: { id: remainder.pieceId } })).status).toBe("AVAILABLE");
    expect(await db.shipment.count({ where: { saleRecordId: sale.id } })).toBe(1);
    expect(await free()).toEqual(before);
  });

  it("продажа без цены — откат ВСЕГО разреза (плита осталась целой)", async () => {
    const slab = await newSlab("S3");
    await expect(
      lib.cutUnit({
        unit: { type: "SLAB", id: slab.id },
        lines: [{ type: "offset", side: 1, distance: 50 }],
        purpose: "SELL",
        part: 0,
        sale: { customerName: "Без цены", price: null, paymentMethod: "CASH", currency: "USD" },
        byUserId: userId,
      }),
    ).rejects.toMatchObject({ code: "SALE" });
    expect((await db.slab.findUniqueOrThrow({ where: { id: slab.id } })).status).toBe("AVAILABLE");
    expect(await db.piece.count({ where: { originSlabId: slab.id } })).toBe(0);
  });

  it("гонка: два разреза одной плиты одновременно — проходит ровно один", async () => {
    const slab = await newSlab("S4");
    const run = () =>
      lib.cutUnit({
        unit: { type: "SLAB", id: slab.id },
        lines: [{ type: "offset", side: 0, distance: 100 }],
        purpose: "KEEP",
        part: 0,
        byUserId: userId,
      });
    const results = await Promise.allSettled([run(), run()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(["BAD_STATUS", "STATUS_CHANGED"]).toContain(rejected.reason.code);
    expect(await db.piece.count({ where: { originSlabId: slab.id } })).toBe(2);
  });

  it("линия мимо камня — ошибка, ничего не записано", async () => {
    const slab = await newSlab("S5");
    await expect(
      lib.cutUnit({
        unit: { type: "SLAB", id: slab.id },
        lines: [{ type: "offset", side: 0, distance: 500 }],
        purpose: "KEEP",
        part: 0,
        byUserId: userId,
      }),
    ).rejects.toMatchObject({ code: "CUT_MISSES" });
    expect((await db.slab.findUniqueOrThrow({ where: { id: slab.id } })).status).toBe("AVAILABLE");
  });

  it("форма плиты: Г-форма → габарит и площадь пересчитаны, SHAPE_EDIT в журнале", async () => {
    const slab = await newSlab("S6");
    const { shapeFromInput } = await import("@/lib/geometry");
    const shape = shapeFromInput([300, 100, 150, 100, 150, 200], [90, 90, 270, 90, 90])!;
    const r = await lib.saveUnitShape({ unit: { type: "SLAB", id: slab.id }, shape, rect: null, byUserId: userId });
    expect(r).toMatchObject({ length: 300, width: 200, areaM2: 4.5 });
    const s = await db.slab.findUniqueOrThrow({ where: { id: slab.id } });
    expect(Number(s.areaM2)).toBe(4.5);
    expect((s.shape as { points: unknown[] }).points).toHaveLength(6);
    expect(await db.auditLog.count({ where: { entityId: slab.id, action: "SHAPE_EDIT" } })).toBe(1);
    // Обратно в прямоугольник — форма снята.
    await lib.saveUnitShape({ unit: { type: "SLAB", id: slab.id }, shape: null, rect: { length: 300, width: 200 }, byUserId: userId });
    const s2 = await db.slab.findUniqueOrThrow({ where: { id: slab.id } });
    expect(s2.shape).toBeNull();
    expect(Number(s2.areaM2)).toBe(6);
  });

  it("форма, которая «съела» бы свободные м² партии, — отказ", async () => {
    const slab = await newSlab("S7");
    const f = await free();
    const huge = (f.areaFreeM2 ?? 0) + 10; // м² сверх свободного
    const side = Math.ceil(Math.sqrt(huge) * 100);
    await expect(
      lib.saveUnitShape({ unit: { type: "SLAB", id: slab.id }, shape: null, rect: { length: side, width: side }, byUserId: userId }),
    ).rejects.toMatchObject({ code: "AREA_OVER_FREE" });
    expect(Number((await db.slab.findUniqueOrThrow({ where: { id: slab.id } })).areaM2)).toBe(6);
  });
});
