// QA-2 (склад) — на настоящей БД:
//  • поштучная партия С УЗОРАМИ: правка размера узора (владелец и склад) не
//    сдвигает м² узора/партии от суммы площадей плит (свободный остаток = 0);
//  • бой плиты: сумма площадей кусков больше площади плиты (+5 %) — отказ,
//    плита остаётся в наличии.
//
// Darvoza: DATABASE_URL bo'lmasa — o'tkazib yuboriladi.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DB_URL = process.env.DATABASE_URL;

describe.skipIf(!DB_URL)("QA-2 — поштучная партия с узорами и предел площади боя (БД)", () => {
  let db: typeof import("@/lib/db").db;
  let actorId = "";
  let batchId = "";
  let patA = "";
  let patB = "";

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
    const owner = await db.user.findFirst({ where: { email: "owner@onyx.local" }, select: { id: true } });
    actorId = owner!.id;
    const st = await db.stoneType.findFirst({ select: { id: true } });
    // 2 узора авто-площади: 3 × 280×160 = 13,44 м² и 2 × 300×150 = 9 м².
    const batch = await db.batch.create({
      data: {
        stoneTypeId: st!.id,
        arrivedAt: new Date("2026-12-01"),
        supplierNote: "QA-2 tracked patterns",
        slabsTotal: 5,
        areaTotalM2: "22.44",
        areaManual: false,
        patterns: {
          create: [
            { description: "QA-2 узор А", thicknessMm: "2.0", lengthMm: 280, widthMm: 160, slabsCount: 3, areaM2: "13.44", areaManual: false },
            { description: "QA-2 узор Б", thicknessMm: "2.0", lengthMm: 300, widthMm: 150, slabsCount: 2, areaM2: "9", areaManual: false },
          ],
        },
      },
      include: { patterns: { orderBy: { createdAt: "asc" } } },
    });
    batchId = batch.id;
    patA = batch.patterns.find((p) => p.description === "QA-2 узор А")!.id;
    patB = batch.patterns.find((p) => p.description === "QA-2 узор Б")!.id;
    const { trackBatchSlabsInTx } = await import("@/lib/slab-tracking");
    const r = await db.$transaction((tx) => trackBatchSlabsInTx(tx, { batchId, actorId, source: "CONVERT" }));
    expect(r.created).toBe(5);
  });

  afterAll(async () => {
    if (!db || !batchId) return;
    const slabs = await db.slab.findMany({ where: { batchId }, select: { id: true } });
    const pieces = await db.piece.findMany({ where: { batchId }, select: { id: true } });
    await db.auditLog.deleteMany({
      where: { entityId: { in: [batchId, ...slabs.map((s) => s.id), ...pieces.map((p) => p.id)] } },
    });
    await db.piece.deleteMany({ where: { batchId } });
    await db.slab.deleteMany({ where: { batchId } });
    await db.batchLocation.deleteMany({ where: { batchId } });
    await db.batchPattern.deleteMany({ where: { batchId } });
    await db.batch.deleteMany({ where: { id: batchId } });
  });

  async function state() {
    const b = await db.batch.findUniqueOrThrow({
      where: { id: batchId },
      include: { patterns: true, slabs: { select: { areaM2: true, batchPatternId: true } } },
    });
    const sum = (rows: { areaM2: unknown }[]) =>
      Math.round(rows.reduce((s, x) => s + Number(x.areaM2 ?? 0), 0) * 1000) / 1000;
    return {
      b,
      batchArea: Number(b.areaTotalM2),
      slabArea: sum(b.slabs),
      pat: (id: string) => Number(b.patterns.find((p) => p.id === id)!.areaM2),
      patSlabArea: (id: string) => sum(b.slabs.filter((s) => s.batchPatternId === id)),
    };
  }

  async function edit(canEditQuantity: boolean, sizeA: [number, number]) {
    const { applyBatchEdit } = await import("@/lib/batch-edit");
    const { b } = await state();
    const pats = [...b.patterns].sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime());
    await applyBatchEdit({
      batchId,
      expected: {
        slabsTotal: b.slabsTotal,
        areaTotalM2: Number(b.areaTotalM2),
        slabsSoldDirect: b.slabsSoldDirect,
        areaSoldDirectM2: Number(b.areaSoldDirectM2),
        lengthMm: b.lengthMm,
        widthMm: b.widthMm,
        thicknessMm: b.thicknessMm === null ? null : Number(b.thicknessMm),
        supplierNote: b.supplierNote,
        arrivedAtIso: b.arrivedAt.toISOString().slice(0, 10),
      },
      slabsTotal: b.slabsTotal,
      areaTotalM2: Number(b.areaTotalM2),
      lengthMm: b.lengthMm,
      widthMm: b.widthMm,
      thicknessMm: b.thicknessMm === null ? null : Number(b.thicknessMm),
      supplierNote: b.supplierNote,
      arrivedAt: b.arrivedAt,
      locations: [],
      patterns: pats.map((p) => {
        const isA = p.id === patA;
        const l = isA ? sizeA[0] : p.lengthMm;
        const w = isA ? sizeA[1] : p.widthMm;
        return {
          id: p.id,
          description: p.description,
          thicknessMm: p.thicknessMm === null ? null : Number(p.thicknessMm),
          lengthMm: l,
          widthMm: w,
          slabsCount: p.slabsCount,
          // Форма владельца шлёт пересчитанные «авто» м² — сервер их не берёт.
          areaM2: canEditQuantity && l && w ? (l * w * p.slabsCount) / 10_000 : Number(p.areaM2),
          ...(canEditQuantity ? { areaManual: false } : {}),
        };
      }),
      canEditQuantity,
      actorId,
    } as Parameters<typeof applyBatchEdit>[0]);
  }

  it("после перевода: м² партии = Σ узоров = Σ плит", async () => {
    const s = await state();
    expect(s.batchArea).toBeCloseTo(22.44, 3);
    expect(s.slabArea).toBeCloseTo(22.44, 2);
    expect(s.patSlabArea(patA)).toBeCloseTo(13.44, 2);
    expect(s.patSlabArea(patB)).toBeCloseTo(9, 2);
  });

  it("склад меняет размер узора: м² узора и партии остаются за плитами", async () => {
    await edit(false, [300, 200]);
    const s = await state();
    expect(s.b.patterns.find((p) => p.id === patA)!.lengthMm).toBe(300);
    expect(s.pat(patA)).toBeCloseTo(13.44, 3);
    expect(s.batchArea).toBeCloseTo(22.44, 3);
    expect(s.batchArea).toBeCloseTo(s.slabArea, 2);
  });

  it("владелец меняет размер узора (форма шлёт пересчитанные м²): дрейфа нет", async () => {
    await edit(true, [250, 100]);
    const s = await state();
    expect(s.b.patterns.find((p) => p.id === patA)!.widthMm).toBe(100);
    expect(s.pat(patA)).toBeCloseTo(13.44, 3);
    expect(s.pat(patB)).toBeCloseTo(9, 3);
    expect(s.batchArea).toBeCloseTo(22.44, 3);
    expect(s.batchArea).toBeCloseTo(s.slabArea, 2);
  });

  it("бой плиты: куски на 20 м² из плиты 4,48 м² — отказ, плита цела; в пределах 5 % — проходит", async () => {
    const { breakSlab, BreakError } = await import("@/lib/breaking");
    const slab = await db.slab.findFirstOrThrow({
      where: { batchId, batchPatternId: patA, status: "AVAILABLE" },
      select: { id: true, areaM2: true },
    });
    const piece = (len: number, wid: number) => ({
      kind: "BROKEN" as const,
      sidesMm: [len, wid, len, wid],
      boundingLengthMm: len,
      boundingWidthMm: wid,
      thicknessMm: 2,
      areaM2: (len * wid) / 10_000,
      block: "A",
      landmark: "",
    });
    const cause = { code: "MOVE_BREAK" as const, labelRu: "Бой при перемещении", otherNote: null };
    const call = (pieces: ReturnType<typeof piece>[]) =>
      breakSlab({ slabId: slab.id, pieces, byUserId: actorId, cause });

    await expect(call([piece(1000, 200)])).rejects.toMatchObject({ code: "PIECES_EXCEED_SLAB" });
    await expect(call([piece(1000, 200)])).rejects.toBeInstanceOf(BreakError);
    expect((await db.slab.findUniqueOrThrow({ where: { id: slab.id } })).status).toBe("AVAILABLE");
    expect(await db.piece.count({ where: { originSlabId: slab.id } })).toBe(0);

    // 4,48 м² × 1,05 = 4,704: два куска 2,34 + 2,34 = 4,68 м² — в допуске.
    const ok = await call([piece(234, 100), piece(234, 100)]);
    expect(ok.pieceIds).toHaveLength(2);
    expect((await db.slab.findUniqueOrThrow({ where: { id: slab.id } })).status).toBe("BROKEN_OFFCUT");
  });
});
