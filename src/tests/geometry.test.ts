// Тендер ТЗ T-18/T-19/T-20 — библиотека геометрии src/lib/geometry.
import { describe, expect, it } from "vitest";
import {
  bbox,
  cleanPolygon,
  ensureCCW,
  fitPolygon,
  fits,
  gabaritIntCm,
  interiorAnglesOf,
  isAxisAlignedRect,
  isSimplePolygon,
  lineParallelToSide,
  offsetPolygon,
  parseShape,
  pointInPolygon,
  pointOnSide,
  polygonArea,
  polygonFromSidesAngles,
  polygonInPolygon,
  rectPolygon,
  rectShape,
  rotateDeg,
  rotateQuarter,
  shapeAreaM2,
  shapeFromInput,
  shapeFromPoints,
  sidesOf,
  signedArea,
  splitPolygonByLine,
  splitPolygonByLines,
  translate,
  unitPolygon,
  type Pt,
} from "@/lib/geometry";

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(eps);

/** Г-образный контур 100×100 с вырезом 60×60 в правом верхнем углу. */
const L_SHAPE: Pt[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 40 },
  { x: 40, y: 40 },
  { x: 40, y: 100 },
  { x: 0, y: 100 },
];

/** П-образный контур: две «ноги» 20×80 и перемычка снизу. */
const U_SHAPE: Pt[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 80, y: 100 },
  { x: 80, y: 20 },
  { x: 20, y: 20 },
  { x: 20, y: 100 },
  { x: 0, y: 100 },
];

describe("core — площадь, габарит, ориентация, повороты", () => {
  it("площадь прямоугольника и Г-формы (shoelace)", () => {
    close(polygonArea(rectPolygon(300, 200)), 60_000);
    close(polygonArea(L_SHAPE), 100 * 40 + 40 * 60);
    expect(signedArea(L_SHAPE)).toBeGreaterThan(0);
    expect(signedArea([...L_SHAPE].reverse())).toBeLessThan(0);
    close(polygonArea([...L_SHAPE].reverse()), 6400);
  });

  it("габарит и ensureCCW", () => {
    const b = bbox(translate(L_SHAPE, 5, -3));
    expect(b).toMatchObject({ minX: 5, minY: -3, maxX: 105, maxY: 97, width: 100, height: 100 });
    expect(signedArea(ensureCCW([...L_SHAPE].reverse()))).toBeGreaterThan(0);
  });

  it("поворот на четверти оборота — точный, площадь сохраняется", () => {
    const r = rotateQuarter(rectPolygon(30, 10), 1);
    const b = bbox(r);
    expect([b.width, b.height]).toEqual([10, 30]);
    expect(rotateQuarter(L_SHAPE, 4)).toEqual(L_SHAPE);
    close(polygonArea(rotateQuarter(L_SHAPE, 3)), polygonArea(L_SHAPE));
    const g = rotateDeg([{ x: 10, y: 0 }], 90)[0];
    close(g.x, 0, 1e-9);
    close(g.y, 10, 1e-9);
  });

  it("чистка: дубли и вершины на прямой удаляются", () => {
    const dirty = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 0, y: 50 },
    ];
    expect(cleanPolygon(dirty)).toHaveLength(4);
    expect(isAxisAlignedRect(dirty)).toBe(true);
    expect(isAxisAlignedRect(L_SHAPE)).toBe(false);
  });

  it("простота контура: бабочка — самопересечение", () => {
    expect(isSimplePolygon(L_SHAPE)).toBe(true);
    const bowtie = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ];
    expect(isSimplePolygon(bowtie)).toBe(false);
  });
});

