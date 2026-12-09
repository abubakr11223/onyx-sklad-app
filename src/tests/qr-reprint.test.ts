import { describe, expect, it } from "vitest";
import { pickReprintCodes, type ReprintBatch } from "@/lib/qr-reprint";
import { EMPTY_AGGREGATE } from "@/lib/batch-remainders";

function batch(over: Partial<ReprintBatch> & { id: string; code: string }): ReprintBatch {
  return {
    slabsTotal: 10,
    areaTotalM2: 20,
    slabsAdjusted: 0,
    areaAdjustedM2: 0,
    slabsSoldDirect: 0,
    areaSoldDirectM2: 0,
    patterns: [],
    ...over,
  };
}

describe("все этикетки склада", () => {
  it("партия с остатком — её код, распроданная — нет", () => {
    const codes = pickReprintCodes({
      batches: [
        batch({ id: "b1", code: "ONX-AAAAA" }),
        batch({ id: "b2", code: "ONX-BBBBB", slabsSoldDirect: 10, areaSoldDirectM2: 20 }),
      ],
      aggregates: new Map(),
      separatedByPattern: new Map(),
      units: [],
    });
    expect(codes).toEqual(["ONX-AAAAA"]);
  });

  it("всё выделено в плиты — партии нет, есть плиты; плиты идут за своей партией", () => {
    const codes = pickReprintCodes({
      batches: [
        batch({ id: "b1", code: "ONX-AAAAA", slabsTotal: 2, areaTotalM2: 4 }),
        batch({ id: "b2", code: "ONX-BBBBB" }),
      ],
      aggregates: new Map([
        ["b1", { ...EMPTY_AGGREGATE, slabCount: 2, slabAreaSum: 4 }],
      ]),
      separatedByPattern: new Map(),
      units: [
        { code: "ONX-SLAB2", batchId: "b2" },
        { code: "ONX-SLAB1", batchId: "b1" },
        { code: "ONX-PIECE", batchId: null },
      ],
    });
    expect(codes).toEqual(["ONX-SLAB1", "ONX-BBBBB", "ONX-SLAB2", "ONX-PIECE"]);
  });

  it("партия только в м²: печатаем, пока есть площадь", () => {
    const codes = pickReprintCodes({
      batches: [
        batch({ id: "b1", code: "ONX-AAAAA", slabsTotal: null, areaTotalM2: 5, areaSoldDirectM2: 5 }),
        batch({ id: "b2", code: "ONX-BBBBB", slabsTotal: null, areaTotalM2: 5, areaSoldDirectM2: 2 }),
      ],
      aggregates: new Map(),
      separatedByPattern: new Map(),
      units: [],
    });
    expect(codes).toEqual(["ONX-BBBBB"]);
  });

  it("узоры: код узора, пока в нём остались невыделенные плиты; код партии не нужен", () => {
    const codes = pickReprintCodes({
      batches: [
        batch({
          id: "b1",
          code: "ONX-AAAAA",
          patterns: [
            { id: "p1", code: "ONX-PAT01", slabsCount: 3, slabsSold: 1 },
            { id: "p2", code: "ONX-PAT02", slabsCount: 2, slabsSold: 0 },
            { id: "p3", code: "ONX-PAT03", slabsCount: 2, slabsSold: 2 },
          ],
        }),
      ],
      aggregates: new Map(),
      separatedByPattern: new Map([["p2", 2]]),
      units: [{ code: "ONX-SLB21", batchId: "b1" }],
    });
    expect(codes).toEqual(["ONX-PAT01", "ONX-SLB21"]);
  });
});
