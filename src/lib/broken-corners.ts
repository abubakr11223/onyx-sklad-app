// Правка 44 — сломанные углы плиты. Плита — прямоугольник L × W (см); у любого
// из 4 углов отбит кусок: «по горизонтали dx см, по вертикали dy см». Отбитое
// считаем прямоугольником dx × dy (при раскрое его всё равно отрежут), остаток —
// многоугольник со «ступеньками» в углах. Результат — те же стороны и углы
// (ShapeInput «poly»), что вводит «Изменить форму», поэтому сохранение,
// габарит, площадь и журнал — прежние (saveUnitShape).
//
// Углы (вид сверху на плиту): A — слева сверху, B — справа сверху,
// C — справа снизу, D — слева снизу. Чистый модуль: без БД и React.

export type CornerKey = "A" | "B" | "C" | "D";
export const CORNER_KEYS: readonly CornerKey[] = ["A", "B", "C", "D"];

export interface CornerCut {
  /** Сколько отбито по горизонтали (вдоль длины), см. */
  dx: number;
  /** Сколько отбито по вертикали (вдоль ширины), см. */
  dy: number;
}

export type CornerCuts = Partial<Record<CornerKey, CornerCut>>;

interface P {
  x: number;
  y: number;
}

const valid = (c: CornerCut | undefined): c is CornerCut =>
  !!c && Number.isFinite(c.dx) && Number.isFinite(c.dy) && c.dx > 0 && c.dy > 0;

export type CornerError = "SIZE" | "TOO_BIG" | "OVERLAP";

/** Проверка: отбитое меньше плиты и соседние углы не заходят друг на друга. */
export function checkCorners(length: number, width: number, cuts: CornerCuts): CornerError | null {
  if (!(length > 0 && width > 0)) return "SIZE";
  for (const k of CORNER_KEYS) {
    const c = cuts[k];
    if (c && valid(c) && (c.dx >= length || c.dy >= width)) return "TOO_BIG";
  }
  const dx = (k: CornerKey) => (valid(cuts[k]) ? cuts[k]!.dx : 0);
  const dy = (k: CornerKey) => (valid(cuts[k]) ? cuts[k]!.dy : 0);
  // Сверху A + B, снизу D + C по длине; слева A + D, справа B + C по ширине.
  if (dx("A") + dx("B") >= length || dx("D") + dx("C") >= length) return "OVERLAP";
  if (dy("A") + dy("D") >= width || dy("B") + dy("C") >= width) return "OVERLAP";
  return null;
}

/**
 * Контур остатка против часовой стрелки (x вправо, y вверх), начиная с левого
 * нижнего края. null — ошибка (см. checkCorners).
 */
export function cornersPolygon(length: number, width: number, cuts: CornerCuts): P[] | null {
  if (checkCorners(length, width, cuts)) return null;
  const L = length;
  const W = width;
  const c = (k: CornerKey) => (valid(cuts[k]) ? cuts[k]! : null);
  const pts: P[] = [];
  // D — слева снизу (0,0)
  const d = c("D");
  if (d) pts.push({ x: 0, y: d.dy }, { x: d.dx, y: d.dy }, { x: d.dx, y: 0 });
  else pts.push({ x: 0, y: 0 });
  // C — справа снизу (L,0)
  const cc = c("C");
  if (cc) pts.push({ x: L - cc.dx, y: 0 }, { x: L - cc.dx, y: cc.dy }, { x: L, y: cc.dy });
  else pts.push({ x: L, y: 0 });
  // B — справа сверху (L,W)
  const b = c("B");
  if (b) pts.push({ x: L, y: W - b.dy }, { x: L - b.dx, y: W - b.dy }, { x: L - b.dx, y: W });
  else pts.push({ x: L, y: W });
  // A — слева сверху (0,W)
  const a = c("A");
  if (a) pts.push({ x: a.dx, y: W }, { x: a.dx, y: W - a.dy }, { x: 0, y: W - a.dy });
  else pts.push({ x: 0, y: W });
  return pts;
}

