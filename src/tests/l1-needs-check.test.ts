// L1 — «Требует проверки»: плитка на главной (home-tasks → countNeedsCheck) и
// список /poisk?check=1 (loadNeedsCheck) считают одно и то же. Набор: однородная
// партия, партия с узорами, партия, учтённая отдельными плитами, и кусок (бой).
// Проверено: оба берут NEEDS_CHECK_WHERE по партиям, плитам и кускам — уже
// совпадают; тест держит это.
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { loadHomeTasks } from "@/lib/home-tasks";
import { loadNeedsCheck } from "@/lib/poisk-check";
import { capabilitiesFor } from "@/lib/permissions";

type Row = Record<string, unknown> & { id: string; needsCheck: boolean };

const st = { id: "st1", name: "Травертин" };
const batches: Row[] = [
  // однородная партия — помечена
  { id: "b-uniform", code: "ONX-B0001", arrivedAt: new Date("2026-11-01"), needsCheck: true, stoneType: st },
  // партия с узорами — помечена (узоры своей пометки не имеют)
  { id: "b-patterns", code: "ONX-B0002", arrivedAt: new Date("2026-11-02"), needsCheck: true, stoneType: st },
  // партия, учтённая отдельными плитами — сама НЕ помечена, помечена её плита
  { id: "b-slabs", code: "ONX-B0003", arrivedAt: new Date("2026-11-03"), needsCheck: false, stoneType: st },
  { id: "b-ok", code: "ONX-B0004", arrivedAt: new Date("2026-11-04"), needsCheck: false, stoneType: st },
];
const slabs: Row[] = [
  { id: "s1", batchId: "b-slabs", code: "ONX-S0001", label: "Плита №1", block: "A", landmark: "1", needsCheck: true, stoneType: st },
  { id: "s2", batchId: "b-slabs", code: "ONX-S0002", label: "Плита №2", block: "A", landmark: "1", needsCheck: true, stoneType: st },
  { id: "s3", batchId: "b-slabs", code: "ONX-S0003", label: "Плита №3", block: "A", landmark: "1", needsCheck: false, stoneType: st },
];
const pieces: Row[] = [
  { id: "p1", code: "ONX-P0001", kind: "BROKEN", boundingLengthMm: 118, boundingWidthMm: 64, block: "B", landmark: "2", needsCheck: true, stoneType: st },
  { id: "p2", code: "ONX-P0002", kind: "OFFCUT", boundingLengthMm: 80, boundingWidthMm: 40, block: "B", landmark: "2", needsCheck: false, stoneType: st },
];

function model(rows: Row[]) {
  const match = (where: { needsCheck?: boolean } | undefined) =>
    rows.filter((r) => where?.needsCheck === undefined || r.needsCheck === where.needsCheck);
  return {
    count: async ({ where }: { where?: { needsCheck?: boolean } }) => match(where).length,
    findMany: async ({ where, take }: { where?: { needsCheck?: boolean }; take?: number }) =>
      match(where).slice(0, take ?? Infinity),
  };
}

const real: Record<string, unknown> = {
  batch: model(batches),
  slab: model(slabs),
  piece: model(pieces),
};
// Остальные плитки (отгрузки, брони, долги…) — пустые модели: их счётчики
// здесь не проверяются.
const empty = { count: async () => 0, findMany: async () => [], aggregate: async () => ({}), groupBy: async () => [] };
const db = new Proxy(real, {
  get: (t, k: string) => (k in t ? t[k] : empty),
}) as unknown as PrismaClient;

describe("L1 — «Требует проверки»: плитка = список", () => {
  it("плитка владельца и склада = числу строк списка /poisk?check=1", async () => {
    const list = await loadNeedsCheck(db);
    const rows = list.batches.length + list.slabs.length + list.pieces.length;
    expect(list.batches.map((b) => b.id)).toEqual(["b-uniform", "b-patterns"]);
    expect(list.slabs.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(list.pieces.map((p) => p.id)).toEqual(["p1"]);
    expect(rows).toBe(5);
    expect(list.counts.total).toBe(rows);

    for (const role of ["OWNER", "WAREHOUSE"] as const) {
      const tasks = await loadHomeTasks(
        db,
        { caps: capabilitiesFor(role, { canSeePurchasePrice: role === "OWNER" }), actorId: "u1" },
      );
      const tile = tasks.find((t) => t.key === "needsCheck");
      expect(tile, role).toBeDefined();
      expect(tile!.count).toBe(rows);
      expect(tile!.href).toBe("/poisk?check=1");
    }
  });
});
