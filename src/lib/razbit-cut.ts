// «Разбить» — ИИ-обрез: геометрия куска по фото (чистый модуль, без БД/next/SDK).
//
// ИИ даёт только контур (lib/ai-shape.ts, вершины в долях кадра). Здесь — всё
// остальное, детерминированно и под юнит-тестами:
//  1. Масштаб по ОДНОЙ стороне: складчик меряет одну сторону рулеткой, длины
//     остальных считаются по пропорциям контура (ошибка перспективы реальна —
//     форма показывает их как «≈», любую можно поправить; поправленные стороны
//     тоже участвуют в масштабе — МНК по всем измеренным).
//  2. Годные куски: самый большой прямоугольник внутри контура, затем следующий
//     в оставшейся площади (до 3), с запасом на рез CUTTING_MARGIN_CM (тот же
//     2 см, что в поиске по размеру: кусок L×W вырезается из (L+2)×(W+2)).
//     Прямоугольник ищется по сетке (годится и для невыпуклого контура) в
//     нескольких поворотах: по осям кадра и вдоль каждой стороны контура
//     (заводской край плиты обычно прямой, а фото снято под углом).

import { CUTTING_MARGIN_CM } from "@/lib/dimensions";

export interface Pt {
  x: number;
  y: number;
}

/** Самая маленькая сторона куска, которую стоит предлагать, см. */
export const MIN_PIECE_SIDE_CM = 20;
/** Сколько кусков предлагаем. */
export const MAX_CUT_PIECES = 3;
/** Ячеек сетки по длинной стороне контура (точность ≈ размер/200). */
const GRID_CELLS = 200;
/** Самая мелкая ячейка сетки, см. */
const MIN_CELL_CM = 0.5;

// ──────────────────── Масштаб по одной стороне ────────────────────

/**
 * Контур в долях кадра → многоугольник в «единицах фото» (высота кадра = 1):
 * x растягивается на соотношение сторон снимка, иначе пропорции сторон врут.
 */
export function photoPolygon(outline: readonly Pt[], aspect: number): Pt[] {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  return outline.map((v) => ({ x: v.x * a, y: v.y }));
}

/** Длины сторон: сторона i — от вершины i к вершине i+1 (как номера на чертеже). */
export function sideLengths(poly: readonly Pt[]): number[] {
  return poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return Math.hypot(q.x - p.x, q.y - p.y);
  });
}

/** Индекс самой длинной стороны (её подсвечиваем первой). */
export function longestSideIndex(poly: readonly Pt[]): number {
  const lens = sideLengths(poly);
  let best = 0;
  for (let i = 1; i < lens.length; i++) if (lens[i] > lens[best]) best = i;
  return best;
}

/**
 * Масштаб (см на единицу фото) по измеренным сторонам — МНК:
 * k = Σ mᵢ·dᵢ / Σ dᵢ². Одна сторона → ровно её отношение. null — нечего мерить.
 */
export function fitScale(
  lengths: readonly number[],
  measuredCm: readonly (number | null)[],
): number | null {
  let num = 0;
  let den = 0;
  lengths.forEach((d, i) => {
    const m = measuredCm[i];
    if (m != null && Number.isFinite(m) && m > 0 && d > 0) {
      num += m * d;
      den += d * d;
    }
  });
  if (den <= 0) return null;
  const k = num / den;
  return Number.isFinite(k) && k > 0 ? k : null;
}

/** Длины сторон в см по масштабу — целые (как вводит складчик), не меньше 1. */
export function scaledSidesCm(lengths: readonly number[], k: number): number[] {
  return lengths.map((d) => Math.max(1, Math.round(d * k)));
}

/** Сторона из поля формы: целое/дробное положительное число, иначе null. */
export function parseSideCm(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ──────────────────── Площадь и габарит ────────────────────

/** Площадь многоугольника (формула шнурков), в квадратных единицах координат. */
export function polygonArea(poly: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    s += p.x * q.y - q.x * p.y;
  }
  return Math.abs(s) / 2;
}

