// «Сломанные углы» → «Линия слома»: плита L × W, остаток — контур точками.
// Слом бывает не прямоугольной «ступенькой» (broken-corners.ts), а по
// диагонали или рвано: из угла к середине стороны, с изломами. Склад двигает
// точки контура и добавляет новые (на чертеже или на фото) — сохраняется
// ровно этот многоугольник (ShapeInput «points»), дальше раскрой, площадь и
// габарит считаются по нему.
//
// Координаты — как у чертежа CornerEditor: x вправо (вдоль длины L), y вниз
// (вдоль ширины W), A = (0,0) слева сверху, B = (L,0), C = (L,W), D = (0,W).
// Чистый модуль: без БД и React.

import { cleanPolygon, isSimplePolygon, MAX_SIDES, polygonArea, segmentsProperlyIntersect } from "@/lib/geometry";
import { cornersPolygon, type CornerCuts } from "./broken-corners";

export interface OPt {
  x: number;
  y: number;
}

/** Сколько точек можно поставить (столько же сторон хранит форма). */
export const MAX_OUTLINE_POINTS = MAX_SIDES;

const r1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Целая плита: A, B, C, D. */
export function rectOutline(length: number, width: number): OPt[] {
  return [
    { x: 0, y: 0 },
    { x: length, y: 0 },
    { x: length, y: width },
    { x: 0, y: width },
  ];
}

/** Точка внутрь плиты (0…L, 0…W), до 0,1 см. */
export function clampToSlab(p: OPt, length: number, width: number): OPt {
  return { x: r1(clamp(p.x, 0, length)), y: r1(clamp(p.y, 0, width)) };
}

/** Начальный контур из прямых сколов углов (A слева сверху, по часовой на экране). */
export function outlineFromCuts(length: number, width: number, cuts: CornerCuts): OPt[] {
  const poly = cornersPolygon(length, width, cuts);
  if (!poly) return rectOutline(length, width);
  // cornersPolygon: y вверх, против часовой → y вниз; начинаем с точки у A.
  const pts = poly.map((p) => ({ x: r1(p.x), y: r1(width - p.y) }));
  let start = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[start]!;
    if (a.x + a.y < b.x + b.y - 1e-9) start = i;
  }
  const ordered = [...pts.slice(start), ...pts.slice(0, start)];
  // По часовой на экране (y вниз): площадь со знаком > 0.
  return signed(ordered) < 0 ? [ordered[0]!, ...ordered.slice(1).reverse()] : ordered;
}

