// Тендер ТЗ §4.4.1 / §4.4.2 (T-19) — разрез контура прямой линией.
//
// Пила идёт по прямой: линия задаётся двумя точками на сторонах контура или
// «сторона + отступ» (параллельно стороне на расстоянии d внутрь). Контур
// любой формы (в т.ч. невыпуклый — тогда кусков может быть больше двух)
// делится на части; несколько линий подряд — «бой на 2+ осколка».
//
// Алгоритм: точки пересечения линии со сторонами вставляются в обход;
// отсортированные вдоль линии, они парами (0–1, 2–3, …) ограничивают отрезки
// линии ВНУТРИ контура — это и есть разрезы. Каждая часть — обход контура
// до точки разреза, переход по разрезу к парной точке, дальше по контуру и
// так до замыкания. Вершина ровно на линии (разрез по диагонали из угла)
// убирается сдвигом линии на микроны — без особых случаев; ничтожные
// «щепки» после этого отбрасываются.

import {
  EPS,
  cleanPolygon,
  dist,
  dot,
  ensureCCW,
  polygonArea,
  sub,
  type Polygon,
  type Pt,
} from "./core";

export interface CutLine {
  a: Pt;
  b: Pt;
}

/** Куски площадью меньше этой (см²) — погрешность, не кусок. */
export const MIN_PART_AREA_CM2 = 1e-3;

interface RingNode {
  p: Pt;
  /** Индекс точки пересечения в списке crossings, иначе −1. */
  cross: number;
}

/**
 * Разрезать контур прямой через a и b. `segmentOnly` — резать только
 * в пределах отрезка ab (пропил от края до края, не дальше).
 * Возвращает части (CCW, очищенные); одна часть — линия не режет контур.
 */
export function splitPolygonByLine(
  poly: readonly Pt[],
  line: CutLine,
  opts: { segmentOnly?: boolean } = {},
): Polygon[] {
  const P = ensureCCW(cleanPolygon(poly));
  if (P.length < 3) return [];
  const len = dist(line.a, line.b);
  if (len < EPS) return [P];
  const dir = { x: (line.b.x - line.a.x) / len, y: (line.b.y - line.a.y) / len };
  const nrm = { x: -dir.y, y: dir.x };

  // Сдвиг линии, если какая-то вершина лежит ровно на ней.
  let a = line.a;
  const span = Math.max(...P.map((p) => Math.abs(p.x)), ...P.map((p) => Math.abs(p.y)), 1);
  const shift = span * 1e-9 + 1e-7;
  let sd = P.map((p) => dot(sub(p, a), nrm));
  for (let tries = 0; tries < 4 && sd.some((s) => Math.abs(s) < shift / 2); tries++) {
    a = { x: a.x + nrm.x * shift * (tries + 1), y: a.y + nrm.y * shift * (tries + 1) };
    sd = P.map((p) => dot(sub(p, a), nrm));
  }

  const ring: RingNode[] = [];
  const crossings: { node: number; t: number }[] = [];
  for (let i = 0; i < P.length; i++) {
    const j = (i + 1) % P.length;
    ring.push({ p: P[i], cross: -1 });
    if ((sd[i] > 0 && sd[j] < 0) || (sd[i] < 0 && sd[j] > 0)) {
      const k = sd[i] / (sd[i] - sd[j]);
      const ip = { x: P[i].x + (P[j].x - P[i].x) * k, y: P[i].y + (P[j].y - P[i].y) * k };
      crossings.push({ node: ring.length, t: dot(sub(ip, line.a), dir) });
      ring.push({ p: ip, cross: crossings.length - 1 });
    }
  }
  if (crossings.length < 2) return [P];

  // Пары вдоль линии: (0,1), (2,3)… — отрезки линии внутри контура.
  const order = crossings.map((_, i) => i).sort((x, y) => crossings[x].t - crossings[y].t);
  const partner = new Map<number, number>();
  const tol = 1e-4;
  for (let k = 0; k + 1 < order.length; k += 2) {
    const c1 = order[k];
    const c2 = order[k + 1];
    if (opts.segmentOnly) {
      const t1 = crossings[c1].t;
      const t2 = crossings[c2].t;
      if (t1 < -tol || t2 > len + tol) continue;
    }
    partner.set(c1, c2);
    partner.set(c2, c1);
  }
  if (partner.size === 0) return [P];

  // Узлы-разрезы в обходе.
  const cutNodes = ring.map((r, i) => (r.cross >= 0 && partner.has(r.cross) ? i : -1)).filter((i) => i >= 0);
  const nodeOfCross = new Map<number, number>();
  for (const i of cutNodes) nodeOfCross.set(ring[i].cross, i);

  const used = new Set<number>();
  const parts: Polygon[] = [];
  for (const start of cutNodes) {
    if (used.has(start)) continue;
    const face: Pt[] = [];
    let cur = start;
    let guard = 0;
    while (guard++ < ring.length * 4) {
      used.add(cur);
      // Идём по контуру от cur до следующего узла-разреза.
      let i = cur;
      face.push(ring[i].p);
      for (;;) {
        i = (i + 1) % ring.length;
        face.push(ring[i].p);
        if (ring[i].cross >= 0 && partner.has(ring[i].cross)) break;
      }
      const other = nodeOfCross.get(partner.get(ring[i].cross) as number) as number;
      if (other === start) break;
      cur = other;
    }
    const cleaned = cleanPolygon(face, 1e-6);
    if (cleaned.length >= 3 && polygonArea(cleaned) > MIN_PART_AREA_CM2) parts.push(ensureCCW(cleaned));
  }
  return parts.length > 0 ? parts : [P];
}

/**
 * Несколько разрезов подряд (бой на 2+ осколка): каждая линия режет все
 * уже полученные части.
 */
export function splitPolygonByLines(
  poly: readonly Pt[],
  lines: readonly CutLine[],
  opts: { segmentOnly?: boolean } = {},
): Polygon[] {
  let parts: Polygon[] = [ensureCCW(cleanPolygon(poly))];
  for (const line of lines) {
    parts = parts.flatMap((p) => splitPolygonByLine(p, line, opts));
  }
  return parts;
}

/**
 * Линия параллельно стороне `side` (0-based, сторона от вершины side к
 * side + 1 обхода CCW) на расстоянии `distance` см внутрь контура —
 * «отрезать полосу 60 см от края».
 */
export function lineParallelToSide(poly: readonly Pt[], side: number, distance: number): CutLine | null {
  const P = ensureCCW(poly);
  const n = P.length;
  if (side < 0 || side >= n) return null;
  const p = P[side];
  const q = P[(side + 1) % n];
  const l = dist(p, q);
  if (l < EPS) return null;
  const dir = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
  // Внутренняя нормаль CCW-контура — слева.
  const inward = { x: -dir.y, y: dir.x };
  const a = { x: p.x + inward.x * distance, y: p.y + inward.y * distance };
  return { a, b: { x: a.x + dir.x, y: a.y + dir.y } };
}

/** Точка на стороне `side` на расстоянии `offset` см от её начала (обход CCW). */
export function pointOnSide(poly: readonly Pt[], side: number, offset: number): Pt | null {
  const P = ensureCCW(poly);
  const n = P.length;
  if (side < 0 || side >= n) return null;
  const p = P[side];
  const q = P[(side + 1) % n];
  const l = dist(p, q);
  if (l < EPS || offset < -EPS || offset > l + EPS) return null;
  const t = Math.min(Math.max(offset / l, 0), 1);
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}
