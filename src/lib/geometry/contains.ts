// Тендер ТЗ §4.5 (T-20) — «влезет ли заказ в плиту / остаток».
//
// pointInPolygon / polygonInPolygon — точные проверки (с допуском EPS на
// границе: деталь, касающаяся края, влезает). fitPolygon ищет положение
// заказа внутри единицы: повороты 0/90/180/270° и перебор сдвигов —
// совмещения вершин, вершина заказа на стороне единицы и равномерная сетка
// по допустимому диапазону. Прямоугольная единица (без своей формы) —
// точный ответ сразу по габариту. Свободный угол поворота — следующий этап
// (ТЗ: «keyin — erkin burchak»).

import {
  EPS,
  bbox,
  cross,
  dist,
  distToSegment,
  dot,
  ensureCCW,
  isAxisAlignedRect,
  polygonArea,
  rotateQuarter,
  sub,
  translate,
  type Polygon,
  type Pt,
} from "./core";

export type PointLocation = "inside" | "boundary" | "outside";

/** Положение точки относительно многоугольника (луч + проверка границы). */
export function pointInPolygon(p: Pt, poly: readonly Pt[], eps = EPS): PointLocation {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    if (distToSegment(p, poly[i], poly[(i + 1) % n]) <= eps) return "boundary";
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y) {
      const x = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < x) inside = !inside;
    }
  }
  return inside ? "inside" : "outside";
}

/** Параметры t ∈ (0, 1) отрезка ab, где он пересекает или касается стороны cd. */
function hitParams(a: Pt, b: Pt, c: Pt, d: Pt, eps: number): number[] {
  const r = sub(b, a);
  const s = sub(d, c);
  const den = cross(r, s);
  const out: number[] = [];
  const len = Math.hypot(r.x, r.y) || 1;
  if (Math.abs(den) > 1e-12) {
    const t = cross(sub(c, a), s) / den;
    const u = cross(sub(c, a), r) / den;
    const slen = Math.hypot(s.x, s.y) || 1;
    if (t > -eps / len && t < 1 + eps / len && u > -eps / slen && u < 1 + eps / slen) out.push(t);
  } else {
    // Параллельные: если коллинеарны — концы cd как точки разбиения.
    if (Math.abs(cross(sub(c, a), r)) / len <= eps) {
      out.push(dot(sub(c, a), r) / (len * len), dot(sub(d, a), r) / (len * len));
    }
  }
  return out.filter((t) => t > 1e-9 && t < 1 - 1e-9);
}

/**
 * Многоугольник `inner` целиком внутри `outer` (касание границы допускается).
 * Точно для произвольных простых многоугольников (в т.ч. невыпуклых): каждая
 * сторона inner разбивается всеми точками встречи с outer, и середина каждого
 * куска проверяется на «не снаружи»; вершины inner — тоже.
 */
export function polygonInPolygon(inner: readonly Pt[], outer: readonly Pt[], eps = EPS): boolean {
  const ib = bbox(inner);
  const ob = bbox(outer);
  if (ib.minX < ob.minX - eps || ib.maxX > ob.maxX + eps || ib.minY < ob.minY - eps || ib.maxY > ob.maxY + eps) {
    return false;
  }
  for (const v of inner) {
    if (pointInPolygon(v, outer, eps) === "outside") return false;
  }
  const n = inner.length;
  const m = outer.length;
  for (let i = 0; i < n; i++) {
    const a = inner[i];
    const b = inner[(i + 1) % n];
    const ts = [0, 1];
    for (let j = 0; j < m; j++) ts.push(...hitParams(a, b, outer[j], outer[(j + 1) % m], eps));
    ts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < ts.length; k++) {
      if (ts[k + 1] - ts[k] < 1e-9) continue;
      const t = (ts[k] + ts[k + 1]) / 2;
      const mid = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      if (pointInPolygon(mid, outer, eps) === "outside") return false;
    }
  }
  // Внешний контур не должен «проткнуть» внутренний (вершина outer строго внутри inner).
  for (const v of outer) {
    if (pointInPolygon(v, inner, eps) === "inside") return false;
  }
  return true;
}

/**
 * Расширение контура наружу на d см (запас на рез): каждая сторона
 * сдвигается по внешней нормали, вершины — пересечения соседних сдвинутых
 * сторон; слишком острый угол срезается фаской (не длиннее 3·d), чтобы
 * «шип» не мешал влезть. Прямоугольник L × W при d = 1 → (L + 2) × (W + 2).
 */
