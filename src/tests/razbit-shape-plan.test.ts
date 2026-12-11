// Тендер ТЗ T-18/T-19 — чистая часть: разбор формы и линий, план разреза.
import { describe, expect, it } from "vitest";
import {
  cutPolygonForUnit,
  isRectSides,
  parseCutRequest,
  parseShapeInput,
  pieceFieldsFromShape,
  planCut,
  resolveShapeInput,
  wasteM2,
} from "@/lib/razbit-shape-plan";
import { polygonArea, rectPolygon } from "@/lib/geometry";

describe("ввод формы из редактора", () => {
  it("прямоугольник и стороны+углы разбираются строго", () => {
    expect(parseShapeInput('{"mode":"rect","length":120,"width":60}')).toEqual({
      mode: "rect",
      length: 120,
      width: 60,
    });
    expect(parseShapeInput('{"mode":"rect","length":0,"width":60}')).toBeNull();
    expect(parseShapeInput('{"mode":"poly","sides":[1,"2",3],"angles":[60,60]}')).toBeNull();
    expect(parseShapeInput("not json")).toBeNull();
    expect(parseShapeInput("")).toBeNull();
    expect(parseShapeInput(42)).toBeNull();
  });

  it("resolveShapeInput: прямоугольник — без формы, незамкнутый контур — ошибка", () => {
    expect(resolveShapeInput({ mode: "rect", length: 10, width: 5 })).toMatchObject({ ok: true, shape: null });
    const ok = resolveShapeInput({ mode: "poly", sides: [100, 50, 100, 50], angles: [90, 90, 90] });
    expect(ok.ok && ok.shape?.points).toHaveLength(4);
    expect(resolveShapeInput({ mode: "poly", sides: [100, 50, 90, 50], angles: [90, 90, 90] }).ok).toBe(false);
    expect(resolveShapeInput(null).ok).toBe(false);
  });

  it("поля куска из формы: целые см, габарит вниз, площадь м²", () => {
    const f = pieceFieldsFromShape([
      { x: 0, y: 0 },
      { x: 120.6, y: 0 },
      { x: 120.6, y: 59.98 },
      { x: 0, y: 59.98 },
    ]);
    expect(f.boundingLengthMm).toBe(120);
    expect(f.boundingWidthMm).toBe(60);
    expect(f.sidesMm).toEqual([121, 60, 121, 60]);
    expect(f.areaM2).toBe(0.723);
  });
});

describe("контур единицы для разреза", () => {
  it("прямоугольные стороны — прямоугольник, неизвестная форма — null", () => {
    expect(isRectSides([118, 64, 118, 64], 118, 64)).toBe(true);
    expect(isRectSides([64, 118, 64, 118], 118, 64)).toBe(true);
    expect(isRectSides([118, 64, 95], 118, 64)).toBe(false);
    expect(cutPolygonForUnit({ shape: null, length: 118, width: 64, sidesMm: [118, 64, 118, 64] })).toHaveLength(4);
    expect(cutPolygonForUnit({ shape: null, length: 118, width: 64, sidesMm: [118, 64, 95] })).toBeNull();
    expect(cutPolygonForUnit({ shape: null, length: 300, width: 200 })).toHaveLength(4);
    expect(cutPolygonForUnit({ shape: null, length: null, width: 200 })).toBeNull();
    expect(
      cutPolygonForUnit({
        shape: { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] },
        length: 1,
        width: 1,
        sidesMm: [1, 2, 3],
      }),
    ).toHaveLength(3);
  });
});

