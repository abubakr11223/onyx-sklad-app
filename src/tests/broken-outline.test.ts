import { describe, expect, it } from "vitest";
import {
  checkOutline,
  insertMidpoint,
  insertPoint,
  isWholeSlab,
  movePoint,
  outlineAreaM2,
  outlineFromCuts,
  outlineFromPolygon,
  outlineShapeInput,
  rectOutline,
  removePoint,
  snapToEdges,
} from "@/lib/broken-outline";
import { parseShapeInput, resolveShapeInput } from "@/lib/razbit-shape-plan";
import { polygonArea } from "@/lib/geometry";

const L = 280;
const W = 160;

describe("линия слома", () => {
  it("целая плита — rect, без формы", () => {
    const o = rectOutline(L, W);
    expect(isWholeSlab(o, L, W)).toBe(true);
    expect(outlineShapeInput(o, L, W)).toEqual({ mode: "rect", length: L, width: W });
    // точка посередине стороны, не сдвинутая, — всё ещё целая плита
    const mid = insertMidpoint(o, 0)!;
    expect(outlineShapeInput(mid.outline, L, W)).toEqual({ mode: "rect", length: L, width: W });
  });

  it("слом по диагонали: из левого верхнего угла к середине нижней стороны", () => {
    // D (0,W) переезжает на середину нижней стороны (140, W)
    const o = movePoint(rectOutline(L, W), 3, { x: 140, y: W }, L, W);
    expect(checkOutline(o, L, W)).toBeNull();
    // остаток — трапеция: L*W − треугольник 140*160/2
    expect(outlineAreaM2(o)).toBeCloseTo((L * W - (140 * W) / 2) / 10_000, 6);
    const input = outlineShapeInput(o, L, W)!;
    expect(input.mode).toBe("points");
    // через скрытое поле и сервер — та же площадь, габарит тот же
    const parsed = parseShapeInput(JSON.stringify(input));
    const r = resolveShapeInput(parsed);
    expect(r.ok).toBe(true);
    if (!r.ok || !r.shape) throw new Error("no shape");
    expect(polygonArea(r.shape.points)).toBeCloseTo(L * W - (140 * W) / 2, 3);
    expect(Math.max(...r.shape.points.map((p) => p.x))).toBeCloseTo(L, 3);
    expect(Math.max(...r.shape.points.map((p) => p.y))).toBeCloseTo(W, 3);
    // и обратно — тот же контур для редактора
    const back = outlineFromPolygon(r.shape.points, L, W)!;
    expect(back).not.toBeNull();
    expect(outlineAreaM2(back)).toBeCloseTo(outlineAreaM2(o), 6);
    expect(back.some((p) => p.x === 140 && p.y === W)).toBe(true);
  });

  it("рваный слом: дополнительные точки на диагонали", () => {
    let o = movePoint(rectOutline(L, W), 3, { x: 140, y: W }, L, W);
    // точка на стороне 3 (от (140,W) к A), сдвинутая внутрь — излом
    const ins = insertPoint(o, { x: 60, y: 60 }, L, W)!;
    expect(ins.index).toBe(4);
    o = ins.outline;
    expect(o).toHaveLength(5);
    expect(checkOutline(o, L, W)).toBeNull();
    expect(outlineAreaM2(o)).toBeGreaterThan(0);
    const r = resolveShapeInput(parseShapeInput(JSON.stringify(outlineShapeInput(o, L, W))));
    expect(r.ok).toBe(true);
    if (r.ok && r.shape) expect(r.shape.points).toHaveLength(5);
  });

  it("точки не выходят за плиту и прилипают к краю", () => {
    const o = movePoint(rectOutline(L, W), 1, { x: 999, y: -50 }, L, W);
    expect(o[1]).toEqual({ x: L, y: 0 });
    expect(snapToEdges({ x: 3, y: 80 }, L, W, 5)).toEqual({ x: 0, y: 80 });
    expect(snapToEdges({ x: 100, y: 157 }, L, W, 5)).toEqual({ x: 100, y: W });
  });

  it("ошибки: самопересечение, меньше 3 точек, пусто", () => {
    // «бабочка»: B и C поменяли местами
    const bow = [
      { x: 0, y: 0 },
      { x: L, y: W },
      { x: L, y: 0 },
      { x: 0, y: W },
    ];
    expect(checkOutline(bow, L, W)).toBe("CROSSING");
    expect(outlineShapeInput(bow, L, W)).toBeNull();
    expect(resolveShapeInput(parseShapeInput(JSON.stringify({ mode: "points", points: bow }))).ok).toBe(false);
    expect(checkOutline([{ x: 0, y: 0 }, { x: 1, y: 1 }], L, W)).toBe("TOO_FEW");
    expect(checkOutline([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }], L, W)).toBe("EMPTY");
    expect(removePoint(rectOutline(L, W).slice(0, 3), 0)).toHaveLength(3);
  });

  it("сервер не принимает мусор в точках", () => {
    expect(parseShapeInput('{"mode":"points","points":[{"x":0,"y":0},{"x":"a","y":1},{"x":2,"y":2}]}')).toBeNull();
    expect(parseShapeInput('{"mode":"points","points":[{"x":0,"y":0}]}')).toBeNull();
    const many = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i % 2 }));
    expect(parseShapeInput(JSON.stringify({ mode: "points", points: many }))).toBeNull();
  });

  it("из прямых сколов — тот же контур, та же площадь", () => {
    const cuts = { B: { dx: 20, dy: 30 }, D: { dx: 40, dy: 40 } };
    const o = outlineFromCuts(L, W, cuts);
    expect(o[0]).toEqual({ x: 0, y: 0 });
    expect(outlineAreaM2(o)).toBeCloseTo((L * W - 600 - 1600) / 10_000, 6);
    expect(checkOutline(o, L, W)).toBeNull();
  });
});
