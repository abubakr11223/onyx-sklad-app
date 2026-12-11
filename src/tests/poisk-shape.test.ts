import { describe, expect, it } from "vitest";
import {
  encodeOrderShape,
  orderNeed,
  parseOrderShapeParam,
  parseShownShapeFits,
  rankShapeFits,
  splitOrderShapeParam,
  SHAPE_FIT_PAGE_SIZE,
  type ShapeCandidate,
} from "@/lib/poisk-shape";
import { rectPolygon, shapeFromInput } from "@/lib/geometry";

const L_SIDES = [120, 60, 60, 30, 60, 30];
const L_ANGLES = [90, 90, 90, 270, 90];

describe("?fs= параметр формы заказа", () => {
  it("кодирует и разбирает обратно", () => {
    const fs = encodeOrderShape(L_SIDES, L_ANGLES);
    expect(fs).toBe("120,60,60,30,60,30|90,90,90,270,90");
    const shape = parseOrderShapeParam(fs);
    expect(shape).not.toBeNull();
    expect(shape!.points.length).toBe(6);
  });

  it("отклоняет мусор и незамкнутый контур", () => {
    expect(parseOrderShapeParam("")).toBeNull();
    expect(parseOrderShapeParam("abc")).toBeNull();
    expect(parseOrderShapeParam("100,50|90")).toBeNull(); // мало сторон
    expect(parseOrderShapeParam("100,50,100,50|90,90")).toBeNull(); // углов меньше n−1
    expect(parseOrderShapeParam("100,50,100,90|90,90,90")).toBeNull(); // не замкнут
    expect(parseOrderShapeParam("1|2|3")).toBeNull();
    expect(parseOrderShapeParam("x".repeat(500))).toBeNull();
    expect(splitOrderShapeParam(42)).toBeNull();
  });

  it("«Показать ещё» — по умолчанию шаг страницы", () => {
    expect(parseShownShapeFits(undefined)).toBe(SHAPE_FIT_PAGE_SIZE);
    expect(parseShownShapeFits("40")).toBe(40);
    expect(parseShownShapeFits("-1")).toBe(SHAPE_FIT_PAGE_SIZE);
  });
});

describe("orderNeed — SQL-фильтр по габариту", () => {
  it("прямоугольник: габарит + запас 2 см, как у обычного поиска", () => {
    expect(orderNeed(rectPolygon(120, 60))).toEqual({ needMax: 122, needMin: 62 });
    expect(orderNeed(rectPolygon(60, 120))).toEqual({ needMax: 122, needMin: 62 });
  });
});

describe("rankShapeFits", () => {
  const order = shapeFromInput(L_SIDES, L_ANGLES)!.points; // Г 120×60

  const cands: ShapeCandidate[] = [
    { id: "slab-big", unit: "SLAB", shape: null, length: 300, width: 160 },
    { id: "piece-tight", unit: "PIECE", shape: null, length: 125, width: 65 },
    { id: "piece-rot", unit: "PIECE", shape: null, length: 65, width: 125 },
    { id: "piece-small", unit: "PIECE", shape: null, length: 100, width: 100 },
    // Неизвестный контур (стороны без формы) — не проверить, пропуск.
    { id: "piece-sides", unit: "PIECE", shape: null, length: 200, width: 200, sidesMm: [200, 150, 120] },
    // Своя форма-Г чуть больше заказа — влезает, отход маленький.
    {
      id: "piece-L",
      unit: "PIECE",
      shape: shapeFromInput([124, 64, 64, 32, 60, 32], [90, 90, 90, 270, 90]),
      length: 124,
      width: 64,
    },
  ];

  it("остатки и бой — первыми, внутри — по отходу; не влезающие отсеяны", () => {
    const ids = rankShapeFits(order, cands).map((f) => f.candidate.id);
    expect(ids).toEqual(["piece-L", "piece-rot", "piece-tight", "slab-big"]);
  });

  it("отход = площадь единицы − площадь заказа", () => {
    const fit = rankShapeFits(order, cands).find((f) => f.candidate.id === "slab-big")!;
    expect(fit.wasteM2).toBeCloseTo((300 * 160 - (120 * 60 - 60 * 30)) / 10_000, 6);
  });

  it("форма-Г влезает в Г только правильным поворотом", () => {
    const fit = rankShapeFits(order, [cands[5]])[0];
    expect(fit).toBeDefined();
    expect([0, 90, 180, 270]).toContain(fit.placement.rotation);
  });

  it("прямоугольник ведёт себя как прежний поиск L×W (+2 см)", () => {
    const rect = rectPolygon(120, 60);
    const ok = rankShapeFits(rect, [
      { id: "a", unit: "PIECE", shape: null, length: 122, width: 62 },
      { id: "b", unit: "PIECE", shape: null, length: 121, width: 62 },
      { id: "c", unit: "PIECE", shape: null, length: 62, width: 122 },
    ]).map((f) => f.candidate.id);
    expect(ok.sort()).toEqual(["a", "c"]);
  });

  it("1000 кандидатов (500 остатков + 500 плит) проверяются быстро", () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const many: ShapeCandidate[] = [];
    for (let i = 0; i < 1000; i++) {
      const L = Math.round(80 + rnd() * 240);
      const W = Math.round(40 + rnd() * 140);
      const shaped = i % 4 === 0;
      many.push({
        id: `u${i}`,
        unit: i < 500 ? "PIECE" : "SLAB",
        shape: shaped ? shapeFromInput([L, W, L / 2, W / 2, L / 2, W / 2], [90, 90, 90, 270, 90]) : null,
        length: L,
        width: W,
      });
    }
    const t0 = performance.now();
    const fits = rankShapeFits(order, many);
    const ms = performance.now() - t0;
    expect(fits.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(2000);
  });
});

describe("poiskSearchHref — форма заказа", () => {
  it("пересылает ?fs= вместе с q/l/w", async () => {
    const { poiskSearchHref } = await import("@/lib/poisk-describe");
    const fd = new Map<string, string>([
      ["q", "оникс"],
      ["fs", "120,60,60,30,60,30|90,90,90,270,90"],
    ]);
    expect(poiskSearchHref(fd)).toBe("/poisk?q=%D0%BE%D0%BD%D0%B8%D0%BA%D1%81&fs=120%2C60%2C60%2C30%2C60%2C30%7C90%2C90%2C90%2C270%2C90");
    expect(poiskSearchHref(new Map([["fs", ""]]))).toBe("/poisk");
  });
});