describe("линии разреза", () => {
  it("parseCutRequest: строгий JSON, лимиты, цель", () => {
    const ok = parseCutRequest(
      JSON.stringify({ lines: [{ type: "offset", side: 0, distance: 60 }], purpose: "SELL", part: 1 }),
    );
    expect(ok).toEqual({ lines: [{ type: "offset", side: 0, distance: 60 }], purpose: "SELL", part: 1 });
    expect(parseCutRequest(JSON.stringify({ lines: [], purpose: "SELL", part: 0 }))).toBeNull();
    expect(
      parseCutRequest(JSON.stringify({ lines: [{ type: "offset", side: -1, distance: 5 }], purpose: "KEEP" })),
    ).toBeNull();
    expect(
      parseCutRequest(JSON.stringify({ lines: [{ type: "offset", side: 0, distance: 5 }], purpose: "DROP" })),
    ).toBeNull();
    expect(
      parseCutRequest(
        JSON.stringify({
          lines: [{ type: "points", sideA: 0, offsetA: 10, sideB: 2, offsetB: 20 }],
          purpose: "BREAK",
          part: null,
        }),
      )?.part,
    ).toBeNull();
  });

  it("planCut: части по убыванию площади, сумма = исходной", () => {
    const slab = rectPolygon(300, 200);
    const plan = planCut(slab, [{ type: "offset", side: 0, distance: 60 }]);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.parts.map((p) => Math.round(polygonArea(p)))).toEqual([42_000, 18_000]);
  });

  it("planCut: две точки на противоположных сторонах — косой рез", () => {
    const plan = planCut(rectPolygon(300, 200), [{ type: "points", sideA: 0, offsetA: 100, sideB: 2, offsetB: 100 }]);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    // Сторона 2 идёт справа налево: 100 см от её начала = x 200 сверху.
    expect(plan.parts).toHaveLength(2);
    expect(Math.round(polygonArea(plan.parts[0]))).toBe(Math.round(polygonArea(plan.parts[1])));
  });

  it("planCut: часть-«пыль» (уже 1 см / меньше 10 см²) — ошибка, а не кусок 0,000 м²", () => {
    const slab = rectPolygon(300, 200);
    expect(planCut(slab, [{ type: "offset", side: 0, distance: 0.001 }])).toMatchObject({ ok: false, code: "TOO_SMALL", lineIndex: 0 });
    expect(planCut(slab, [{ type: "offset", side: 0, distance: 0.5 }])).toMatchObject({ ok: false, code: "TOO_SMALL" });
    // Крошечный уголок: габарит > 1 см, но площадь < 10 см².
    expect(
      planCut(slab, [{ type: "points", sideA: 0, offsetA: 2, sideB: 3, offsetB: 198 }]),
    ).toMatchObject({ ok: false, code: "TOO_SMALL" });
    // Полоса ровно 1 см — можно; сумма площадей частей = площадь плиты.
    const ok = planCut(slab, [{ type: "offset", side: 0, distance: 1 }]);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.parts.reduce((a, p) => a + polygonArea(p), 0)).toBeCloseTo(60_000, 6);
  });

  it("planCut: Г-образный контур — через вершину и через выемку, площади сходятся", () => {
    const L = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
      { x: 100, y: 100 },
      { x: 100, y: 50 },
      { x: 0, y: 50 },
    ];
    const sum = (ps: { x: number; y: number }[][]) => ps.reduce((a, p) => a + polygonArea(p), 0);
    const viaVertex = planCut(L, [{ type: "offset", side: 0, distance: 50 }]);
    expect(viaVertex.ok).toBe(true);
    if (viaVertex.ok) {
      expect(viaVertex.parts).toHaveLength(2);
      expect(sum(viaVertex.parts)).toBeCloseTo(15_000, 6);
    }
    // Линия пересекает выемку — три части, ничего не теряется и не появляется.
    const viaNotch = planCut(L, [{ type: "points", sideA: 5, offsetA: 10, sideB: 2, offsetB: 10 }]);
    expect(viaNotch.ok).toBe(true);
    if (viaNotch.ok) {
      expect(viaNotch.parts).toHaveLength(3);
      expect(sum(viaNotch.parts)).toBeCloseTo(15_000, 6);
    }
  });

  it("planCut: линия мимо, неверная сторона, слишком много частей", () => {
    const slab = rectPolygon(300, 200);
    expect(planCut(slab, [{ type: "offset", side: 0, distance: 250 }])).toMatchObject({ ok: false, code: "MISSES" });
    expect(planCut(slab, [{ type: "offset", side: 7, distance: 10 }])).toMatchObject({ ok: false, code: "BAD_LINE" });
    const many = Array.from({ length: 6 }, (_, i) => ({ type: "offset" as const, side: 1, distance: 10 + i * 10 }));
    // 6 параллельных линий → 7 полос; ещё одна поперёк → 14 > 12.
    expect(planCut(slab, many)).toMatchObject({ ok: true });
    const tooMany = planCut(slab, [
      ...many,
      { type: "offset", side: 0, distance: 100 },
    ]);
    expect(tooMany).toMatchObject({ ok: false, code: "TOO_MANY" });
  });

  it("отход: площадь единицы минус заказ, не меньше нуля", () => {
    expect(wasteM2(60_000, 40_000)).toBe(2);
    expect(wasteM2(100, 200)).toBe(0);
  });
});