describe("build — контур по сторонам и углам", () => {
  it("прямоугольник: стороны + 3 угла по 90° → замкнут, 4-й угол = 90", () => {
    const r = polygonFromSidesAngles([300, 200, 300, 200], [90, 90, 90]);
    expect(r.ok).toBe(true);
    close(r.closureError, 0, 1e-9);
    close(r.closingAngle ?? 0, 90, 1e-9);
    close(r.areaCm2, 60_000, 1e-6);
    const b = bbox(r.points);
    close(b.width, 300, 1e-9);
    close(b.height, 200, 1e-9);
  });

  it("все 4 угла введены и согласованы → ok; замыкающий не тот → ошибка", () => {
    expect(polygonFromSidesAngles([100, 50, 100, 50], [90, 90, 90, 90]).ok).toBe(true);
    const bad = polygonFromSidesAngles([100, 50, 100, 50], [90, 90, 90, 120]);
    expect(bad.ok).toBe(false);
    expect(bad.error).toBe("CLOSING_ANGLE_MISMATCH");
  });

  it("равносторонний треугольник (60°) и трапеция с углами 90/90/135/45", () => {
    const tri = polygonFromSidesAngles([100, 100, 100], [60, 60]);
    expect(tri.ok).toBe(true);
    close(tri.areaCm2, (Math.sqrt(3) / 4) * 100 * 100, 1e-6);
    // Трапеция: низ 100, правая 50 вверх, верх 50 влево, скос 50√2 вниз-влево.
    const trap = polygonFromSidesAngles([100, 50, 50, 50 * Math.SQRT2], [90, 90, 135]);
    expect(trap.ok).toBe(true);
    close(trap.closingAngle ?? 0, 45, 1e-6);
    close(trap.areaCm2, ((100 + 50) / 2) * 50, 1e-6);
  });

  it("Г-образная плита: внутренний угол 270° (невыпуклая)", () => {
    const r = polygonFromSidesAngles([100, 40, 60, 60, 40, 100], [90, 90, 270, 90, 90]);
    expect(r.ok).toBe(true);
    close(r.areaCm2, 6400, 1e-6);
    close(r.closingAngle ?? 0, 90, 1e-6);
  });

  it("незамкнутый контур → NOT_CLOSED с невязкой", () => {
    const r = polygonFromSidesAngles([300, 200, 280, 200], [90, 90, 90]);
    expect(r.ok).toBe(false);
    expect(r.error).toBe("NOT_CLOSED");
    close(r.closureError, 20, 1e-6);
    expect(r.path).toHaveLength(5);
    expect(r.points).toEqual([]);
  });

  it("малая невязка (рулетка) распределяется — контур точно замкнут", () => {
    // 1 см лишний на длинной стороне при периметре 1000 → допуск 5 см.
    const r = polygonFromSidesAngles([301, 200, 300, 200], [90, 90, 90]);
    expect(r.ok).toBe(true);
    close(r.closureError, 1, 1e-6);
    const s = sidesOf(r.points);
    expect(s.every((x) => x > 199 && x < 302)).toBe(true);
  });

  it("неверный ввод: мало сторон, отрицательная сторона, угол 0/360, нет угла", () => {
    expect(polygonFromSidesAngles([10, 10], [90]).error).toBe("TOO_FEW_SIDES");
    expect(polygonFromSidesAngles([10, -1, 10, 10], [90, 90, 90]).error).toBe("BAD_SIDE");
    expect(polygonFromSidesAngles([10, 10, 10, 10], [90, 0, 90]).error).toBe("BAD_ANGLE");
    expect(polygonFromSidesAngles([10, 10, 10, 10], [90, 360, 90]).errorIndex).toBe(1);
    expect(polygonFromSidesAngles([10, 10, 10, 10], [90]).error).toBe("MISSING_ANGLE");
  });

  it("самопересечение («бабочка» по сторонам) → SELF_INTERSECTING", () => {
    const d = 100 * Math.SQRT2;
    // (0,0) → (100,0) → (0,100) → (100,100) → (0,0): стороны пересекаются.
    const r = polygonFromSidesAngles([100, d, 100, d], [45, 315, 315], { tolerance: 1 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe("SELF_INTERSECTING");
  });

  it("режим «поворот»: прямоугольник поворотами налево по 90°", () => {
    const r = polygonFromSidesAngles([40, 20, 40, 20], [90, 90, 90], { mode: "turn" });
    expect(r.ok).toBe(true);
    close(r.areaCm2, 800, 1e-6);
  });

  it("углы контура: прямоугольник — 90, Г-форма — один 270", () => {
    expect(interiorAnglesOf(rectPolygon(10, 5)).map((a) => Math.round(a))).toEqual([90, 90, 90, 90]);
    const ang = interiorAnglesOf(L_SHAPE).map((a) => Math.round(a));
    // Угол i — в конце стороны i: стороны 0..5 → вершины 1..5, 0.
    expect(ang).toEqual([90, 90, 270, 90, 90, 90]);
    // Обратный обход — те же внутренние углы (в своём порядке).
    expect(interiorAnglesOf([...L_SHAPE].reverse()).filter((a) => Math.round(a) === 270)).toHaveLength(1);
  });

  it("shapeFromInput / shapeFromPoints / parseShape — круговая сериализация", () => {
    const s = shapeFromInput([100, 40, 60, 60, 40, 100], [90, 90, 270, 90, 90]);
    expect(s).not.toBeNull();
    expect(s!.angles).toHaveLength(6);
    expect(s!.angles[5]).toBe(90);
    const back = parseShape(JSON.stringify(s));
    expect(back?.points).toEqual(s!.points);
    expect(shapeAreaM2(s!.points)).toBe(0.64);
    expect(gabaritIntCm(s!.points)).toEqual({ length: 100, width: 100 });
    const fp = shapeFromPoints([...L_SHAPE].reverse());
    expect(signedArea(fp.points)).toBeGreaterThan(0);
    expect(fp.sides.reduce((a, b) => a + b, 0)).toBe(400);
    expect(rectShape(30, 20).angles).toEqual([90, 90, 90, 90]);
  });

  it("parseShape отвергает мусор и самопересечение", () => {
    expect(parseShape(null)).toBeNull();
    expect(parseShape("{bad")).toBeNull();
    expect(parseShape({ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] })).toBeNull();
    expect(parseShape({ points: [{ x: 0, y: 0 }, { x: 1, y: "a" }, { x: 1, y: 0 }] })).toBeNull();
    expect(
      parseShape({
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
          { x: 10, y: 0 },
          { x: 0, y: 10 },
        ],
      }),
    ).toBeNull();
    // Без sides/angles — дополняются из точек.
    const p = parseShape({ points: rectPolygon(10, 5) });
    expect(p?.sides).toEqual([10, 5, 10, 5]);
  });

  it("unitPolygon: форма важнее L×W; без формы — прямоугольник; без размеров — null", () => {
    expect(unitPolygon({ shape: { points: L_SHAPE }, length: 1, width: 1 })).toEqual(L_SHAPE);
    expect(polygonArea(unitPolygon({ shape: null, length: 30, width: 20 })!)).toBe(600);
    expect(unitPolygon({ shape: null, length: null, width: 20 })).toBeNull();
  });
});

