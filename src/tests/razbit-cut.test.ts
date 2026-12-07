// «Разбить» — ИИ-обрез: масштаб по одной стороне и годные куски (lib/razbit-cut).
import { describe, expect, it } from "vitest";
import {
  boundingSize,
  candidateAngles,
  fitScale,
  longestSideIndex,
  parseSideCm,
  photoPolygon,
  planCut,
  polygonArea,
  scaledSidesCm,
  sideLengths,
  type CutPiece,
  type Pt,
} from "@/lib/razbit-cut";
import { CUTTING_MARGIN_CM } from "@/lib/dimensions";

const rect = (w: number, h: number): Pt[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

/** Точка внутри многоугольника или на его границе (с допуском). */
function insideOrOn(p: Pt, poly: Pt[], eps = 1e-6): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const within =
      Math.min(a.x, b.x) - eps <= p.x && p.x <= Math.max(a.x, b.x) + eps &&
      Math.min(a.y, b.y) - eps <= p.y && p.y <= Math.max(a.y, b.y) + eps;
    if (Math.abs(cross) < eps && within) return true;
  }
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y) {
      const x = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
}

/** Зазор между двумя осевыми прямоугольниками (0 — касаются/пересекаются). */
function gap(a: CutPiece, b: CutPiece): number {
  const box = (p: CutPiece) => ({
    x0: Math.min(...p.corners.map((c) => c.x)),
    x1: Math.max(...p.corners.map((c) => c.x)),
    y0: Math.min(...p.corners.map((c) => c.y)),
    y1: Math.max(...p.corners.map((c) => c.y)),
  });
  const A = box(a);
  const B = box(b);
  const dx = Math.max(0, Math.max(A.x0, B.x0) - Math.min(A.x1, B.x1));
  const dy = Math.max(0, Math.max(A.y0, B.y0) - Math.min(A.y1, B.y1));
  return Math.hypot(dx, dy);
}

describe("масштаб по одной стороне", () => {
  it("соотношение сторон снимка учитывается (кадр 2:1)", () => {
    // Квадрат в долях кадра на снимке 2:1 — на самом деле прямоугольник 2×1.
    const poly = photoPolygon(rect(1, 1), 2);
    const lens = sideLengths(poly);
    expect(lens.map((l) => +l.toFixed(6))).toEqual([2, 1, 2, 1]);
    expect(longestSideIndex(poly)).toBe(0);
    const k = fitScale(lens, [200, null, null, null]);
    expect(k).toBe(100);
    expect(scaledSidesCm(lens, k!)).toEqual([200, 100, 200, 100]);
  });

  it("любую сторону можно взять за мерку", () => {
    const lens = sideLengths(rect(3, 1));
    const k = fitScale(lens, [null, 60, null, null]);
    expect(scaledSidesCm(lens, k!)).toEqual([180, 60, 180, 60]);
  });

  it("несколько измеренных сторон — МНК, а не первая попавшаяся", () => {
    const lens = [1, 1, 1, 1];
    // 100 и 110 → 105: перспектива разнесла ошибку пополам.
    expect(fitScale(lens, [100, 110, null, null])).toBeCloseTo(105, 10);
  });

  it("нет измерений / мусор → null", () => {
    expect(fitScale([1, 2, 3], [null, null, null])).toBeNull();
    expect(fitScale([1, 2, 3], [0, -5, Number.NaN])).toBeNull();
    expect(fitScale([0, 0, 0], [10, 10, 10])).toBeNull();
  });

  it("стороны в см — целые и не меньше 1", () => {
    expect(scaledSidesCm([0.0001, 1.234], 100)).toEqual([1, 123]);
  });

  it("parseSideCm: запятая, точка, мусор", () => {
    expect(parseSideCm("118")).toBe(118);
    expect(parseSideCm(" 64,5 ")).toBe(64.5);
    expect(parseSideCm("1.2")).toBe(1.2);
    expect(parseSideCm("")).toBeNull();
    expect(parseSideCm("0")).toBeNull();
    expect(parseSideCm("-3")).toBeNull();
    expect(parseSideCm("12см")).toBeNull();
  });

  it("площадь и габарит", () => {
    expect(polygonArea(rect(100, 60))).toBe(6000);
    expect(boundingSize(rect(60, 100))).toEqual({ length: 100, width: 60 });
  });
});