export function offsetPolygon(poly: readonly Pt[], d: number): Polygon {
  if (d === 0) return [...poly];
  const p = ensureCCW(poly);
  const n = p.length;
  const out: Pt[] = [];
  const normal = (i: number) => {
    const a = p[i];
    const b = p[(i + 1) % n];
    const len = dist(a, b) || 1;
    // Внешняя нормаль у CCW-контура — справа от направления обхода.
    return { x: (b.y - a.y) / len, y: -(b.x - a.x) / len };
  };
  for (let i = 0; i < n; i++) {
    const prev = (i - 1 + n) % n;
    const n1 = normal(prev);
    const n2 = normal(i);
    const v = p[i];
    const bis = { x: n1.x + n2.x, y: n1.y + n2.y };
    const bl = Math.hypot(bis.x, bis.y);
    if (bl < 1e-9) {
      out.push({ x: v.x + n2.x * d, y: v.y + n2.y * d });
      continue;
    }
    const cosHalf = (n1.x * n2.x + n1.y * n2.y + 1) / 2;
    const k = cosHalf > 1e-9 ? d / Math.sqrt(cosHalf) : Infinity;
    // Выпуклая вершина CCW-контура: поворот налево (n1 × n2 > 0 в тех же знаках).
    const convex = cross(sub(v, p[prev]), sub(p[(i + 1) % n], v)) > 0;
    if (k <= 3 * Math.abs(d) || !convex) {
      out.push({ x: v.x + (bis.x / bl) * k, y: v.y + (bis.y / bl) * k });
    } else {
      // Фаска: две точки по нормалям соседних сторон.
      out.push({ x: v.x + n1.x * d, y: v.y + n1.y * d });
      out.push({ x: v.x + n2.x * d, y: v.y + n2.y * d });
    }
  }
  return out;
}

export interface FitPlacement {
  /** Поворот заказа, ° (0 / 90 / 180 / 270). */
  rotation: number;
  /** Сдвиг уже повёрнутого и прижатого к (0, 0) заказа. */
  dx: number;
  dy: number;
  /** Заказ на месте (в координатах единицы). */
  points: Polygon;
}

export interface FitOptions {
  /** Повороты, четверти оборота; по умолчанию [0, 1, 2, 3] (0/90/180/270°). */
  quarterTurns?: readonly number[];
  /** Запас на рез вокруг заказа, см (половина CUTTING_MARGIN_CM). */
  margin?: number;
  /** Шагов сетки сдвигов по каждой оси (по умолчанию 12). */
  grid?: number;
}

/**
 * Найти положение заказа `order` внутри единицы `unit` (или null — не влезает).
 * Площадь и габарит отсекают быстро; прямоугольная единица — ответ по
 * габариту; иначе перебор сдвигов (см. шапку файла).
 */
export function fitPolygon(order: readonly Pt[], unit: readonly Pt[], opts: FitOptions = {}): FitPlacement | null {
  const turns = opts.quarterTurns ?? [0, 1, 2, 3];
  const margin = opts.margin ?? 0;
  const grid = Math.max(2, opts.grid ?? 12);
  const shape = margin > 0 ? offsetPolygon(order, margin) : [...order];
  if (polygonArea(shape) > polygonArea(unit) + EPS) return null;
  const ub = bbox(unit);
  const unitIsRect = isAxisAlignedRect(unit);
  const eps = 1e-6;

  for (const q of turns) {
    const rot = rotateQuarter(shape, q);
    const rb = bbox(rot);
    const base = translate(rot, -rb.minX, -rb.minY);
    const w = rb.width;
    const h = rb.height;
    if (w > ub.width + eps || h > ub.height + eps) continue;
    const place = (dx: number, dy: number): FitPlacement => ({
      rotation: q * 90,
      dx,
      dy,
      points: translate(base, dx, dy),
    });
    if (unitIsRect) return place(ub.minX, ub.minY);

    const minDx = ub.minX;
    const maxDx = ub.maxX - w;
    const minDy = ub.minY;
    const maxDy = ub.maxY - h;
    const cands: Pt[] = [];
    const push = (dx: number, dy: number) => {
      if (dx < minDx - eps || dx > maxDx + eps || dy < minDy - eps || dy > maxDy + eps) return;
      cands.push({ x: Math.min(Math.max(dx, minDx), maxDx), y: Math.min(Math.max(dy, minDy), maxDy) });
    };
    // 1) Вершина заказа в вершину единицы.
    for (const u of unit) for (const v of base) push(u.x - v.x, u.y - v.y);
    // 2) Вершина заказа на стороне единицы (несколько точек вдоль стороны).
    for (let j = 0; j < unit.length; j++) {
      const a = unit[j];
      const b = unit[(j + 1) % unit.length];
      for (const t of [0.25, 0.5, 0.75]) {
        const s = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        for (const v of base) push(s.x - v.x, s.y - v.y);
      }
    }
    // 3) Равномерная сетка допустимых сдвигов.
    for (let i = 0; i <= grid; i++) {
      for (let j = 0; j <= grid; j++) {
        push(minDx + ((maxDx - minDx) * i) / grid, minDy + ((maxDy - minDy) * j) / grid);
      }
    }
    const seen = new Set<string>();
    for (const c of cands) {
      const key = `${c.x.toFixed(4)}:${c.y.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const placed = translate(base, c.x, c.y);
      if (polygonInPolygon(placed, unit, 1e-6)) return place(c.x, c.y);
    }
  }
  return null;
}

/** Влезает ли заказ в единицу (повороты 0/90/180/270°). */
export function fits(order: readonly Pt[], unit: readonly Pt[], opts: FitOptions = {}): boolean {
  return fitPolygon(order, unit, opts) !== null;
}