describe("contains — точка и контур внутри контура", () => {
  it("точка: внутри / на границе / снаружи (в т.ч. в вырезе Г-формы)", () => {
    expect(pointInPolygon({ x: 10, y: 10 }, L_SHAPE)).toBe("inside");
    expect(pointInPolygon({ x: 70, y: 70 }, L_SHAPE)).toBe("outside");
    expect(pointInPolygon({ x: 100, y: 20 }, L_SHAPE)).toBe("boundary");
    expect(pointInPolygon({ x: 40, y: 70 }, L_SHAPE)).toBe("boundary");
    expect(pointInPolygon({ x: 50, y: 50 }, U_SHAPE)).toBe("outside");
    expect(pointInPolygon({ x: 10, y: 90 }, U_SHAPE)).toBe("inside");
  });

  it("контур в контуре: внутри, касание края, вылет через вырез", () => {
    expect(polygonInPolygon(translate(rectPolygon(30, 30), 5, 5), L_SHAPE)).toBe(true);
    // Совпадает с краем — влезает.
    expect(polygonInPolygon(rectPolygon(100, 40), L_SHAPE)).toBe(true);
    // Все вершины внутри, но сторона проходит через вырез — не влезает.
    const across: Pt[] = [
      { x: 30, y: 30 },
      { x: 90, y: 30 },
      { x: 30, y: 90 },
    ];
    expect(across.every((v) => pointInPolygon(v, L_SHAPE) !== "outside")).toBe(true);
    expect(polygonInPolygon(across, L_SHAPE)).toBe(false);
    // Перемычка П-формы: прямоугольник поперёк проёма — нет.
    expect(polygonInPolygon(translate(rectPolygon(90, 10), 5, 50), U_SHAPE)).toBe(false);
    expect(polygonInPolygon(translate(rectPolygon(90, 10), 5, 5), U_SHAPE)).toBe(true);
  });

  it("offsetPolygon: прямоугольник L×W расширяется на 1 см → (L+2)×(W+2)", () => {
    const o = offsetPolygon(rectPolygon(100, 50), 1);
    const b = bbox(o);
    close(b.width, 102, 1e-9);
    close(b.height, 52, 1e-9);
    close(polygonArea(o), 102 * 52, 1e-6);
    // Острый угол — фаска, без длинного шипа.
    const sharp = offsetPolygon(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 0, y: 10 },
      ],
      1,
    );
    expect(bbox(sharp).maxX).toBeLessThan(104);
  });
});

