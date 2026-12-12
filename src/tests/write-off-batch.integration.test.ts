// «Списать» партии (видео зав. склада, 2026-12) на реальной БД через server
// action writeOffBatch: право по флагу сотрудника, однородная партия (плиты →
// площадь плиты, место на карте), узор (партия = Σ узоров), брони держат объём,
// двойной тап по mutationId, поштучная партия — отказ, журнал WRITE_OFF.
//
// Darvoza: DATABASE_URL bo'lmasa — o'tkazib yuboriladi.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const DB_URL = process.env.DATABASE_URL;

const S = vi.hoisted(() => ({
  user: null as null | { id: string; role: string; canWriteOff: boolean; canSeePurchasePrice: boolean },
}));

vi.mock("@/lib/session", () => ({
  getCurrentUser: async () => S.user,
}));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "ru" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.skipIf(!DB_URL)("«Списать» партии (БД)", () => {
  let db: typeof import("@/lib/db").db;
  let ownerId = "";
  let warehouseId = "";
  let stoneTypeId = "";
  const batchIds: string[] = [];
  const mutationIds: string[] = [];

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
    ownerId = (await db.user.findFirstOrThrow({ where: { email: "owner@onyx.local" } })).id;
    warehouseId = (await db.user.findFirstOrThrow({ where: { email: "warehouse@onyx.local" } })).id;
    stoneTypeId = (await db.stoneType.findFirstOrThrow({ select: { id: true } })).id;
  });

  beforeEach(() => {
    S.user = { id: ownerId, role: "OWNER", canWriteOff: false, canSeePurchasePrice: true };
  });

  afterAll(async () => {
    if (!db) return;
    await db.auditLog.deleteMany({ where: { entityId: { in: batchIds } } });
    await db.mutationReceipt.deleteMany({ where: { mutationId: { in: mutationIds } } });
    for (const batchId of batchIds) {
      await db.reservation.deleteMany({ where: { batchId } });
      await db.slab.deleteMany({ where: { batchId } });
      await db.batchLocation.deleteMany({ where: { batchId } });
      await db.batchPattern.deleteMany({ where: { batchId } });
      await db.batch.deleteMany({ where: { id: batchId } });
    }
  });

  async function homogeneous(slabs = 10, trackSlabs = false) {
    const b = await db.batch.create({
      data: {
        stoneTypeId,
        arrivedAt: new Date("2026-12-10"),
        supplierNote: "write-off test",
        slabsTotal: slabs,
        areaTotalM2: (slabs * 4.5).toFixed(3),
        areaManual: false,
        lengthMm: 300,
        widthMm: 150,
        thicknessMm: "2.0",
        trackSlabs,
        locations: {
          create: [{ block: "A", landmark: "", slabsHere: slabs, areaHereM2: (slabs * 4.5).toFixed(3) }],
        },
      },
      select: { id: true },
    });
    batchIds.push(b.id);
    return b.id;
  }

  async function writeOff(fields: Record<string, string>, prevSeq = 0) {
    const { writeOffBatch } = await import("@/app/kamen/write-off-actions");
    const mutationId = fields.mutationId ?? randomUUID();
    mutationIds.push(mutationId);
    const f = new FormData();
    f.set("stoneTypeId", stoneTypeId);
    f.set("mutationId", mutationId);
    f.set("unit", "slabs");
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return writeOffBatch({ okSeq: prevSeq }, f);
  }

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

  it("склад без флага — отказ, ничего не меняется; с флагом — списывает", async () => {
    const batchId = await homogeneous();
    S.user = { id: warehouseId, role: "WAREHOUSE", canWriteOff: false, canSeePurchasePrice: false };
    const denied = await writeOff({ batchId, qty: "1", reason: "BROKEN" });
    expect(denied.error).toMatch(/Списывать может/);
    expect(await free(batchId)).toEqual({ slabs: 10, area: 45 });

    S.user = { ...S.user, canWriteOff: true };
    const ok = await writeOff({ batchId, qty: "2", reason: "BROKEN" });
    expect(ok.error).toBeUndefined();
    expect(ok.okSeq).toBe(1);
    expect(ok.ok).toMatch(/2 плиты/);
    expect(await free(batchId)).toEqual({ slabs: 8, area: 36 });
    const loc = await db.batchLocation.findFirstOrThrow({ where: { batchId } });
    expect(loc.slabsHere).toBe(8);
    const audit = await db.auditLog.findFirstOrThrow({
      where: { entityId: batchId, action: "WRITE_OFF" },
    });
    expect(audit.userId).toBe(warehouseId);
    expect(audit.entityType).toBe("Batch");
    expect(audit.payload).toMatchObject({ qtySlabs: 2, qtyAreaM2: 9, reasonCode: "BROKEN" });
    // Продажей не считается: продано по-прежнему 0, SaleRecord нет.
    const b = await db.batch.findUniqueOrThrow({ where: { id: batchId } });
    expect(b.slabsSoldDirect).toBe(0);
    expect(await db.saleRecord.count({ where: { batchId } })).toBe(0);
  });

  it("м²; «Другое» без комментария — ошибка поля, с комментарием — проходит", async () => {
    const batchId = await homogeneous();
    const noComment = await writeOff({ batchId, unit: "m2", qty: "3,5", reason: "OTHER" });
    expect(noComment.fieldErrors?.comment).toMatch(/Другое/);
    const ok = await writeOff({ batchId, unit: "m2", qty: "3,5", reason: "OTHER", comment: "образец ушёл" });
    expect(ok.error).toBeUndefined();
    expect((await free(batchId)).area).toBe(41.5);
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: batchId, action: "WRITE_OFF" } });
    expect(audit.payload).toMatchObject({ reason: "Другое: образец ушёл", qtySlabs: null, qtyAreaM2: 3.5 });
  });

  it("не больше свободного минус брони; двойной тап списывает один раз", async () => {
    const batchId = await homogeneous(5);
    await db.reservation.create({
      data: {
        targetType: "BATCH_VOLUME",
        batchId,
        qtySlabs: 3,
        managerId: ownerId,
        customerName: "Бронь-тест",
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const tooMuch = await writeOff({ batchId, qty: "3", reason: "DEFECT" });
    expect(tooMuch.error).toMatch(/в брони/);
    expect((await free(batchId)).slabs).toBe(5);

    const mutationId = randomUUID();
    const a = await writeOff({ batchId, qty: "2", reason: "DEFECT", mutationId });
    const b = await writeOff({ batchId, qty: "2", reason: "DEFECT", mutationId });
    expect(a.error).toBeUndefined();
    expect(b.error).toBeUndefined();
    expect((await free(batchId)).slabs).toBe(3);
    expect(await db.auditLog.count({ where: { entityId: batchId, action: "WRITE_OFF" } })).toBe(1);
  });

  it("смешанная партия: нужен узор; списание уменьшает узор и партию одинаково", async () => {
    const batchId = await homogeneous(10);
    await db.batchLocation.deleteMany({ where: { batchId } });
    const pat = await db.batchPattern.create({
      data: {
        batchId,
        description: "WO светлый",
        lengthMm: 300,
        widthMm: 150,
        thicknessMm: "2.0",
        slabsCount: 6,
        areaM2: "27.000",
        areaManual: false,
      },
    });
    await db.batchPattern.create({
      data: {
        batchId,
        description: "WO тёмный",
        lengthMm: 300,
        widthMm: 150,
        thicknessMm: "2.0",
        slabsCount: 4,
        areaM2: "18.000",
        areaManual: false,
      },
    });
    const noPattern = await writeOff({ batchId, qty: "1", reason: "SOLD" });
    expect(noPattern.error).toMatch(/выберите узор/);

    const tooMuch = await writeOff({ batchId, batchPatternId: pat.id, qty: "7", reason: "SOLD" });
    expect(tooMuch.error).toMatch(/В узоре столько нет/);

    const ok = await writeOff({ batchId, batchPatternId: pat.id, qty: "2", reason: "SOLD" });
    expect(ok.error).toBeUndefined();
    expect(await free(batchId)).toEqual({ slabs: 8, area: 36 });
    const { loadPatternStock } = await import("@/lib/pattern-stock");
    const stock = await loadPatternStock(db, [batchId]);
    expect(stock.get(pat.id)?.slabsFree).toBe(4);
    const sum = [...stock.values()].reduce((s, p) => s + p.slabsFree, 0);
    expect(sum).toBe(8); // партия = Σ узоров
  });

  it("поштучная партия — отказ со ссылкой на карточку плиты", async () => {
    const batchId = await homogeneous(3, true);
    const r = await writeOff({ batchId, qty: "1", reason: "BROKEN" });
    expect(r.error).toMatch(/поштучно/);
    expect((await free(batchId)).slabs).toBe(3);
  });

  it("история: строка списания говорит сколько и почему", async () => {
    const { historyLineRu } = await import("@/lib/history-labels");
    const line = historyLineRu({
      id: "x",
      action: "WRITE_OFF",
      entityType: "Batch",
      entityId: "b1",
      createdAt: new Date(),
      userId: null,
      payload: { qtySlabs: 2, qtyAreaM2: 9, reason: "Раскололась", code: "ONX-1" },
    } as never);
    expect(line).toMatch(/^Списание/);
    expect(line).toMatch(/2/);
    expect(line).toMatch(/Раскололась/);
  });
});
