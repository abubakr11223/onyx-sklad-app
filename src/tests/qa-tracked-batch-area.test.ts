// T-17 — правка поштучной партии: м² партии следуют за плитами, а не за
// габаритом партии (иначе оставался «хвост» м² без плит).
import { describe, expect, it } from "vitest";
import { trackedBatchArea } from "@/lib/batch-edit";

describe("trackedBatchArea", () => {
  it("смена размера без смены числа плит площадь не трогает", () => {
    expect(trackedBatchArea(40, 179.2, false, { slabsTotal: 40, lengthMm: 300, widthMm: 160 })).toEqual({
      areaTotalM2: 179.2,
      areaManual: false,
    });
  });

  it("добавленные плиты прибавляют свой номинал", () => {
    expect(
      trackedBatchArea(40, 179.2, false, { slabsTotal: 45, lengthMm: 300, widthMm: 160 }).areaTotalM2,
    ).toBe(203.2);
  });

  it("нет габарита — номинал из средней площади плиты", () => {
    expect(
      trackedBatchArea(10, 50, true, { slabsTotal: 12, lengthMm: null, widthMm: null }),
    ).toEqual({ areaTotalM2: 60, areaManual: true });
  });

  it("партия без м² или без счёта плит остаётся как была", () => {
    expect(trackedBatchArea(10, null, true, { slabsTotal: 12, lengthMm: 280, widthMm: 160 }).areaTotalM2).toBeNull();
    expect(trackedBatchArea(null, 50, true, { slabsTotal: 12, lengthMm: 280, widthMm: 160 }).areaTotalM2).toBe(50);
  });
});