describe("fitPolygon — заказ в плиту: повороты 0/90/180/270 и сдвиг", () => {
  it("прямоугольная плита: заказ влезает как есть или повёрнутым на 90°", () => {
    const slab = rectPolygon(300, 200);
    const fit0 = fitPolygon(rectPolygon(250, 150), slab);
    expect(fit0?.rotation).toBe(0);
    const fit90 = fitPolygon(rectPolygon(150, 250), slab);
    expect(fit90?.rotation).toBe(90);
    expect(fits(rectPolygon(310, 10), slab)).toBe(false);
  });

  it("запас на рез: 298×198 + 2 см не влезает в 300×200, 298×198 без запаса влезает", () => {
    const slab = rectPolygon(300, 200);
    expect(fits(rectPolygon(298, 198), slab, { margin: 1 })).toBe(true);
    expect(fits(rectPolygon(299, 198), slab, { margin: 1 })).toBe(false);
  });

  it("Г-образная единица: 90×35 влезает в полку, 50×50 — нет (габарит 100×100 обманул бы)", () => {
    expect(fits(rectPolygon(90, 35), L_SHAPE)).toBe(true);
    // Повёрнутый 35×90 тоже влезает (в «стойку» Г).
    expect(fitPolygon(rectPolygon(35, 90), L_SHAPE)).not.toBeNull();
    expect(fits(rectPolygon(50, 50), L_SHAPE)).toBe(false);
  });

  it("треугольный заказ в Г-форму — нужен поворот на 180°/90°", () => {
    // Прямоугольный треугольник с катетами 95 (по x) и 35 (по y), прямой угол слева снизу.
    const tri: Pt[] = [
      { x: 0, y: 0 },
      { x: 95, y: 0 },
      { x: 0, y: 35 },
    ];
    expect(fitPolygon(tri, L_SHAPE)).not.toBeNull();
    // Только поворот 180°: прямой угол справа сверху — в полку Г не встанет вдоль низа?
    const r180 = fitPolygon(tri, L_SHAPE, { quarterTurns: [2] });
    expect(r180).not.toBeNull();
    expect(polygonInPolygon(r180!.points, L_SHAPE)).toBe(true);
  });

  it("найденное положение действительно внутри единицы (П-форма, нога 20×80)", () => {
    const leg = rectPolygon(18, 75);
    const f = fitPolygon(leg, U_SHAPE);
    expect(f).not.toBeNull();
    expect(polygonInPolygon(f!.points, U_SHAPE)).toBe(true);
    expect(fits(rectPolygon(25, 75), U_SHAPE)).toBe(false);
    // Нога 18×90 повёрнутой на 90° ложится в перемычку 100×20.
    const f2 = fitPolygon(rectPolygon(18, 90), U_SHAPE, { quarterTurns: [1] });
    expect(f2?.rotation).toBe(90);
    expect(polygonInPolygon(f2!.points, U_SHAPE)).toBe(true);
    expect(fitPolygon(rectPolygon(18, 101), U_SHAPE)).toBeNull();
  });

  it("площадь заказа больше единицы — сразу нет", () => {
    expect(fitPolygon(rectPolygon(100, 100), L_SHAPE)).toBeNull();
  });
});

