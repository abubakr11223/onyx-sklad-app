// Правка №40 — «Собрать»: что засчитывается скану QR (чистая логика).
import { describe, expect, it } from "vitest";
import {
  collectProgress,
  collectTarget,
  collectedCount,
  matchScan,
  type CollectLine,
} from "@/lib/shipment-collect";

const base: CollectLine = {
  id: "l1",
  shipmentId: "s1",
  targetType: "SLAB",
  slabId: "slab1",
  pieceId: null,
  batchId: "b1",
  batchPatternId: null,
  qtyOrderedSlabs: 1,
  qtyOrderedAreaM2: null,
  qtyShippedSlabs: 0,
  qtyShippedAreaM2: 0,
  collectedSlabs: 0,
  collectedCodes: [],
};
const ids = (p: Partial<CollectLine & { slabId: string | null }>) => ({
  stoneTypeId: "st",
  batchId: null,
  batchPatternId: null,
  slabId: null,
  pieceId: null,
  ...p,
});
const vol = (p: Partial<CollectLine> = {}): CollectLine => ({
  ...base,
  id: "v1",
  targetType: "BATCH_VOLUME",
  slabId: null,
  qtyOrderedSlabs: 3,
  qtyOrderedAreaM2: 12,
  ...p,
});

describe("collectTarget / collectedCount", () => {
  it("unit line: 1, shipped → 0", () => {
    expect(collectTarget(base)).toBe(1);
    expect(collectTarget({ ...base, qtyShippedSlabs: 1 })).toBe(0);
  });
  it("volume line: remaining slabs; area-only: one tick", () => {
    expect(collectTarget(vol())).toBe(3);
    expect(collectTarget(vol({ qtyShippedSlabs: 1, qtyShippedAreaM2: 4 }))).toBe(2);
    expect(collectTarget(vol({ qtyOrderedSlabs: null }))).toBe(1);
  });
  it("collected is clamped to target", () => {
    expect(collectedCount(vol({ collectedSlabs: 9 }))).toBe(3);
    expect(collectProgress([base, vol({ collectedSlabs: 2 })])).toEqual({ collected: 2, target: 4 });
  });
});

describe("matchScan", () => {
  it("own slab code → its line", () => {
    const m = matchScan({ kind: "SLAB", code: "ONX-AAAAA", ids: ids({ slabId: "slab1", batchId: "b1" }) }, [base]);
    expect(m).toEqual({ ok: true, lineId: "l1", code: "ONX-AAAAA" });
  });
  it("already collected / already shipped", () => {
    const hit = { kind: "SLAB" as const, code: "ONX-AAAAA", ids: ids({ slabId: "slab1", batchId: "b1" }) };
    expect(matchScan(hit, [{ ...base, collectedSlabs: 1 }])).toEqual({ ok: false, reason: "already" });
    expect(matchScan(hit, [{ ...base, qtyShippedSlabs: 1 }])).toEqual({ ok: false, reason: "done" });
  });
  it("slab of another batch → not in shipment", () => {
    const m = matchScan({ kind: "SLAB", code: "ONX-BBBBB", ids: ids({ slabId: "x", batchId: "b9" }) }, [base, vol()]);
    expect(m).toEqual({ ok: false, reason: "not_in_shipment" });
  });
  it("stone type code is too general", () => {
    expect(matchScan({ kind: "STONE_TYPE", code: "ONX-CCCCC", ids: ids({}) }, [base])).toEqual({ ok: false, reason: "type_code" });
  });
  it("piece: only its own line", () => {
    const piece = { ...base, id: "p1", targetType: "PIECE", slabId: null, pieceId: "pc1" };
    expect(matchScan({ kind: "PIECE", code: "ONX-DDDDD", ids: ids({ pieceId: "pc1" }) }, [piece])).toMatchObject({ ok: true, lineId: "p1" });
    expect(matchScan({ kind: "PIECE", code: "ONX-EEEEE", ids: ids({ pieceId: "pc2", batchId: "b1" }) }, [piece, vol()])).toEqual({ ok: false, reason: "not_in_shipment" });
  });
  it("volume line: a separated slab of the same batch is not part of the volume", () => {
    const hit = { kind: "SLAB" as const, code: "ONX-FFFFF", ids: ids({ slabId: "s9", batchId: "b1" }) };
    expect(matchScan(hit, [vol()])).toEqual({ ok: false, reason: "not_in_shipment" });
  });
  it("volume line: full → done", () => {
    expect(matchScan({ kind: "BATCH", code: "ONX-JJJJJ", ids: ids({ batchId: "b1" }) }, [vol({ collectedSlabs: 3 })])).toEqual({ ok: false, reason: "done" });
  });
  it("volume line from a pattern: slab of another pattern is not ours", () => {
    const line = vol({ batchPatternId: "pt1" });
    expect(matchScan({ kind: "PATTERN", code: "ONX-GGGGG", ids: ids({ batchId: "b1", batchPatternId: "pt2" }) }, [line])).toEqual({ ok: false, reason: "not_in_shipment" });
    expect(matchScan({ kind: "PATTERN", code: "ONX-HHHHH", ids: ids({ batchId: "b1", batchPatternId: "pt1" }) }, [line])).toEqual({ ok: true, lineId: "v1", code: null });
  });
  it("batch label adds one slab to a volume line", () => {
    expect(matchScan({ kind: "BATCH", code: "ONX-JJJJJ", ids: ids({ batchId: "b1" }) }, [vol({ collectedSlabs: 2 })])).toEqual({ ok: true, lineId: "v1", code: null });
    expect(matchScan({ kind: "BATCH", code: "ONX-JJJJJ", ids: ids({ batchId: "b2" }) }, [vol()])).toEqual({ ok: false, reason: "not_in_shipment" });
  });
});
