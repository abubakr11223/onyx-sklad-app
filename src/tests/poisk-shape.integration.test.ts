// Тендер ТЗ T-20 — поиск под форму на живой БД: 20 000 единиц, грубый SQL по
// габариту + точная проверка формы — меньше 5 с. Тот же запрос, что у блока
// «Под форму заказа» (piecesWhere / slabsWhere + rankShapeFits).
//
// Darvoza: DATABASE_URL bo'lmasa — o'tkazib yuboriladi.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orderNeed, rankShapeFits, SHAPE_FIT_MAX_CANDIDATES, parseOrderShapeParam } from "@/lib/poisk-shape";
import { piecesWhere, slabsWhere } from "@/lib/poisk-search";
import { shapeFromInput } from "@/lib/geometry";

const DB_URL = process.env.DATABASE_URL;

describe.skipIf(!DB_URL)("Поиск под форму — 20 000 единиц", () => {
  let db: typeof import("@/lib/db").db;
  const tag = randomUUID().slice(0, 8);
  const stoneName = `Тест формы ${tag}`;
  let userId = "";
  let stoneTypeId = "";
  let batchId = "";

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
    const u = await db.user.create({ data: { name: `fit-test-${tag}`, role: "OWNER" } });
    userId = u.id;
    const st = await db.stoneType.create({ data: { name: stoneName, rockType: "мрамор", qrSlug: `fit-${tag}` } });
    stoneTypeId = st.id;
    const b = await db.batch.create({ data: { stoneTypeId, arrivedAt: new Date(), slabsTotal: 0, areaTotalM2: "0" } });
    batchId = b.id;
    let seed = 11;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const L = shapeFromInput([200, 100, 100, 50, 100, 50], [90, 90, 90, 270, 90])!;
    const rows = Array.from({ length: 20_000 }, (_, i) => {
      const len = Math.round(40 + rnd() * 260);
      const wid = Math.round(30 + rnd() * 150);
      const shaped = i % 10 === 0;
      return {
        stoneTypeId,
        batchId,
        kind: (i % 2 ? "OFFCUT" : "BROKEN") as "OFFCUT" | "BROKEN",
        sidesMm: shaped ? L.sides : [len, wid, len, wid],
        boundingLengthMm: shaped ? 200 : len,
        boundingWidthMm: shaped ? 100 : wid,
        areaM2: shaped ? "1.5" : String(Math.round(len * wid) / 10_000),
        block: "А",
        landmark: "1",
        createdById: userId,
        ...(shaped ? { shape: L as unknown as object } : {}),
      };
    });
    for (let i = 0; i < rows.length; i += 5000) {
      await db.piece.createMany({ data: rows.slice(i, i + 5000) });
    }
  }, 120_000);

  afterAll(async () => {
    if (!db || !stoneTypeId) return;
    await db.piece.deleteMany({ where: { stoneTypeId } });
    await db.batch.deleteMany({ where: { id: batchId } });
    await db.stoneType.deleteMany({ where: { id: stoneTypeId } });
    await db.user.deleteMany({ where: { id: userId } });
  }, 120_000);

  it("Г-деталь 120×60: SQL + проверка формы < 5 с, результат упорядочен по отходу", async () => {
    const order = parseOrderShapeParam("120,60,60,30,60,30|90,90,90,270,90")!.points;
    const { needMax, needMin } = orderNeed(order);
    const t0 = performance.now();
    const [pieces, slabs] = await Promise.all([
      db.piece.findMany({
        where: piecesWhere(stoneName, needMax, needMin),
        select: { id: true, shape: true, sidesMm: true, boundingLengthMm: true, boundingWidthMm: true },
        orderBy: [{ boundingAreaMm2: "asc" }, { id: "asc" }],
        take: SHAPE_FIT_MAX_CANDIDATES,
      }),
      db.slab.findMany({
        where: slabsWhere(stoneName, needMax, needMin),
        select: { id: true, shape: true, lengthMm: true, widthMm: true },
        take: SHAPE_FIT_MAX_CANDIDATES,
      }),
    ]);
    const fits = rankShapeFits(order, [
      ...pieces.map((p) => ({
        id: p.id,
        unit: "PIECE" as const,
        shape: p.shape,
        length: p.boundingLengthMm,
        width: p.boundingWidthMm,
        sidesMm: p.sidesMm,
      })),
      ...slabs.map((s) => ({ id: s.id, unit: "SLAB" as const, shape: s.shape, length: s.lengthMm, width: s.widthMm })),
    ]);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(5000);
    expect(fits.length).toBeGreaterThan(0);
    for (let i = 1; i < fits.length; i++) expect(fits[i].wasteM2).toBeGreaterThanOrEqual(fits[i - 1].wasteM2 - 1e-9);
    console.log(`[poisk-shape] 20000 pieces: ${pieces.length} candidates, ${fits.length} fit, ${ms.toFixed(0)} ms`);
  }, 30_000);
});
