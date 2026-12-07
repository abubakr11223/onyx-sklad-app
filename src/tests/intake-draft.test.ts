import { describe, expect, it } from "vitest";
import { intakeDraftHasData } from "@/app/priemka/intake-draft";

const D = "2026-12-07";
const emptyValues = {
  stoneTypeId: "",
  newName: "",
  slabsTotal: "",
  areaTotalM2: "",
  areaManual: "",
  lengthMm: "",
  widthMm: "",
  thicknessMm: "",
  supplierNote: "",
  arrivedAt: D,
};

describe("intakeDraftHasData", () => {
  it("empty draft (only «Новый вид» toggled) → false", () => {
    expect(
      intakeDraftHasData(
        {
          values: emptyValues,
          isNewType: true,
          locs: { 0: { block: "", landmark: "", slabsHere: "", areaHereM2: "", pattern: "" } },
          patternsEnabled: false,
          pats: { 0: { description: "", slabs: "", areaManual: "" } },
          seps: {},
          mutationId: "abc",
        },
        D,
      ),
    ).toBe(false);
  });
  it("garbage → false", () => {
    expect(intakeDraftHasData(null, D)).toBe(false);
    expect(intakeDraftHasData("x", D)).toBe(false);
  });
  it("typed stone name → true", () => {
    expect(intakeDraftHasData({ values: { ...emptyValues, newName: "Оникс" } }, D)).toBe(true);
  });
  it("other arrival date → true", () => {
    expect(intakeDraftHasData({ values: { ...emptyValues, arrivedAt: "2026-12-01" } }, D)).toBe(true);
  });
  it("location block → true", () => {
    expect(intakeDraftHasData({ values: emptyValues, locs: { 0: { block: "A" } } }, D)).toBe(true);
  });
  it("patterns count only when enabled", () => {
    const pats = { 0: { slabs: "2", sizes: [{ lengthMm: "123", widthMm: "134" }] } };
    expect(intakeDraftHasData({ values: emptyValues, patternsEnabled: true, pats }, D)).toBe(true);
    expect(intakeDraftHasData({ values: emptyValues, patternsEnabled: false, pats }, D)).toBe(false);
  });
  it("separate slab → true", () => {
    expect(intakeDraftHasData({ values: emptyValues, seps: { 0: { lengthMm: "305" } } }, D)).toBe(true);
  });
});
