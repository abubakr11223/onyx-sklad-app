import { describe, expect, it } from "vitest";
import {
  applyH,
  cutAlong,
  cutFromPoint,
  cutsFromOutline,
  homography,
  isConvexQuad,
  orderQuad,
  quadIsRotated,
  slabFrame,
} from "@/lib/photo-corners";
import { checkCorners, remainingAreaM2 } from "@/lib/broken-corners";

// Плита 300 × 180 см, снятая под углом: настоящая перспектива «см → фото».
const L = 300;
const W = 180;
const camera = homography(
  [
    { x: 0, y: 0 },
    { x: L, y: 0 },
    { x: L, y: W },
    { x: 0, y: W },
  ],
  [
    { x: 260, y: 180 },
    { x: 1380, y: 120 },
    { x: 1460, y: 860 },
    { x: 180, y: 900 },
  ],
)!;
const photo = (x: number, y: number) => applyH(camera, { x, y });

describe("photo-corners: перспектива", () => {
  it("4 угла на фото + размер → любая точка в см", () => {
    const q = orderQuad([photo(L, W), photo(0, 0), photo(0, W), photo(L, 0)]);
    expect(isConvexQuad(q)).toBe(true);
    expect(quadIsRotated(q, L, W)).toBe(false);
    const f = slabFrame(q, L, W, false)!;
    const p = f.toCm(photo(40, 25));
    expect(p.x).toBeCloseTo(40, 6);
    expect(p.y).toBeCloseTo(25, 6);
    const back = f.toImg({ x: 40, y: 25 });
    expect(back.x).toBeCloseTo(photo(40, 25).x, 6);
  });

  it("скол угла B по точке и по ручкам на краях", () => {
    const f = slabFrame(orderQuad([photo(0, 0), photo(L, 0), photo(L, W), photo(0, W)]), L, W, false)!;
    expect(cutFromPoint(f.toCm(photo(L - 40, 25)), L, W)).toEqual({ key: "B", dx: 40, dy: 25 });
    expect(cutAlong(f.toCm(photo(L - 37, 0)), "B", "dx", L, W)).toBe(37);
    expect(cutAlong(f.toCm(photo(L, 22)), "B", "dy", L, W)).toBe(22);
    // Тап за пределами плиты прижимается к краю.
    expect(cutFromPoint({ x: L + 50, y: -10 }, L, W)).toEqual({ key: "B", dx: 0, dy: 0 });
  });

  it("плита снята стоя: длина по вертикали кадра", () => {
    const q = [
      { x: 400, y: 100 },
      { x: 700, y: 100 },
      { x: 700, y: 600 },
      { x: 400, y: 600 },
    ];
    expect(quadIsRotated(q, L, W)).toBe(true);
    const f = slabFrame(q, L, W, true)!;
    expect(f.keys).toEqual(["D", "A", "B", "C"]);
    const a = f.toCm({ x: 700, y: 100 }); // правый верх кадра = угол A
    expect(a.x).toBeCloseTo(0, 6);
    expect(a.y).toBeCloseTo(0, 6);
    const b = f.toCm({ x: 700, y: 600 });
    expect(b.x).toBeCloseTo(L, 6);
  });

  it("вырожденная рамка — null", () => {
    expect(slabFrame([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }], L, W, false)).toBeNull();
  });
});

describe("photo-corners: контур точками → углы с запасом", () => {
  it("прямой скол угла B (диагональ) → прямоугольник dx × dy", () => {
    const cuts = cutsFromOutline(
      [
        { x: 0, y: 0 },
        { x: 260, y: 0 },
        { x: 300, y: 25 },
        { x: 300, y: 180 },
        { x: 0, y: 180 },
      ],
      L,
      W,
    );
    expect(cuts).toEqual({ B: { dx: 40, dy: 25 } });
    expect(checkCorners(L, W, cuts!)).toBeNull();
    expect(remainingAreaM2(L, W, cuts!)).toBeCloseTo(5.4 - 0.1, 6);
  });

  it("неровный скол с выпуклостью внутрь — прямоугольник накрывает всё", () => {
    const cuts = cutsFromOutline(
      [
        { x: 1, y: 179 }, // прилипает к углу D
        { x: 0, y: 30 },
        { x: 20, y: 18 },
        { x: 12.2, y: 8 },
        { x: 35, y: 1 },
        { x: 299, y: 0.5 },
        { x: 300, y: 180 },
      ],
      L,
      W,
    );
    expect(cuts).toEqual({ A: { dx: 35, dy: 30 } });
  });

  it("целая плита → без сколов; меньше 3 точек → null", () => {
    expect(cutsFromOutline([{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W }, { x: 0, y: W }], L, W)).toEqual({});
    expect(cutsFromOutline([{ x: 0, y: 0 }, { x: L, y: 0 }], L, W)).toBeNull();
  });

  it("два угла сразу", () => {
    const cuts = cutsFromOutline(
      [
        { x: 0, y: 0 },
        { x: 300, y: 0 },
        { x: 300, y: 150 },
        { x: 270, y: 180 },
        { x: 20, y: 180 },
        { x: 0, y: 165 },
      ],
      L,
      W,
    );
    expect(cuts).toEqual({ C: { dx: 30, dy: 30 }, D: { dx: 20, dy: 15 } });
  });
});
