// Тендер ТЗ §4.2.1 (T-18) — контур по сторонам и углам.
//
// Складчик обходит камень и вводит подряд: длину стороны 1, угол после неё,
// длину стороны 2, угол после неё… Строим ломаную: сторона 1 идёт вправо от
// (0, 0), в каждой вершине поворачиваем налево на (180° − внутренний угол).
// Если стороны и углы измерены верно, ломаная возвращается в начало — контур
// замкнут. Иначе — «невязка» (расстояние от конца до начала) и понятная ошибка.
//
// Небольшую невязку (рулетка, транспортир) распределяем по вершинам
// пропорционально пройденной длине (правило «компаса», как в геодезии):
// контур замыкается, ни одна сторона заметно не меняется.
//
// Сохраняемая форма — ShapeData { sides, angles, points } (см): sides и
// angles — как ввёл человек (угол i — внутренний угол в конце стороны i,
// последний — в вершине 1, его можно не вводить: считается сам), points —
// вершины контура против часовой стрелки, левый нижний угол габарита в (0, 0).

import {
  bbox,
  cleanPolygon,
  cross,
  dist,
  ensureCCW,
  isSimplePolygon,
  normalizeToOrigin,
  perimeter,
  polygonArea,
  rectPolygon,
  roundPt,
  signedArea,
  sub,
  type Polygon,
  type Pt,
} from "./core";

/** Хранимая форма плиты / куска (Slab.shape, Piece.shape). Все величины — см / °. */
export interface ShapeData {
  sides: number[];
  angles: number[];
  points: Pt[];
}

export type AngleMode = "interior" | "turn";

export type BuildErrorCode =
  | "TOO_FEW_SIDES"
  | "BAD_SIDE"
  | "BAD_ANGLE"
  | "MISSING_ANGLE"
  | "NOT_CLOSED"
  | "CLOSING_ANGLE_MISMATCH"
  | "SELF_INTERSECTING";

export interface BuildResult {
  ok: boolean;
  error: BuildErrorCode | null;
  /** Номер (0-based) стороны/угла с ошибкой ввода, если применимо. */
  errorIndex: number | null;
  /** Вершины ломаной (n + 1 точка: последняя — куда пришли) — для эскиза. */
  path: Pt[];
  /** Вершины замкнутого контура (n точек) — только когда ok. */
  points: Pt[];
  /** Расстояние от конца ломаной до начала, см. */
  closureError: number;
  /** Допуск невязки, см. */
  tolerance: number;
  /** Внутренний угол в вершине 1 (замыкающий), ° — если ломаная замкнулась. */
  closingAngle: number | null;
  /** Площадь, см² (только ok). */
  areaCm2: number;
}

/** Предел числа сторон — 20 (как у ИИ-контура: на практике 3–12). */
export const MAX_SIDES = 20;
/** Предел длины стороны, см (100 м — защита от мусора). */
export const MAX_SIDE_CM = 10_000;
/** Допуск расхождения введённого замыкающего угла с вычисленным, °. */
export const CLOSING_ANGLE_TOL_DEG = 2;

/**
 * Допуск невязки: 0,5 см или 0,5 % периметра — что больше. Плита 300×200:
 * периметр 1000 см → 5 см (ошибка в 1° на длинной стороне — ≈ 5 см).
 */
export function closureTolerance(perimeterCm: number): number {
  return Math.max(0.5, perimeterCm * 0.005);
}

function normDeg(a: number): number {
  let x = a % 360;
  if (x <= -180) x += 360;
  if (x > 180) x -= 360;
  return x;
}

/**
 * Многоугольник по сторонам (см) и углам (°).
 *  - `interior` (по умолчанию): внутренний угол в конце каждой стороны,
 *    0 < угол < 360 (прямоугольник — 90, 90, 90);
 *  - `turn`: угол поворота налево (прямоугольник — 90, 90, 90), −180…180.
 * Нужно n − 1 угол (замыкающий считается сам) или n — тогда последний
 * сверяется с вычисленным.
 */
