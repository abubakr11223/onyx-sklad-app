// Тендер ТЗ §4.2.1 (T-18) — базовая плоская геометрия многоугольников.
//
// Чистый модуль: без БД, без next, без зависимостей. Все размеры — сантиметры
// (как везде в системе после ТЗ №12). Система координат математическая: x —
// вправо, y — вверх; «правильная» ориентация контура — против часовой стрелки
// (CCW, положительная площадь), внутренность слева от направления обхода.
// SVG переворачивает y при отрисовке (src/components/shape/ShapeSvg.tsx).

export interface Pt {
  x: number;
  y: number;
}

export type Polygon = Pt[];

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

/** Допуск сравнения координат, см (тысячная доля миллиметра). */
export const EPS = 1e-6;

export function sub(a: Pt, b: Pt): Pt {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function add(a: Pt, b: Pt): Pt {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function scale(a: Pt, k: number): Pt {
  return { x: a.x * k, y: a.y * k };
}

export function dot(a: Pt, b: Pt): number {
  return a.x * b.x + a.y * b.y;
}

/** z-компонента векторного произведения (a × b). */
export function cross(a: Pt, b: Pt): number {
  return a.x * b.y - a.y * b.x;
}

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Ориентированная площадь (shoelace): > 0 — против часовой стрелки. */
export function signedArea(poly: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    s += p.x * q.y - q.x * p.y;
  }
  return s / 2;
}

/** Площадь многоугольника, см². */
export function polygonArea(poly: readonly Pt[]): number {
  return Math.abs(signedArea(poly));
}

export function perimeter(poly: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) s += dist(poly[i], poly[(i + 1) % poly.length]);
  return s;
}

export function bbox(poly: readonly Pt[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (poly.length === 0) {
    minX = minY = maxX = maxY = 0;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

export function translate(poly: readonly Pt[], dx: number, dy: number): Polygon {
  return poly.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/** Сдвиг так, чтобы левый нижний угол габарита оказался в (0, 0). */
export function normalizeToOrigin(poly: readonly Pt[]): Polygon {
  const b = bbox(poly);
  return translate(poly, -b.minX, -b.minY);
}

/** Обход против часовой стрелки (порядок вершин сохраняется, если уже CCW). */
export function ensureCCW(poly: readonly Pt[]): Polygon {
  return signedArea(poly) < 0 ? [...poly].reverse() : [...poly];
}

/**
 * Поворот на k·90° вокруг начала координат — точный (без sin/cos, без
 * накопления ошибки): 0/90/180/270° для поиска «влезет ли заказ».
 */
export function rotateQuarter(poly: readonly Pt[], quarterTurns: number): Polygon {
  const k = ((quarterTurns % 4) + 4) % 4;
  return poly.map((p) => {
    switch (k) {
      case 1:
        return { x: -p.y, y: p.x };
      case 2:
        return { x: -p.x, y: -p.y };
      case 3:
        return { x: p.y, y: -p.x };
      default:
        return { x: p.x, y: p.y };
    }
  });
}

/** Произвольный поворот (градусы, против часовой) вокруг начала координат. */
export function rotateDeg(poly: readonly Pt[], deg: number): Polygon {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return poly.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
}

/** Расстояние от точки до отрезка ab. */
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  if (len2 === 0) return dist(p, a);
  let t = dot(sub(p, a), ab) / len2;
  t = Math.max(0, Math.min(1, t));
  return dist(p, { x: a.x + ab.x * t, y: a.y + ab.y * t });
}

/**
 * Чистка контура: убирает подряд идущие совпадающие точки и вершины, лежащие
 * на прямой между соседями (180°). Результат может стать < 3 точек — тогда
 * это не многоугольник (вызывающий проверяет).
 */
export function cleanPolygon(poly: readonly Pt[], eps = 1e-6): Polygon {
  let pts = [...poly];
  // Совпадающие соседи (включая последнюю с первой).
  pts = pts.filter((p, i) => dist(p, pts[(i + 1) % pts.length]) > eps);
  let changed = true;
  while (changed && pts.length >= 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const cur = pts[i];
      const next = pts[(i + 1) % pts.length];
      const span = dist(prev, next);
      // Площадь треугольника / основание = высота: вершина «на прямой».
      const h = span > 0 ? Math.abs(cross(sub(cur, prev), sub(next, prev))) / span : 0;
      if (h <= eps || dist(prev, cur) <= eps) {
        pts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/**
 * Пересекаются ли отрезки ab и cd «по-настоящему» — во внутренних точках
 * обоих и не будучи коллинеарными (касание концом не считается).
 */
export function segmentsProperlyIntersect(a: Pt, b: Pt, c: Pt, d: Pt, eps = EPS): boolean {
  const d1 = cross(sub(b, a), sub(c, a));
  const d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c));
  const d4 = cross(sub(d, c), sub(b, c));
  const lab = dist(a, b) || 1;
  const lcd = dist(c, d) || 1;
  // Нормируем на длины — eps в сантиметрах расстояния, а не в см².
  const s1 = d1 / lab;
  const s2 = d2 / lab;
  const s3 = d3 / lcd;
  const s4 = d4 / lcd;
  return (
    ((s1 > eps && s2 < -eps) || (s1 < -eps && s2 > eps)) &&
    ((s3 > eps && s4 < -eps) || (s3 < -eps && s4 > eps))
  );
}

/**
 * Простой (без самопересечений) многоугольник: никакие две несмежные стороны
 * не пересекаются и не касаются, площадь > 0.
 */
export function isSimplePolygon(poly: readonly Pt[], eps = 1e-6): boolean {
  const n = poly.length;
  if (n < 3) return false;
  if (polygonArea(poly) <= eps) return false;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      // Смежные стороны (общая вершина) пропускаем.
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      const c = poly[j];
      const d = poly[(j + 1) % n];
      if (segmentsProperlyIntersect(a, b, c, d, eps)) return false;
      // Касание вершиной несмежной стороны — тоже не простой контур.
      if (
        distToSegment(c, a, b) <= eps ||
        distToSegment(d, a, b) <= eps ||
        distToSegment(a, c, d) <= eps ||
        distToSegment(b, c, d) <= eps
      ) {
        return false;
      }
    }
  }
  return true;
}

/** Округление точки до сотых сантиметра (хранение в Json). */
export function roundPt(p: Pt, digits = 2): Pt {
  const k = 10 ** digits;
  const r = (v: number) => {
    const x = Math.round(v * k) / k;
    return Object.is(x, -0) ? 0 : x;
  };
  return { x: r(p.x), y: r(p.y) };
}

/** Прямоугольник L × W (см) с углом в (0, 0), обход CCW. */
export function rectPolygon(length: number, width: number): Polygon {
  return [
    { x: 0, y: 0 },
    { x: length, y: 0 },
    { x: length, y: width },
    { x: 0, y: width },
  ];
}

/** Контур — прямоугольник со сторонами вдоль осей (габарит = контур). */
export function isAxisAlignedRect(poly: readonly Pt[], eps = 1e-6): boolean {
  const c = cleanPolygon(poly, eps);
  if (c.length !== 4) return false;
  const b = bbox(c);
  return Math.abs(polygonArea(c) - b.width * b.height) <= eps * Math.max(1, b.width + b.height);
}
