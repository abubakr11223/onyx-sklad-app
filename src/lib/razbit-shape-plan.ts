// Тендер ТЗ T-18/T-19 — чистая часть «формы» и «разреза по чертежу»:
// разбор ввода (форма из редактора, линии разреза), план разреза, поля куска
// из формы. Без БД — один и тот же код считает предпросмотр в браузере и
// запись на сервере (сервер НЕ доверяет точкам из формы: всё пересчитывает
// из сторон/углов и линий по контуру единицы из БД).

import {
  bbox,
  lineParallelToSide,
  parseShape,
  pointOnSide,
  polygonArea,
  rectPolygon,
  shapeAreaM2,
  shapeFromInput,
  shapeFromPoints,
  gabaritIntCm,
  shapeGabarit,
  splitPolygonByLine,
  ensureCCW,
  cleanPolygon,
  isSimplePolygon,
  MAX_SIDES,
  MAX_SIDE_CM,
  type CutLine,
  type Polygon,
  type ShapeData,
} from "@/lib/geometry";

// ──────────────────── Ввод формы (ShapeEditor → скрытое поле) ────────────────────

/** Что шлёт ShapeEditor: прямоугольник L × W или стороны + углы (см / °). */
export type ShapeInput =
  | { mode: "rect"; length: number; width: number }
  | { mode: "poly"; sides: number[]; angles: number[] }
  /** Линия слома точками (см, контур по порядку обхода) — «Сломанные углы». */
  | { mode: "points"; points: { x: number; y: number }[] };

/** Предел длины сырого JSON из формы. */
const MAX_RAW = 4000;

/** JSON скрытого поля → ShapeInput (строго: числа, конечные, > 0). */
export function parseShapeInput(raw: unknown): ShapeInput | null {
  if (typeof raw !== "string" || raw.trim() === "" || raw.length > MAX_RAW) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  if (o.mode === "rect") {
    const length = num(o.length);
    const width = num(o.width);
    if (length === null || width === null || length <= 0 || width <= 0) return null;
    return { mode: "rect", length, width };
  }
  if (o.mode === "poly") {
    if (!Array.isArray(o.sides) || !Array.isArray(o.angles)) return null;
    const sides = o.sides.map(num);
    const angles = o.angles.map(num);
    if (sides.some((s) => s === null) || angles.some((a) => a === null)) return null;
    return { mode: "poly", sides: sides as number[], angles: angles as number[] };
  }
  if (o.mode === "points") {
    if (!Array.isArray(o.points) || o.points.length < 3 || o.points.length > MAX_SIDES * 2) return null;
    const points: { x: number; y: number }[] = [];
    for (const p of o.points) {
      if (!p || typeof p !== "object") return null;
      const x = num((p as Record<string, unknown>).x);
      const y = num((p as Record<string, unknown>).y);
      if (x === null || y === null || Math.abs(x) > MAX_SIDE_CM || Math.abs(y) > MAX_SIDE_CM) return null;
      points.push({ x, y });
    }
    return { mode: "points", points };
  }
  return null;
}

export type ResolvedShape =
  | { ok: true; rect: { length: number; width: number }; shape: null }
  | { ok: true; rect: null; shape: ShapeData }
  | { ok: false };

/**
 * ShapeInput → то, что пишем в БД. Прямоугольник — без формы (как сегодня:
 * L × W); стороны+углы — построенный и замкнутый контур, иначе ok:false.
 */
export function resolveShapeInput(input: ShapeInput | null): ResolvedShape {
  if (!input) return { ok: false };
  if (input.mode === "rect") return { ok: true, rect: { length: input.length, width: input.width }, shape: null };
  if (input.mode === "points") {
    // Сервер сам чистит контур (точки на прямой, повторы) и проверяет, что он
    // простой (без самопересечений) и не пустой.
    const clean = cleanPolygon(input.points);
    if (clean.length < 3 || clean.length > MAX_SIDES || !isSimplePolygon(clean, 1e-6)) return { ok: false };
    if (polygonArea(clean) < 1) return { ok: false };
    return { ok: true, rect: null, shape: shapeFromPoints(clean) };
  }
  const shape = shapeFromInput(input.sides, input.angles);
  return shape ? { ok: true, rect: null, shape } : { ok: false };
}

/** Поля Piece по форме: стороны (целые см), габарит (целые см), площадь м². */
export function pieceFieldsFromShape(points: readonly { x: number; y: number }[]): {
  sidesMm: number[];
  boundingLengthMm: number;
  boundingWidthMm: number;
  areaM2: number;
} {
  const s = shapeFromPoints(points);
  const g = gabaritIntCm(points);
  return {
    sidesMm: s.sides.map((x) => Math.max(1, Math.round(x))),
    boundingLengthMm: g.length,
    boundingWidthMm: g.width,
    areaM2: shapeAreaM2(points),
  };
}

/** Стороны куска — прямоугольник с габаритом L × W ([L, W, L, W] в любом порядке обхода). */
export function isRectSides(sides: unknown, length: number, width: number): boolean {
  if (!Array.isArray(sides) || sides.length !== 4) return false;
  const [a, b, c, d] = sides as number[];
  const pair = (x: number, y: number) =>
    (x === length && y === width) || (x === width && y === length);
  return a === c && b === d && pair(a, b);
}

/**
 * Контур единицы для разреза. Своя форма → её точки. Плита без формы и
 * прямоугольный кусок → прямоугольник. Кусок со сторонами без углов
 * (неизвестная форма) → null: резать «по габариту» было бы враньём.
 */