export function polygonFromSidesAngles(
  sides: readonly number[],
  angles: readonly number[],
  opts: { mode?: AngleMode; tolerance?: number } = {},
): BuildResult {
  const mode = opts.mode ?? "interior";
  const n = sides.length;
  const fail = (error: BuildErrorCode, errorIndex: number | null, path: Pt[] = [], closureError = 0, tolerance = 0): BuildResult => ({
    ok: false,
    error,
    errorIndex,
    path,
    points: [],
    closureError,
    tolerance,
    closingAngle: null,
    areaCm2: 0,
  });
  if (n < 3) return fail("TOO_FEW_SIDES", null);
  if (n > MAX_SIDES) return fail("TOO_FEW_SIDES", null);
  for (let i = 0; i < n; i++) {
    const s = sides[i];
    if (!Number.isFinite(s) || s <= 0 || s > MAX_SIDE_CM) return fail("BAD_SIDE", i);
  }
  if (angles.length < n - 1) return fail("MISSING_ANGLE", angles.length);
  const turns: number[] = [];
  for (let i = 0; i < Math.min(angles.length, n); i++) {
    const a = angles[i];
    if (!Number.isFinite(a)) return fail("BAD_ANGLE", i);
    if (mode === "interior") {
      if (a <= 0 || a >= 360) return fail("BAD_ANGLE", i);
      turns.push(180 - a);
    } else {
      if (a <= -180 || a >= 180) return fail("BAD_ANGLE", i);
      turns.push(a);
    }
  }

  // Ломаная.
  const path: Pt[] = [{ x: 0, y: 0 }];
  let heading = 0;
  for (let i = 0; i < n; i++) {
    const r = (heading * Math.PI) / 180;
    const p = path[i];
    path.push({ x: p.x + sides[i] * Math.cos(r), y: p.y + sides[i] * Math.sin(r) });
    if (i < n - 1) heading += turns[i];
  }
  const per = sides.reduce((a, b) => a + b, 0);
  const tolerance = opts.tolerance ?? closureTolerance(per);
  const end = path[n];
  const closureError = dist(end, path[0]);
  if (closureError > tolerance) {
    return fail("NOT_CLOSED", null, path, closureError, tolerance);
  }

  // Замыкающий угол: поворот от направления стороны n к стороне 1 (0°).
  const closingTurn = normDeg(0 - heading);
  const closingAngle = mode === "interior" ? 180 - closingTurn : closingTurn;
  if (angles.length >= n) {
    const given = angles[n - 1];
    if (Math.abs(normDeg(given - closingAngle)) > CLOSING_ANGLE_TOL_DEG) {
      return {
        ...fail("CLOSING_ANGLE_MISMATCH", n - 1, path, closureError, tolerance),
        closingAngle,
      };
    }
  }

  // Правило компаса: невязка раскладывается по пройденной длине.
  const err = sub(end, path[0]);
  let walked = 0;
  const points: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const k = walked / per;
    points.push({ x: path[i].x - err.x * k, y: path[i].y - err.y * k });
    walked += sides[i];
  }

  if (!isSimplePolygon(points, 1e-6)) {
    return { ...fail("SELF_INTERSECTING", null, path, closureError, tolerance), closingAngle };
  }
  return {
    ok: true,
    error: null,
    errorIndex: null,
    path,
    points,
    closureError,
    tolerance,
    closingAngle,
    areaCm2: polygonArea(points),
  };
}

/** Длины сторон контура: сторона i — от вершины i к вершине i + 1. */
export function sidesOf(poly: readonly Pt[]): number[] {
  return poly.map((p, i) => dist(p, poly[(i + 1) % poly.length]));
}

/**
 * Внутренние углы контура, °: угол i — в конце стороны i (вершина i + 1),
 * последний — в вершине 0. Ориентация контура не важна.
 */
export function interiorAnglesOf(poly: readonly Pt[]): number[] {
  const p = ensureCCW(poly);
  const flipped = signedArea(poly) < 0;
  const n = p.length;
  const at = (i: number) => {
    const prev = p[(i - 1 + n) % n];
    const cur = p[i];
    const next = p[(i + 1) % n];
    const a = sub(cur, prev);
    const b = sub(next, cur);
    const turn = (Math.atan2(cross(a, b), a.x * b.x + a.y * b.y) * 180) / Math.PI;
    return 180 - turn;
  };
  const ccw = p.map((_, i) => at(i));
  // ccw[i] — угол в вершине i обхода CCW. Переводим в «угол в конце стороны i»
  // исходного порядка вершин.
  const res: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = (i + 1) % n; // вершина в конце стороны i (исходный порядок)
    const idx = flipped ? n - 1 - v : v;
    res.push(ccw[idx]);
  }
  return res;
}

