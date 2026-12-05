import { describe, expect, it } from "vitest";
import { physicalSlabsRemaining } from "@/lib/batch-remainders";

describe("physicalSlabsRemaining", () => {
  it("limits slabs by remaining area", () => {
    expect(physicalSlabsRemaining({ slabsFree: 10, areaFreeM2: 31.36 }, 4.48)).toBe(7);
  });
  it("keeps slab count when area allows it", () => {
    expect(physicalSlabsRemaining({ slabsFree: 7, areaFreeM2: 31.36 }, 4.48)).toBe(7);
  });
  it("no area or unit → slab count; no slabs → null", () => {
    expect(physicalSlabsRemaining({ slabsFree: 5, areaFreeM2: null }, 4.48)).toBe(5);
    expect(physicalSlabsRemaining({ slabsFree: 5, areaFreeM2: 10 }, 0)).toBe(5);
    expect(physicalSlabsRemaining({ slabsFree: null, areaFreeM2: 10 }, 2)).toBeNull();
  });
});