function signed(ps: readonly OPt[]): number {
  let s = 0;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i]!;
    const b = ps[(i + 1) % ps.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/**
 * Сохранённая форма (точки, y вверх, левый нижний угол габарита в 0,0) →
 * контур в рамке L × W. null — габарит формы не совпадает с плитой.
 */
export function outlineFromPolygon(points: readonly OPt[], length: number, width: number): OPt[] | null {
  if (points.length < 3 || !(length > 0 && width > 0)) return null;
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const pts = points.map((p) => ({ x: p.x - minX, y: p.y - minY }));
  const bw = Math.max(...pts.map((p) => p.x));
  const bh = Math.max(...pts.map((p) => p.y));
  const near = (a: number, b: number) => Math.abs(a - b) <= 1.01;
  let out: OPt[];
  if (near(bw, length) && near(bh, width)) out = pts.map((p) => ({ x: p.x, y: bh - p.y }));
  else if (near(bw, width) && near(bh, length)) out = pts.map((p) => ({ x: p.y, y: p.x }));
  else return null;
  out = out.map((p) => clampToSlab(p, length, width));
  if (out.length > MAX_OUTLINE_POINTS || !isSimplePolygon(out, 1e-6)) return null;
  let start = 0;
  for (let i = 1; i < out.length; i++) if (out[i]!.x + out[i]!.y < out[start]!.x + out[start]!.y - 1e-9) start = i;
  const ordered = [...out.slice(start), ...out.slice(0, start)];
  return signed(ordered) < 0 ? [ordered[0]!, ...ordered.slice(1).reverse()] : ordered;
}

/** Ближайшая точка отрезка ab к p и расстояние до неё. */
function project(p: OPt, a: OPt, b: OPt): { q: OPt; d: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
  const q = { x: a.x + t * dx, y: a.y + t * dy };
  return { q, d: Math.hypot(p.x - q.x, p.y - q.y) };
}

/** Номер стороны (i → i+1), ближайшей к точке. */
export function nearestSegment(outline: readonly OPt[], p: OPt): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const { d } = project(p, outline[i]!, outline[(i + 1) % outline.length]!);
    if (d < bestD - 1e-9) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * Новая точка: встаёт в ближайшую сторону контура (между её концами) — линия
 * слома проходит через неё. Возвращает новый контур и номер новой точки;
 * null — точек уже предельно много.
 */
export function insertPoint(outline: readonly OPt[], p: OPt, length: number, width: number): { outline: OPt[]; index: number } | null {
  if (outline.length >= MAX_OUTLINE_POINTS) return null;
  const q = clampToSlab(p, length, width);
  const i = nearestSegment(outline, q);
  const next = [...outline.slice(0, i + 1), q, ...outline.slice(i + 1)];
  return { outline: next, index: i + 1 };
}

/** Новая точка посередине стороны i (кнопка «+» на линии). */
export function insertMidpoint(outline: readonly OPt[], i: number): { outline: OPt[]; index: number } | null {
  if (outline.length >= MAX_OUTLINE_POINTS || i < 0 || i >= outline.length) return null;
  const a = outline[i]!;
  const b = outline[(i + 1) % outline.length]!;
  const m = { x: r1((a.x + b.x) / 2), y: r1((a.y + b.y) / 2) };
  return { outline: [...outline.slice(0, i + 1), m, ...outline.slice(i + 1)], index: i + 1 };
}

export function movePoint(outline: readonly OPt[], i: number, p: OPt, length: number, width: number): OPt[] {
  return outline.map((v, k) => (k === i ? clampToSlab(p, length, width) : v));
}

export function removePoint(outline: readonly OPt[], i: number): OPt[] {
  if (outline.length <= 3) return [...outline];
  return outline.filter((_, k) => k !== i);
}

export type OutlineError = "SIZE" | "TOO_FEW" | "TOO_MANY" | "CROSSING" | "EMPTY";

/** Контур годится для сохранения? null — да. */
export function checkOutline(outline: readonly OPt[], length: number, width: number): OutlineError | null {
  if (!(length > 0 && width > 0)) return "SIZE";
  const clean = cleanPolygon(outline);
  if (clean.length < 3) return outline.length < 3 ? "TOO_FEW" : "EMPTY";
  if (clean.length > MAX_OUTLINE_POINTS) return "TOO_MANY";
  if (selfCrossing(clean)) return "CROSSING";
  if (polygonArea(clean) < 1) return "EMPTY";
  if (!isSimplePolygon(clean, 1e-6)) return "CROSSING";
  return null;
}

/** Несмежные стороны пересекаются (контур «бабочкой»). */
function selfCrossing(ps: readonly OPt[]): boolean {
  const n = ps.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (j + 1) % n === i) continue;
      if (segmentsProperlyIntersect(ps[i]!, ps[(i + 1) % n]!, ps[j]!, ps[(j + 1) % n]!, 1e-6)) return true;
    }
  }
  return false;
}

/** Остаток, м². */
export function outlineAreaM2(outline: readonly OPt[]): number {
  return Math.abs(signed(outline)) / 10_000;
}

/** Целая плита (контур совпадает с прямоугольником L × W)? */
export function isWholeSlab(outline: readonly OPt[], length: number, width: number): boolean {
  const clean = cleanPolygon(outline);
  if (clean.length !== 4) return false;
  return rectOutline(length, width).every((c) => clean.some((p) => Math.abs(p.x - c.x) < 0.05 && Math.abs(p.y - c.y) < 0.05));
}

/**
 * Значение скрытого поля: целая плита — «rect», иначе «points» (y вверх, как
 * хранится форма). null — контур с ошибкой.
 */
export function outlineShapeInput(
  outline: readonly OPt[],
  length: number,
  width: number,
): { mode: "rect"; length: number; width: number } | { mode: "points"; points: OPt[] } | null {
  if (checkOutline(outline, length, width)) return null;
  if (isWholeSlab(outline, length, width)) return { mode: "rect", length, width };
  return { mode: "points", points: outline.map((p) => ({ x: r1(p.x), y: r1(width - p.y) })) };
}

/** Длины сторон контура, см (сторона i — от точки i к i+1). */
export function outlineSides(outline: readonly OPt[]): number[] {
  return outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    return r1(Math.hypot(b.x - a.x, b.y - a.y));
  });
}

/** У края плиты ближе tol см — прилипает к краю (у угла — к обоим). */
export function snapToEdges(p: OPt, length: number, width: number, tol: number): OPt {
  const q = clampToSlab(p, length, width);
  const x = q.x <= tol ? 0 : q.x >= length - tol ? length : q.x;
  const y = q.y <= tol ? 0 : q.y >= width - tol ? width : q.y;
  return { x, y };
}