describe("split — разрез линией", () => {
  it("прямоугольник вертикальной линией → две части, площади в сумме", () => {
    const parts = splitPolygonByLine(rectPolygon(300, 200), { a: { x: 120, y: 0 }, b: { x: 120, y: 200 } });
    expect(parts).toHaveLength(2);
    const areas = parts.map(polygonArea).sort((a, b) => a - b);
    close(areas[0], 120 * 200);
    close(areas[1], 180 * 200);
    expect(parts.every((p) => p.length === 4)).toBe(true);
  });

  it("диагональ через вершины (вершина ровно на линии) → два треугольника", () => {
    const parts = splitPolygonByLine(rectPolygon(100, 50), { a: { x: 0, y: 0 }, b: { x: 100, y: 50 } });
    expect(parts).toHaveLength(2);
    expect(parts.every((p) => p.length === 3)).toBe(true);
    parts.forEach((p) => close(polygonArea(p), 2500, 1e-3));
  });

  it("линия мимо контура или по его краю — без разреза", () => {
    expect(splitPolygonByLine(rectPolygon(10, 10), { a: { x: 20, y: 0 }, b: { x: 20, y: 1 } })).toHaveLength(1);
    const edge = splitPolygonByLine(rectPolygon(10, 10), { a: { x: 0, y: 0 }, b: { x: 10, y: 0 } });
    expect(edge).toHaveLength(1);
    close(polygonArea(edge[0]), 100, 1e-3);
  });

  it("П-форма горизонтальной линией через ноги → 3 части", () => {
    const parts = splitPolygonByLine(U_SHAPE, { a: { x: 0, y: 60 }, b: { x: 100, y: 60 } });
    expect(parts).toHaveLength(3);
    const areas = parts.map(polygonArea).sort((a, b) => a - b);
    close(areas[0], 20 * 40);
    close(areas[1], 20 * 40);
    close(areas[2], polygonArea(U_SHAPE) - 1600);
    parts.forEach((p) => expect(isSimplePolygon(p)).toBe(true));
  });

  it("отрезок (segmentOnly) режет только одну ногу П-формы", () => {
    const parts = splitPolygonByLine(
      U_SHAPE,
      { a: { x: 0, y: 60 }, b: { x: 20, y: 60 } },
      { segmentOnly: true },
    );
    expect(parts).toHaveLength(2);
    const areas = parts.map(polygonArea).sort((a, b) => a - b);
    close(areas[0], 800);
  });

  it("Г-форма: разрез под углом, сумма площадей сохраняется", () => {
    const parts = splitPolygonByLine(L_SHAPE, { a: { x: 0, y: 70 }, b: { x: 100, y: 10 } });
    expect(parts.length).toBeGreaterThanOrEqual(2);
    close(parts.reduce((s, p) => s + polygonArea(p), 0), polygonArea(L_SHAPE), 1e-3);
    parts.forEach((p) => expect(signedArea(p)).toBeGreaterThan(0));
  });

  it("несколько линий подряд — бой на 4 осколка", () => {
    const parts = splitPolygonByLines(rectPolygon(100, 100), [
      { a: { x: 50, y: 0 }, b: { x: 50, y: 100 } },
      { a: { x: 0, y: 30 }, b: { x: 100, y: 30 } },
    ]);
    expect(parts).toHaveLength(4);
    close(parts.reduce((s, p) => s + polygonArea(p), 0), 10_000, 1e-3);
  });

  it("линия «сторона + отступ»: полоса 60 см от длинного края", () => {
    const slab = rectPolygon(300, 200);
    const line = lineParallelToSide(slab, 0, 60)!;
    const parts = splitPolygonByLine(slab, line);
    const areas = parts.map(polygonArea).sort((a, b) => a - b);
    close(areas[0], 300 * 60);
    close(areas[1], 300 * 140);
    expect(lineParallelToSide(slab, 9, 10)).toBeNull();
  });

  it("точка на стороне: смещение от начала стороны", () => {
    expect(pointOnSide(rectPolygon(300, 200), 1, 50)).toEqual({ x: 300, y: 50 });
    expect(pointOnSide(rectPolygon(300, 200), 1, 250)).toBeNull();
  });
});
