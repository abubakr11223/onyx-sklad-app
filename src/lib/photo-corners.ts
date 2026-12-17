// Правка 44 (фото) — сломанные углы по снимку плиты. Склад фотографирует плиту
// и ставит 4 точки на её углы (как сканер документов): по ним и известному
// размеру L × W строится перспективное преобразование «фото → см». Дальше
// каждая точка на фото переводится в сантиметры плиты, и отбитое считается
// теми же прямоугольниками dx × dy, что в broken-corners.ts (сохранение,
// площадь и журнал — прежние). Чистый модуль: без БД и React.
//
// Система координат плиты здесь — как на чертеже CornerEditor: x вправо
// (длина L), y вниз (ширина W), A = (0,0) слева сверху, B = (L,0),
// C = (L,W), D = (0,W). dx / dy — расстояния от угла, от осей не зависят.

import { CORNER_KEYS, type CornerCuts, type CornerKey } from "./broken-corners";

export interface Pt {
  x: number;
  y: number;
}

/** Матрица 3 × 3 построчно (h[8] = 1). */
export type Homography = readonly number[];

/** Решение линейной системы n × n методом Гаусса; null — вырождена. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[piv]![col]!)) piv = r;
    if (Math.abs(m[piv]![col]!) < 1e-12) return null;
    [m[col], m[piv]] = [m[piv]!, m[col]!];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r]![col]! / m[col]![col]!;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) m[r]![c]! -= f * m[col]![c]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}

/** Перспектива по 4 парам точек src[i] → dst[i]; null — точки на одной прямой. */
export function homography(src: readonly Pt[], dst: readonly Pt[]): Homography | null {
  if (src.length !== 4 || dst.length !== 4) return null;
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]!;
    const { x: u, y: v } = dst[i]!;
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(a, b);
  if (!h || h.some((v) => !Number.isFinite(v))) return null;
  return [...h, 1];
}

export function applyH(h: Homography, p: Pt): Pt {
  const w = h[6]! * p.x + h[7]! * p.y + h[8]!;
  return { x: (h[0]! * p.x + h[1]! * p.y + h[2]!) / w, y: (h[3]! * p.x + h[4]! * p.y + h[5]!) / w };
}

/** Четыре точки в порядке: слева сверху, справа сверху, справа снизу, слева снизу (на фото). */
export function orderQuad(pts: readonly Pt[]): Pt[] {
  if (pts.length !== 4) return [...pts];
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  // По углу вокруг центра (y вниз → по часовой стрелке на экране).
  const sorted = [...pts].sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));
  let start = 0;
  for (let i = 1; i < 4; i++) if (sorted[i]!.x + sorted[i]!.y < sorted[start]!.x + sorted[start]!.y) start = i;
  return [...sorted.slice(start), ...sorted.slice(0, start)];
}

