// QA /otgruzki — параллельные частичные отгрузки по м² теряли количество
// (lost update): optimistic lock проверял только qtyShippedSlabs, которое у
// заказа по м² не меняется. Три параллельных «по 2 м²» давали +2, а не +6.
// Здесь — НАСТОЯЩАЯ БД (Postgres READ COMMITTED), три параллельных вызова.
//
// Darvoza: DATABASE_URL bo'lmasa (CI, oddiy `npm test`) — o'tkazib yuboriladi.
//   DATABASE_URL="postgresql://…" npx vitest run src/tests/shipment-confirm-concurrency.integration.test.ts
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DB_URL = process.env.DATABASE_URL;

describe.skipIf(!DB_URL)("confirmShipment — параллельные частичные по м² (БД)", () => {
  let db: typeof import("@/lib/db").db;
  let confirmShipment: typeof import("@/lib/shipments").confirmShipment;
  let userId = "";
  let batchId = "";
  const shipmentIds: string[] = [];

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
    confirmShipment = (await import("@/lib/shipments")).confirmShipment;
    const u = await db.user.create({
      data: { name: `qa-concurrency-${randomUUID().slice(0, 8)}`, role: "WAREHOUSE" },
      select: { id: true },
    });
    userId = u.id;
    // Любая существующая партия — только как ссылка (CHECK: BATCH_VOLUME ⇒ batchId).
    // Confirm партию не трогает (design §4).
    const b = await db.batch.findFirst({ select: { id: true } });
    batchId = b!.id;
  });

  afterAll(async () => {
    if (!db) return;
    await db.auditLog.deleteMany({ where: { entityId: { in: shipmentIds } } });
    await db.shipment.deleteMany({ where: { id: { in: shipmentIds } } }); // lines cascade
    if (userId) await db.user.deleteMany({ where: { id: userId } });
  });

  async function makeShipment(orderedArea: string, shippedArea: string) {
    const s = await db.shipment.create({
      data: {
        kind: "SHOWROOM",
        managerId: userId,
        lines: {
          create: {
            targetType: "BATCH_VOLUME",
            batchId,
            qtyOrderedAreaM2: orderedArea,
            qtyShippedAreaM2: shippedArea,
          },
        },
      },
      select: { id: true, lines: { select: { id: true } } },
    });
    shipmentIds.push(s.id);
    return s;
  }

  it("3 × 2 м² одновременно → все учтены (2,5 + 6 = 8,5)", async () => {
    const s = await makeShipment("12.5", "2.5");
    const res = await Promise.allSettled(
      [0, 1, 2].map(() => confirmShipment({ shipmentId: s.id, actorId: userId, qtyAreaM2: 2 })),
    );
    expect(res.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
    const line = await db.shipmentLine.findUniqueOrThrow({ where: { id: s.lines[0].id } });
    expect(Number(line.qtyShippedAreaM2.toString())).toBeCloseTo(8.5, 3);
    const audits = await db.auditLog.count({
      where: { entityId: s.id, action: "SHIPMENT_CONFIRM" },
    });
    expect(audits).toBe(3);
  });

  it("параллельно больше остатка не отгрузить: 3 × 2 м² при остатке 4 → 2 успеха", async () => {
    const s = await makeShipment("6.5", "2.5");
    const res = await Promise.allSettled(
      [0, 1, 2].map(() => confirmShipment({ shipmentId: s.id, actorId: userId, qtyAreaM2: 2 })),
    );
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const line = await db.shipmentLine.findUniqueOrThrow({ where: { id: s.lines[0].id } });
    expect(Number(line.qtyShippedAreaM2.toString())).toBeCloseTo(6.5, 3);
    const ship = await db.shipment.findUniqueOrThrow({ where: { id: s.id } });
    expect(ship.completedAt).not.toBeNull();
  });

  it("неверное количество ничего не отгружает (NaN / -1 / 1,5 плиты)", async () => {
    const s = await makeShipment("15", "0");
    for (const qty of [{ qtyAreaM2: Number.NaN }, { qtyAreaM2: -1 }, { qtySlabs: 1.5 }]) {
      await expect(
        confirmShipment({ shipmentId: s.id, actorId: userId, ...qty }),
      ).rejects.toMatchObject({ code: "INVALID_QTY" });
    }
    const line = await db.shipmentLine.findUniqueOrThrow({ where: { id: s.lines[0].id } });
    expect(Number(line.qtyShippedAreaM2.toString())).toBe(0);
  });
});