function rotate(p: Pt, angle: number): Pt {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Габарит (длинная × короткая сторона) многоугольника в повороте angle. */
export function boundingSize(poly: readonly Pt[], angle = 0): { length: number; width: number } {
  const r = poly.map((p) => rotate(p, -angle));
  const xs = r.map((p) => p.x);
  const ys = r.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  return { length: Math.max(w, h), width: Math.min(w, h) };
}

// ──────────────────── Годные куски ────────────────────

export interface CutPiece {
  /** Длинная сторона куска, целые см. */
  lengthCm: number;
  /** Короткая сторона куска, целые см. */
  widthCm: number;
  areaM2: number;
  /** Углы куска в координатах входного многоугольника (по кругу). */
  corners: Pt[];
}

export interface CutPlan {
  pieces: CutPiece[];
  /** Поворот, в котором искали прямоугольники (радианы). */
  angle: number;
}

export interface CutOptions {
  /** Запас на рез, см (по умолчанию CUTTING_MARGIN_CM = 2). */
  marginCm?: number;
  maxPieces?: number;
  minSideCm?: number;
}

function insidePolygon(p: Pt, poly: readonly Pt[]): boolean {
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

/**
 * Пересекает ли отрезок ab ВНУТРЕННОСТЬ прямоугольника [x0,x1]×[y0,y1]
 * (отсечение Лианга–Барски). Касание границы и угла — не пересечение: сторона
 * контура, идущая ровно по краю ячейки, ячейку не портит.
 */
function segmentCrossesBox(a: Pt, b: Pt, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  if (
    !clip(-dx, a.x - x0) ||
    !clip(dx, x1 - a.x) ||
    !clip(-dy, a.y - y0) ||
    !clip(dy, y1 - a.y) ||
    t1 - t0 <= 1e-12
  ) {
    return false;
  }
  const tm = (t0 + t1) / 2;
  const mx = a.x + tm * dx;
  const my = a.y + tm * dy;
  const eps = 1e-9;
  return mx > x0 + eps && mx < x1 - eps && my > y0 + eps && my < y1 - eps;
}

interface GridRect {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

/**
 * Лучший прямоугольник из свободных ячеек: перебор всех «максимальных»
 * прямоугольников (гистограмма по строкам + стек), оценка — площадь куска
 * после запаса на рез. Подходит и для невыпуклой маски.
 */
function bestRect(
  free: Uint8Array,
  nx: number,
  ny: number,
  cell: number,
  margin: number,
  minSide: number,
): GridRect | null {
  const heights = new Int32Array(nx);
  const stack = new Int32Array(nx + 1);
  let best: GridRect | null = null;
  let bestScore = 0;
  for (let row = 0; row < ny; row++) {
    for (let col = 0; col < nx; col++) {
      heights[col] = free[row * nx + col] ? heights[col] + 1 : 0;
    }
    let top = 0;
    for (let col = 0; col <= nx; col++) {
      const h = col < nx ? heights[col] : 0;
      while (top > 0 && heights[stack[top - 1]] >= h) {
        const H = heights[stack[--top]];
        const left = top > 0 ? stack[top - 1] + 1 : 0;
        const W = col - left;
        const a = W * cell - margin;
        const b = H * cell - margin;
        if (a >= minSide && b >= minSide) {
          const score = Math.floor(a) * Math.floor(b);
          if (score > bestScore) {
            bestScore = score;
            best = { col: left, row: row - H + 1, cols: W, rows: H };
          }
        }
      }
      stack[top++] = col;
    }
  }
  return best;
}

/** Куски в одном повороте: жадно, самый большой → следующий в остатке. */
function planAtAngle(
  poly: readonly Pt[],
  angle: number,
  margin: number,
  maxPieces: number,
  minSide: number,
): CutPiece[] {
  const r = poly.map((p) => rotate(p, -angle));
  const minX = Math.min(...r.map((p) => p.x));
  const minY = Math.min(...r.map((p) => p.y));
  const w = Math.max(...r.map((p) => p.x)) - minX;
  const h = Math.max(...r.map((p) => p.y)) - minY;
  const cell = Math.max(MIN_CELL_CM, Math.max(w, h) / GRID_CELLS);
  const nx = Math.max(1, Math.ceil(w / cell));
  const ny = Math.max(1, Math.ceil(h / cell));
  // Ячейка свободна, если она ЦЕЛИКОМ внутри контура: центр внутри и ни
  // одна сторона контура не заходит в ячейку.
  const free = new Uint8Array(nx * ny);
  for (let row = 0; row < ny; row++) {
    const y0 = minY + row * cell;
    for (let col = 0; col < nx; col++) {
      const x0 = minX + col * cell;
      if (!insidePolygon({ x: x0 + cell / 2, y: y0 + cell / 2 }, r)) continue;
      let ok = true;
      for (let i = 0; i < r.length && ok; i++) {
        if (segmentCrossesBox(r[i], r[(i + 1) % r.length], x0, y0, x0 + cell, y0 + cell)) {
          ok = false;
        }
      }
      if (ok) free[row * nx + col] = 1;
    }
  }

  const pieces: CutPiece[] = [];
  while (pieces.length < maxPieces) {
    const g = bestRect(free, nx, ny, cell, margin, minSide);
    if (!g) break;
    // Занятая зона = кусок + запас на рез (по половине с каждой стороны):
    // соседний кусок встанет не ближе чем через запас.
    for (let row = g.row; row < g.row + g.rows; row++) {
      for (let col = g.col; col < g.col + g.cols; col++) free[row * nx + col] = 0;
    }
    const zoneW = g.cols * cell;
    const zoneH = g.rows * cell;
    const pw = Math.floor(zoneW - margin);
    const ph = Math.floor(zoneH - margin);
    const x0 = minX + g.col * cell + (zoneW - pw) / 2;
    const y0 = minY + g.row * cell + (zoneH - ph) / 2;
    const corners = [
      { x: x0, y: y0 },
      { x: x0 + pw, y: y0 },
      { x: x0 + pw, y: y0 + ph },
      { x: x0, y: y0 + ph },
    ].map((p) => rotate(p, angle));
    pieces.push({
      lengthCm: Math.max(pw, ph),
      widthCm: Math.min(pw, ph),
      areaM2: Math.round(((pw * ph) / 10_000) * 1000) / 1000,
      corners,
    });
  }
  return pieces;
}

/** Повороты для поиска: оси кадра + направление каждой стороны (mod 90°). */
export function candidateAngles(poly: readonly Pt[]): number[] {
  const quarter = Math.PI / 2;
  const tol = (1.5 * Math.PI) / 180;
  const out: number[] = [0];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    if (q.x === p.x && q.y === p.y) return;
    let a = Math.atan2(q.y - p.y, q.x - p.x) % quarter;
    if (a < 0) a += quarter;
    const near = (b: number) => {
      const d = Math.abs(a - b);
      return Math.min(d, quarter - d) < tol;
    };
    if (!out.some(near)) out.push(a);
  });
  return out;
}

/**
 * Годные куски из контура в САНТИМЕТРАХ: до maxPieces прямоугольников с
 * запасом на рез. Поворот выбирается по самому большому куску (при равенстве
 * — по сумме), так что первый кусок — самый большой из возможных.
 */
export function planCut(polyCm: readonly Pt[], opts: CutOptions = {}): CutPlan {
  const margin = opts.marginCm ?? CUTTING_MARGIN_CM;
  const maxPieces = opts.maxPieces ?? MAX_CUT_PIECES;
  const minSide = opts.minSideCm ?? MIN_PIECE_SIDE_CM;
  if (polyCm.length < 3 || polygonArea(polyCm) <= 0) return { pieces: [], angle: 0 };

  const area = (ps: CutPiece[]) => ps.reduce((s, p) => s + p.lengthCm * p.widthCm, 0);
  const first = (ps: CutPiece[]) => (ps[0] ? ps[0].lengthCm * ps[0].widthCm : 0);
  let best: CutPlan = { pieces: [], angle: 0 };
  for (const angle of candidateAngles(polyCm)) {
    const pieces = planAtAngle(polyCm, angle, margin, maxPieces, minSide);
    const f = first(pieces);
    const bf = first(best.pieces);
    if (f > bf || (f === bf && area(pieces) > area(best.pieces))) {
      best = { pieces, angle };
    }
  }
  return best;
}