/** Площадь остатка, м²: L × W минус отбитые прямоугольники. */
export function remainingAreaM2(length: number, width: number, cuts: CornerCuts): number | null {
  if (checkCorners(length, width, cuts)) return null;
  let cm2 = length * width;
  for (const k of CORNER_KEYS) if (valid(cuts[k])) cm2 -= cuts[k]!.dx * cuts[k]!.dy;
  return cm2 / 10_000;
}

/** Отбито всего, м². */
export function brokenAreaM2(cuts: CornerCuts): number {
  let cm2 = 0;
  for (const k of CORNER_KEYS) if (valid(cuts[k])) cm2 += cuts[k]!.dx * cuts[k]!.dy;
  return cm2 / 10_000;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Стороны и внутренние углы (как вводит «Изменить форму»): сторона i — от
 * точки i к i+1, угол i — внутренний в конце стороны i (90° или 270°).
 * Первая сторона идёт вдоль +x — так строит контур polygonFromSidesAngles.
 */
export function cornersShapeInput(
  length: number,
  width: number,
  cuts: CornerCuts,
): { mode: "poly"; sides: number[]; angles: number[] } | { mode: "rect"; length: number; width: number } | null {
  const pts = cornersPolygon(length, width, cuts);
  if (!pts) return null;
  if (pts.length === 4) return { mode: "rect", length, width };
  // Начинаем с вершины, из которой сторона идёт вдоль +x (нижний край).
  const n = pts.length;
  let start = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    if (a.y === 0 && b.y === 0 && b.x > a.x) {
      start = i;
      break;
    }
  }
  const ordered = [...pts.slice(start), ...pts.slice(0, start)];
  const sides: number[] = [];
  const angles: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = ordered[i]!;
    const b = ordered[(i + 1) % n]!;
    const c = ordered[(i + 2) % n]!;
    sides.push(r1(Math.hypot(b.x - a.x, b.y - a.y)));
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    angles.push(cross > 0 ? 90 : 270); // поворот налево — выпуклый угол
  }
  return { mode: "poly", sides, angles: angles.slice(0, n - 1) };
}

/**
 * Обратно: из сохранённого контура (точки, см) — сломанные углы, если контур —
 * прямоугольник L × W со «ступеньками» в углах. Иначе null (произвольная форма).
 */
export function cutsFromPolygon(points: readonly P[], length: number, width: number): CornerCuts | null {
  if (points.length < 4 || !(length > 0 && width > 0)) return null;
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const pts = points.map((p) => ({ x: r1(p.x - minX), y: r1(p.y - minY) }));
  const has = (x: number, y: number) => pts.some((p) => Math.abs(p.x - x) < 0.05 && Math.abs(p.y - y) < 0.05);
  const L = length;
  const W = width;
  const cuts: CornerCuts = {};
  const onEdge = (pred: (p: P) => boolean) => pts.filter(pred);
  // Для каждого угла: если вершины угла нет — ищем ближайшие точки на двух краях.
  const find = (k: CornerKey, cx: number, cy: number) => {
    if (has(cx, cy)) return true;
    const horiz = onEdge((p) => Math.abs(p.y - cy) < 0.05).map((p) => Math.abs(p.x - cx));
    const vert = onEdge((p) => Math.abs(p.x - cx) < 0.05).map((p) => Math.abs(p.y - cy));
    if (horiz.length === 0 || vert.length === 0) return false;
    cuts[k] = { dx: Math.min(...horiz), dy: Math.min(...vert) };
    return true;
  };
  if (!find("A", 0, W) || !find("B", L, W) || !find("C", L, 0) || !find("D", 0, 0)) return null;
  // Сверка: заново строим контур — должен совпасть по числу вершин и площади.
  const again = cornersPolygon(L, W, cuts);
  if (!again || again.length !== pts.length) return null;
  const area = (ps: readonly P[]) =>
    Math.abs(ps.reduce((s, p, i) => s + p.x * ps[(i + 1) % ps.length]!.y - ps[(i + 1) % ps.length]!.x * p.y, 0)) / 2;
  if (Math.abs(area(again) - area(pts)) > 1) return null;
  return cuts;
}