describe("годные куски: самый большой прямоугольник", () => {
  it("прямоугольник 100×60 → кусок 98×58 (запас на рез 2 см)", () => {
    expect(CUTTING_MARGIN_CM).toBe(2);
    const plan = planCut(rect(100, 60), { maxPieces: 1 });
    expect(plan.pieces).toHaveLength(1);
    const [p] = plan.pieces;
    expect(p.lengthCm).toBe(98);
    expect(p.widthCm).toBe(58);
    expect(p.areaM2).toBeCloseTo(0.568, 3);
    for (const c of p.corners) expect(insideOrOn(c, rect(100, 60))).toBe(true);
  });

  it("запас на рез настраивается: 0 → весь прямоугольник, 10 → 90×50", () => {
    expect(planCut(rect(100, 60), { maxPieces: 1, marginCm: 0 }).pieces[0]).toMatchObject({
      lengthCm: 100,
      widthCm: 60,
    });
    expect(planCut(rect(100, 60), { maxPieces: 1, marginCm: 10 }).pieces[0]).toMatchObject({
      lengthCm: 90,
      widthCm: 50,
    });
  });

  it("выпуклый неправильный контур: кусок целиком внутри", () => {
    const poly: Pt[] = [
      { x: 0, y: 10 },
      { x: 120, y: 0 },
      { x: 150, y: 70 },
      { x: 60, y: 95 },
      { x: 5, y: 80 },
    ];
    const plan = planCut(poly);
    expect(plan.pieces.length).toBeGreaterThan(0);
    for (const p of plan.pieces) {
      for (const c of p.corners) expect(insideOrOn(c, poly)).toBe(true);
    }
    // Самый большой — первый.
    const areas = plan.pieces.map((p) => p.lengthCm * p.widthCm);
    expect([...areas].sort((a, b) => b - a)).toEqual(areas);
  });

  it("невыпуклый контур (буква Г): 98×38, затем 58×38 в остатке", () => {
    const L: Pt[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 40 },
      { x: 40, y: 40 },
      { x: 40, y: 100 },
      { x: 0, y: 100 },
    ];
    const plan = planCut(L);
    expect(plan.pieces.length).toBeGreaterThanOrEqual(2);
    expect(plan.pieces[0]).toMatchObject({ lengthCm: 98, widthCm: 38 });
    expect(plan.pieces[1]).toMatchObject({ lengthCm: 58, widthCm: 38 });
    for (const p of plan.pieces) {
      for (const c of p.corners) expect(insideOrOn(c, L)).toBe(true);
      // Во внутренний угол Г кусок не залезает.
      const cx = p.corners.reduce((s, c) => s + c.x, 0) / 4;
      const cy = p.corners.reduce((s, c) => s + c.y, 0) / 4;
      expect(cx > 40 && cy > 40).toBe(false);
    }
  });

  it("между кусками — не меньше запаса на рез", () => {
    const plan = planCut(rect(200, 50), { maxPieces: 3, minSideCm: 10 });
    // 200×50: первый кусок забирает всё (198×48) — второго места нет.
    expect(plan.pieces).toHaveLength(1);

    const U: Pt[] = [
      { x: 0, y: 0 },
      { x: 150, y: 0 },
      { x: 150, y: 100 },
      { x: 110, y: 100 },
      { x: 110, y: 30 },
      { x: 40, y: 30 },
      { x: 40, y: 100 },
      { x: 0, y: 100 },
    ];
    const u = planCut(U);
    expect(u.pieces.length).toBe(3);
    for (let i = 0; i < u.pieces.length; i++) {
      for (let j = i + 1; j < u.pieces.length; j++) {
        expect(gap(u.pieces[i], u.pieces[j])).toBeGreaterThanOrEqual(CUTTING_MARGIN_CM - 1e-6);
      }
    }
  });

  it("не больше 3 кусков, мелочь не предлагаем", () => {
    // Гребёнка из 5 зубцов 30×60: кусков не больше трёх.
    const comb: Pt[] = [{ x: 0, y: 0 }, { x: 290, y: 0 }, { x: 290, y: 20 }];
    for (let i = 4; i >= 0; i--) {
      const x = i * 60;
      comb.push({ x: x + 30, y: 20 }, { x: x + 30, y: 80 }, { x, y: 80 }, { x, y: 20 });
    }
    comb.splice(comb.length - 1, 1);
    expect(planCut(comb).pieces.length).toBeLessThanOrEqual(3);
    // Полоска 100×8: после запаса 6 см < 20 см — кусков нет.
    expect(planCut(rect(100, 8)).pieces).toEqual([]);
    // Вырожденный контур.
    expect(planCut([{ x: 0, y: 0 }, { x: 1, y: 1 }]).pieces).toEqual([]);
  });

  it("поворот: квадрат под 30° — кусок вдоль его стороны, а не по осям кадра", () => {
    const a = Math.PI / 6;
    const sq = rect(100, 100).map((p) => ({
      x: p.x * Math.cos(a) - p.y * Math.sin(a),
      y: p.x * Math.sin(a) + p.y * Math.cos(a),
    }));
    expect(candidateAngles(sq).length).toBeGreaterThan(1);
    const plan = planCut(sq, { maxPieces: 1 });
    expect(plan.pieces[0].lengthCm).toBeGreaterThanOrEqual(95);
    expect(plan.pieces[0].widthCm).toBeGreaterThanOrEqual(95);
    for (const c of plan.pieces[0].corners) expect(insideOrOn(c, sq, 1e-3)).toBe(true);
  });
});