function r1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Готовая к хранению форма по вершинам (любой ориентации): CCW, габарит от
 * (0, 0), точки — до сотых см, стороны и углы — до десятых.
 */
export function shapeFromPoints(points: readonly Pt[]): ShapeData {
  const ccw = normalizeToOrigin(ensureCCW(cleanPolygon(points)));
  const pts = ccw.map((p) => roundPt(p));
  return {
    sides: sidesOf(pts).map(r1),
    angles: interiorAnglesOf(pts).map(r1),
    points: pts,
  };
}

/**
 * Форма из введённых сторон/углов. Введённые числа сохраняются как есть
 * (замыкающий угол дописывается вычисленным), точки — построенный контур.
 */
export function shapeFromInput(sides: readonly number[], angles: readonly number[]): ShapeData | null {
  const res = polygonFromSidesAngles(sides, angles);
  if (!res.ok || res.closingAngle === null) return null;
  const pts = normalizeToOrigin(res.points).map((p) => roundPt(p));
  return {
    sides: [...sides],
    angles: [...angles.slice(0, sides.length - 1), r1(res.closingAngle)],
    points: pts,
  };
}

/** Прямоугольник L × W как форма (для единиц без своей формы). */
export function rectShape(length: number, width: number): ShapeData {
  return shapeFromPoints(rectPolygon(length, width));
}

/**
 * Разбор Json из БД / скрытого поля: корректная форма или null. Точки
 * обязательны и должны давать простой многоугольник; стороны/углы — массивы
 * чисел той же длины (иначе пересчитываются из точек).
 */
export function parseShape(raw: unknown): ShapeData | null {
  let v = raw;
  if (typeof v === "string") {
    if (v.length > 20_000) return null;
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.points)) return null;
  if (o.points.length < 3 || o.points.length > MAX_SIDES * 2) return null;
  const points: Pt[] = [];
  for (const p of o.points) {
    if (!p || typeof p !== "object") return null;
    const { x, y } = p as Record<string, unknown>;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
      return null;
    }
    if (Math.abs(x) > MAX_SIDE_CM || Math.abs(y) > MAX_SIDE_CM) return null;
    points.push({ x, y });
  }
  if (!isSimplePolygon(points, 1e-6)) return null;
  const nums = (a: unknown) =>
    Array.isArray(a) && a.length === points.length && a.every((n) => typeof n === "number" && Number.isFinite(n))
      ? (a as number[])
      : null;
  const sides = nums(o.sides);
  const angles = nums(o.angles);
  if (sides && angles) return { sides, angles, points };
  const fromPts = shapeFromPoints(points);
  return { ...fromPts, points };
}

/** Габарит формы (длинная × короткая сторона), см — как Piece.bounding*. */
export function shapeGabarit(points: readonly Pt[]): { length: number; width: number } {
  const b = bbox(points);
  return { length: Math.max(b.width, b.height), width: Math.min(b.width, b.height) };
}

/**
 * Целые сантиметры габарита для поиска (Piece.bounding*, Slab.length/width):
 * вниз, чтобы поиск не предложил кусок, которому не хватает доли сантиметра
 * (0,05 см — защита от 59,9999 → 59).
 */
export function gabaritIntCm(points: readonly Pt[]): { length: number; width: number } {
  const g = shapeGabarit(points);
  return {
    length: Math.max(1, Math.floor(g.length + 0.05)),
    width: Math.max(1, Math.floor(g.width + 0.05)),
  };
}

/** Площадь формы в м² (3 знака — как Decimal(12,3) в БД). */
export function shapeAreaM2(points: readonly Pt[]): number {
  return Math.round((polygonArea(points) / 10_000) * 1000) / 1000;
}

/** Периметр формы, см. */
export function shapePerimeter(points: readonly Pt[]): number {
  return perimeter(points);
}

/** Многоугольник единицы склада: своя форма или прямоугольник L × W. */
export function unitPolygon(args: {
  shape: unknown;
  length: number | null | undefined;
  width: number | null | undefined;
}): Polygon | null {
  const s = parseShape(args.shape);
  if (s) return s.points;
  const L = args.length ?? 0;
  const W = args.width ?? 0;
  if (L > 0 && W > 0) return rectPolygon(L, W);
  return null;
}