/** Выпуклый ли четырёхугольник (иначе перспектива бессмысленна). */
export function isConvexQuad(q: readonly Pt[]): boolean {
  if (q.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const c = q[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Длинная сторона плиты на фото идёт «поперёк» (плита сфотографирована
 * стоя)? Тогда углы фото и плиты повёрнуты на 90°. q — в порядке orderQuad.
 */
export function quadIsRotated(q: readonly Pt[], length: number, width: number): boolean {
  if (q.length !== 4) return false;
  const horiz = dist(q[0]!, q[1]!) + dist(q[3]!, q[2]!);
  const vert = dist(q[0]!, q[3]!) + dist(q[1]!, q[2]!);
  return length >= width ? horiz < vert : horiz > vert;
}

export interface SlabFrame {
  /** Точка фото → см плиты (x вдоль L, y вдоль W, A = (0,0)). */
  toCm: (p: Pt) => Pt;
  /** См плиты → точка фото. */
  toImg: (p: Pt) => Pt;
  /** Какой угол плиты стоит в каждой из 4 точек фото (порядок orderQuad). */
  keys: CornerKey[];
}

/** Углы плиты в см (y вниз). */
export function cornerCm(k: CornerKey, length: number, width: number): Pt {
  return k === "A" ? { x: 0, y: 0 } : k === "B" ? { x: length, y: 0 } : k === "C" ? { x: length, y: width } : { x: 0, y: width };
}

/**
 * Рамка плиты на фото. q — 4 угла на фото (orderQuad), rotated — плита на
 * снимке повёрнута на 90° (длина вдоль вертикали кадра).
 */
export function slabFrame(q: readonly Pt[], length: number, width: number, rotated: boolean): SlabFrame | null {
  if (!(length > 0 && width > 0) || !isConvexQuad(q)) return null;
  const keys: CornerKey[] = rotated ? ["D", "A", "B", "C"] : ["A", "B", "C", "D"];
  const dst = keys.map((k) => cornerCm(k, length, width));
  const fwd = homography(q, dst);
  const back = homography(dst, q);
  if (!fwd || !back) return null;
  return { toCm: (p) => applyH(fwd, p), toImg: (p) => applyH(back, p), keys };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Ближайший угол плиты к точке (см). */
export function nearestCorner(p: Pt, length: number, width: number): CornerKey {
  const left = p.x < length / 2;
  const top = p.y < width / 2;
  return top ? (left ? "A" : "B") : left ? "D" : "C";
}

/**
 * Точка на фото внутри плиты → скол угла: ближайший угол и сколько от него
 * по горизонтали (dx) и по вертикали (dy), см. Тап в точку, где сходятся
 * границы скола; потом ручки на краях уточняют каждую цифру отдельно.
 */
export function cutFromPoint(p: Pt, length: number, width: number): { key: CornerKey; dx: number; dy: number } {
  const x = clamp(p.x, 0, length);
  const y = clamp(p.y, 0, width);
  const key = nearestCorner({ x, y }, length, width);
  const c = cornerCm(key, length, width);
  return { key, dx: r1(Math.abs(x - c.x)), dy: r1(Math.abs(y - c.y)) };
}

/** Длина скола вдоль одной из двух сторон угла по точке (ручка на краю). */
export function cutAlong(p: Pt, key: CornerKey, axis: "dx" | "dy", length: number, width: number): number {
  const c = cornerCm(key, length, width);
  return axis === "dx" ? r1(clamp(Math.abs(clamp(p.x, 0, length) - c.x), 0, length)) : r1(clamp(Math.abs(clamp(p.y, 0, width) - c.y), 0, width));
}

/**
 * Контур «точками, как на карте» (см, в порядке обхода) → сломанные углы,
 * С ЗАПАСОМ: каждый неровный участок контура (не лежащий на краю плиты)
 * относится к ближайшему углу, и отбитым считается прямоугольник от угла,
 * накрывающий весь участок. Так площадь не бывает больше реальной, а
 * остаток режется теми же прямоугольниками, что в broken-corners.ts.
 * Точки ближе tol см к краю прилипают к нему. null — меньше 3 точек.
 */
export function cutsFromOutline(points: readonly Pt[], length: number, width: number, tol?: number): CornerCuts | null {
  if (points.length < 3 || !(length > 0 && width > 0)) return null;
  const t = tol ?? Math.max(2, Math.min(length, width) * 0.015);
  const snap = (v: number, max: number) => (v <= t ? 0 : v >= max - t ? max : v);
  const pts = points.map((p) => ({ x: snap(clamp(p.x, 0, length), length), y: snap(clamp(p.y, 0, width), width) }));
  const edges = (p: Pt) => ({ top: p.y === 0, bottom: p.y === width, left: p.x === 0, right: p.x === length });
  const shareEdge = (a: Pt, b: Pt) => {
    const ea = edges(a);
    const eb = edges(b);
    return (ea.top && eb.top) || (ea.bottom && eb.bottom) || (ea.left && eb.left) || (ea.right && eb.right);
  };
  const ext: Partial<Record<CornerKey, { dx: number; dy: number }>> = {};
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    if (shareEdge(a, b)) continue; // участок по целому краю
    const key = nearestCorner({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, length, width);
    const c = cornerCm(key, length, width);
    const cur = ext[key] ?? { dx: 0, dy: 0 };
    for (const p of [a, b]) {
      cur.dx = Math.max(cur.dx, Math.abs(p.x - c.x));
      cur.dy = Math.max(cur.dy, Math.abs(p.y - c.y));
    }
    ext[key] = cur;
  }
  const cuts: CornerCuts = {};
  for (const k of CORNER_KEYS) {
    const e = ext[k];
    // С запасом — вверх до целого сантиметра.
    if (e && e.dx >= 0.5 && e.dy >= 0.5) cuts[k] = { dx: Math.ceil(e.dx - 1e-6), dy: Math.ceil(e.dy - 1e-6) };
  }
  return cuts;
}

/** Площадь многоугольника (см²). */
export function outlineAreaCm2(points: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** Рамка по умолчанию: прямоугольник с отступом 12 % от краёв кадра. */
export function defaultQuad(w: number, h: number): Pt[] {
  const mx = w * 0.12;
  const my = h * 0.12;
  return [
    { x: mx, y: my },
    { x: w - mx, y: my },
    { x: w - mx, y: h - my },
    { x: mx, y: h - my },
  ];
}