export function cutPolygonForUnit(unit: {
  shape: unknown;
  length: number | null;
  width: number | null;
  sidesMm?: unknown;
}): Polygon | null {
  const s = parseShape(unit.shape);
  if (s) return ensureCCW(s.points);
  const L = unit.length ?? 0;
  const W = unit.width ?? 0;
  if (!(L > 0 && W > 0)) return null;
  if (unit.sidesMm !== undefined && unit.sidesMm !== null && !isRectSides(unit.sidesMm, L, W)) return null;
  return rectPolygon(L, W);
}

// ──────────────────── Линии разреза ────────────────────

/** Линия: отступ от стороны или две точки на сторонах (номера сторон с 0). */
export type CutLineInput =
  | { type: "offset"; side: number; distance: number }
  | { type: "points"; sideA: number; offsetA: number; sideB: number; offsetB: number };

export type CutPurpose = "SELL" | "KEEP" | "BREAK";

export interface CutRequest {
  lines: CutLineInput[];
  purpose: CutPurpose;
  /** Номер (с 0) части, которая уходит (SELL / KEEP). */
  part: number | null;
}

export const MAX_CUT_LINES = 6;
export const MAX_CUT_PARTS = 12;

function parseLine(v: unknown): CutLineInput | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const int = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 100 ? x : null);
  const pos = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 100_000 ? x : null);
  if (o.type === "offset") {
    const side = int(o.side);
    const distance = pos(o.distance);
    if (side === null || distance === null || distance <= 0) return null;
    return { type: "offset", side, distance };
  }
  if (o.type === "points") {
    const sideA = int(o.sideA);
    const sideB = int(o.sideB);
    const offsetA = pos(o.offsetA);
    const offsetB = pos(o.offsetB);
    if (sideA === null || sideB === null || offsetA === null || offsetB === null) return null;
    return { type: "points", sideA, offsetA, sideB, offsetB };
  }
  return null;
}

/** JSON скрытого поля → CutRequest (строго). */
export function parseCutRequest(raw: unknown): CutRequest | null {
  if (typeof raw !== "string" || raw.length > MAX_RAW) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.lines) || o.lines.length === 0 || o.lines.length > MAX_CUT_LINES) return null;
  const lines = o.lines.map(parseLine);
  if (lines.some((l) => l === null)) return null;
  const purpose = o.purpose === "SELL" || o.purpose === "KEEP" || o.purpose === "BREAK" ? o.purpose : null;
  if (!purpose) return null;
  const part =
    typeof o.part === "number" && Number.isInteger(o.part) && o.part >= 0 && o.part < MAX_CUT_PARTS ? o.part : null;
  return { lines: lines as CutLineInput[], purpose, part };
}

/** Линия разреза в координатах контура (стороны — обход CCW, как на чертеже). */
export function resolveCutLine(poly: readonly { x: number; y: number }[], input: CutLineInput): CutLine | null {
  if (input.type === "offset") return lineParallelToSide(poly, input.side, input.distance);
  const a = pointOnSide(poly, input.sideA, input.offsetA);
  const b = pointOnSide(poly, input.sideB, input.offsetB);
  if (!a || !b) return null;
  if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) return null;
  return { a, b };
}

export type CutPlan =
  | { ok: true; parts: Polygon[]; lines: CutLine[] }
  | { ok: false; code: "BAD_LINE" | "MISSES" | "TOO_MANY" | "TOO_SMALL"; lineIndex: number | null };

/** Меньше этого часть — не кусок, а пыль: в БД она стала бы «0,000 м²». */
export const MIN_PART_AREA_CM2 = 10;
export const MIN_PART_WIDTH_CM = 1;

/**
 * План разреза: каждая линия режет все части (линии задаются по сторонам
 * ИСХОДНОГО контура). Части — по убыванию площади (номер 1 — самая
 * большая), так браузер и сервер нумеруют одинаково. Линия, которая ничего
 * не режет, — ошибка (иначе человек думает, что разрезал).
 */
export function planCut(poly: readonly { x: number; y: number }[], inputs: readonly CutLineInput[]): CutPlan {
  const base = ensureCCW(poly);
  const lines: CutLine[] = [];
  let parts: Polygon[] = [base];
  for (let i = 0; i < inputs.length; i++) {
    const line = resolveCutLine(base, inputs[i]);
    if (!line) return { ok: false, code: "BAD_LINE", lineIndex: i };
    const next = parts.flatMap((p) => splitPolygonByLine(p, line));
    if (next.length === parts.length) return { ok: false, code: "MISSES", lineIndex: i };
    if (next.length > MAX_CUT_PARTS) return { ok: false, code: "TOO_MANY", lineIndex: i };
    parts = next;
    lines.push(line);
    if (parts.some((p) => polygonArea(p) < MIN_PART_AREA_CM2 || shapeGabarit(p).width < MIN_PART_WIDTH_CM)) {
      return { ok: false, code: "TOO_SMALL", lineIndex: i };
    }
  }
  parts.sort((p, q) => {
    const d = polygonArea(q) - polygonArea(p);
    if (Math.abs(d) > 1e-6) return d;
    const bp = bbox(p);
    const bq = bbox(q);
    return bp.minX - bq.minX || bp.minY - bq.minY;
  });
  return { ok: true, parts, lines };
}

/** Отход, м²: площадь единицы − площадь заказа (для ранжирования поиска). */
export function wasteM2(unitAreaCm2: number, orderAreaCm2: number): number {
  return Math.max(0, unitAreaCm2 - orderAreaCm2) / 10_000;
}
