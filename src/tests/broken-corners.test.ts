import { describe, expect, it } from "vitest";
import {
  brokenAreaM2,
  checkCorners,
  cornersPolygon,
  cornersShapeInput,
  cutsFromPolygon,
  remainingAreaM2,
} from "@/lib/broken-corners";
import { resolveShapeInput } from "@/lib/razbit-shape-plan";
import { polygonArea } from "@/lib/geometry";

describe("сломанные углы (правка 44)", () => {
  it("без углов — прямоугольник", () => {
    expect(cornersShapeInput(280, 160, {})).toEqual({ mode: "rect", length: 280, width: 160 });
    expect(remainingAreaM2(280, 160, {})).toBeCloseTo(4.48, 6);
  });

  it("угол 20×30 — минус 0,06 м²", () => {
    expect(remainingAreaM2(280, 160, { B: { dx: 20, dy: 30 } })).toBeCloseTo(4.42, 6);
    expect(brokenAreaM2({ B: { dx: 20, dy: 30 } })).toBeCloseTo(0.06, 6);
  });

  it("стороны и углы строят тот же контур, что и «Изменить форму»", () => {
    const cases = [
      { A: { dx: 20, dy: 30 } },
      { B: { dx: 15, dy: 15 }, D: { dx: 40, dy: 90 } },
      { A: { dx: 10, dy: 10 }, B: { dx: 20, dy: 20 }, C: { dx: 30, dy: 30 }, D: { dx: 40, dy: 40 } },
    ];
    for (const cuts of cases) {
      const input = cornersShapeInput(280, 160, cuts)!;
      const r = resolveShapeInput(input);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const pts = r.shape ? r.shape.points : null;
      expect(pts).not.toBeNull();
      expect(polygonArea(pts!) / 10_000).toBeCloseTo(remainingAreaM2(280, 160, cuts)!, 3);
      // и обратно — те же углы
      expect(cutsFromPolygon(pts!, 280, 160)).toEqual(cuts);
    }
  });

  it("ошибки: больше плиты, наложение соседних углов", () => {
    expect(checkCorners(280, 160, { A: { dx: 300, dy: 10 } })).toBe("TOO_BIG");
    expect(checkCorners(280, 160, { A: { dx: 150, dy: 10 }, B: { dx: 150, dy: 10 } })).toBe("OVERLAP");
    expect(cornersPolygon(0, 160, {})).toBeNull();
  });
});
