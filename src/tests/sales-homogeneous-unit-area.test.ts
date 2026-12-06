import { describe, expect, it } from "vitest";
import { homogeneousUnitAreaM2 } from "@/lib/sales";

const dec = (v: number) => ({ toString: () => String(v) });

describe("homogeneousUnitAreaM2", () => {
  it("auto area = slabs × size → nominal size", () => {
    expect(homogeneousUnitAreaM2({ lengthMm: 280, widthMm: 160, slabsTotal: 10, areaTotalM2: dec(44.8) })).toBeCloseTo(4.48, 9);
  });
  it("hand-typed area below nominal → average per slab", () => {
    expect(homogeneousUnitAreaM2({ lengthMm: 280, widthMm: 160, slabsTotal: 5, areaTotalM2: dec(21) })).toBeCloseTo(4.2, 9);
  });
  it("no size → average; no area → nominal", () => {
    expect(homogeneousUnitAreaM2({ lengthMm: null, widthMm: null, slabsTotal: 4, areaTotalM2: dec(10) })).toBeCloseTo(2.5, 9);
    expect(homogeneousUnitAreaM2({ lengthMm: 200, widthMm: 100, slabsTotal: 4, areaTotalM2: null })).toBeCloseTo(2, 9);
  });
});
