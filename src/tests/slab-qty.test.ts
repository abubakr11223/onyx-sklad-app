// Правка №32 (этап 1) — плиты ⇄ м²: м² → плиты всегда вверх.
import { describe, expect, it } from "vitest";
import {
  areaM2ForSlabCount,
  averageSlabAreaM2,
  editLinkedQty,
  formatAreaInput,
  parseAreaM2,
  parseSlabCount,
  relinkQty,
  slabsForAreaM2,
  submittedQty,
  type LinkedQty,
} from "@/lib/slab-qty";

const empty: LinkedQty = { qtySlabs: "", qtyAreaM2: "", source: null };

describe("slabsForAreaM2 — always rounds up", () => {
  it("51 m² at 3.09 m²/slab → 17 (16.5 rounds up)", () => {
    expect(slabsForAreaM2(51, 3.09)).toBe(17);
  });
  it("exact multiples stay exact despite float error", () => {
    expect(slabsForAreaM2(30.9, 3.09)).toBe(10);
    expect(slabsForAreaM2(15.45, 3.09)).toBe(5);
    expect(slabsForAreaM2(0.3, 0.1)).toBe(3);
  });
  it("a tiny area is still one slab", () => {
    expect(slabsForAreaM2(0.01, 5)).toBe(1);
  });
  it("unknown slab area or bad input → null", () => {
    expect(slabsForAreaM2(10, 0)).toBeNull();
    expect(slabsForAreaM2(10, Number.NaN)).toBeNull();
    expect(slabsForAreaM2(0, 3)).toBeNull();
  });
});

describe("areaM2ForSlabCount", () => {
  it("N × slab area, to 0.01 m²", () => {
    expect(areaM2ForSlabCount(17, 3.09)).toBe(52.53);
    expect(areaM2ForSlabCount(3, 1.111)).toBe(3.33);
  });
  it("null without slab area", () => {
    expect(areaM2ForSlabCount(3, 0)).toBeNull();
  });
});

describe("parsers / format", () => {
  it("parseSlabCount accepts whole positive numbers only", () => {
    expect(parseSlabCount(" 12 ")).toBe(12);
    expect(parseSlabCount("1,5")).toBeNull();
    expect(parseSlabCount("0")).toBeNull();
    expect(parseSlabCount("")).toBeNull();
  });
  it("parseAreaM2 accepts comma and dot", () => {
    expect(parseAreaM2("12,5")).toBe(12.5);
    expect(parseAreaM2("12.5")).toBe(12.5);
    expect(parseAreaM2("abc")).toBeNull();
    expect(parseAreaM2("0")).toBeNull();
  });
  it("formatAreaInput uses a comma", () => {
    expect(formatAreaInput(52.53)).toBe("52,53");
    expect(formatAreaInput(12)).toBe("12");
  });
});

describe("editLinkedQty — recomputes the OTHER field only", () => {
  it("typing m² sets slabs rounded up, keeps the typed m² as is", () => {
    const q = editLinkedQty(empty, "area", "51", 3.09);
    expect(q).toEqual({ qtySlabs: "17", qtyAreaM2: "51", source: "area" });
  });
  it("typing slabs sets m²", () => {
    const q = editLinkedQty(empty, "slabs", "5", 3.09);
    expect(q).toEqual({ qtySlabs: "5", qtyAreaM2: "15,45", source: "slabs" });
  });
  it("partial input (\"12,\") is kept verbatim", () => {
    const q = editLinkedQty(empty, "area", "12,", 3);
    expect(q.qtyAreaM2).toBe("12,");
    expect(q.qtySlabs).toBe("4");
  });
  it("clearing the typed field clears the computed one", () => {
    const q = editLinkedQty({ qtySlabs: "17", qtyAreaM2: "51", source: "area" }, "area", "", 3.09);
    expect(q).toEqual({ qtySlabs: "", qtyAreaM2: "", source: "area" });
  });
  it("the user can overwrite the computed field", () => {
    const a = editLinkedQty(empty, "area", "51", 3.09);
    const b = editLinkedQty(a, "slabs", "16", 3.09);
    expect(b).toEqual({ qtySlabs: "16", qtyAreaM2: "49,44", source: "slabs" });
  });
  it("no slab area → fields are independent (as before)", () => {
    const a = editLinkedQty({ qtySlabs: "3", qtyAreaM2: "", source: null }, "area", "10", null);
    expect(a).toEqual({ qtySlabs: "3", qtyAreaM2: "10", source: null });
  });
});

describe("relinkQty / submittedQty", () => {
  it("another batch → computed field follows its slab area", () => {
    const q = editLinkedQty(empty, "area", "51", 3.09);
    expect(relinkQty(q, 5).qtySlabs).toBe("11");
  });
  it("prefilled m² only (partner request) → slabs computed", () => {
    expect(relinkQty({ qtySlabs: "", qtyAreaM2: "51", source: null }, 3.09)).toEqual({
      qtySlabs: "17",
      qtyAreaM2: "51",
      source: "area",
    });
  });
  it("prefilled both → untouched", () => {
    const q = { qtySlabs: "3", qtyAreaM2: "10", source: null };
    expect(relinkQty(q, 3.09)).toBe(q);
  });
  it("m² computed from slabs is not submitted (server computes it as before)", () => {
    expect(submittedQty(editLinkedQty(empty, "slabs", "5", 3.09))).toEqual({
      qtySlabs: "5",
      qtyAreaM2: "",
    });
  });
  it("slabs computed from m² ARE submitted", () => {
    expect(submittedQty(editLinkedQty(empty, "area", "51", 3.09))).toEqual({
      qtySlabs: "17",
      qtyAreaM2: "51",
    });
  });
});

describe("averageSlabAreaM2", () => {
  it("Σ area / Σ slabs over batches with both", () => {
    expect(
      averageSlabAreaM2([
        { slabsTotal: 10, areaTotalM2: 30 },
        { slabsTotal: 10, areaTotalM2: 31.8 },
        { slabsTotal: null, areaTotalM2: 100 },
      ]),
    ).toBeCloseTo(3.09, 6);
  });
  it("null when nothing is known", () => {
    expect(averageSlabAreaM2([{ slabsTotal: 0, areaTotalM2: 5 }])).toBeNull();
  });
});
