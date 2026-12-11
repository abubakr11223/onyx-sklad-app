// Тендер ТЗ T-20 (§4.2.3) — поиск «под форму заказа». Чистые функции
// (без БД, client-safe): разбор параметра ?fs=, грубый SQL-фильтр по
// габариту (+ запас на рез), точная проверка «влезает» с поворотом
// 0/90/180/270° и ранжирование по отходу (остатки и бой — первыми).
//
// Параметр ?fs= — компактно: «стороны|углы» (см и °, через запятую), углы —
// внутренние, n−1 штук (последний — замыкающий, считается сам):
//   fs=120,60,40,30,80,30|90,90,270,90,90

import {
  bbox,
  fitPolygon,
  polygonArea,
  shapeFromInput,
  MAX_SIDES,
  type FitPlacement,
  type Pt,
  type ShapeData,
} from "./geometry";
import { cutPolygonForUnit } from "./razbit-shape-plan";
import { CUTTING_MARGIN_CM } from "./dimensions";

export const ORDER_SHAPE_PARAM = "fs";
/** Сколько кандидатов каждого вида проверяется точно (SQL take). */
export const SHAPE_FIT_MAX_CANDIDATES = 500;
/** Шаг «Показать ещё». */
export const SHAPE_FIT_PAGE_SIZE = 20;
const MAX_PARAM_LEN = 400;

function nums(raw: string): number[] | null {
  if (raw.trim() === "") return [];
  const out: number[] = [];
  for (const part of raw.split(",")) {
    const n = Number(part.trim().replace(/\s/g, ""));
    if (!Number.isFinite(n)) return null;
    out.push(n);
  }
  return out;
}

/** «стороны|углы» → {sides, angles} (без построения) или null. */
export function splitOrderShapeParam(raw: unknown): { sides: number[]; angles: number[] } | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_PARAM_LEN) return null;
  const [s, a = "", extra] = raw.split("|");
  if (extra !== undefined) return null;
  const sides = nums(s);
  const angles = nums(a);
  if (!sides || !angles) return null;
  if (sides.length < 3 || sides.length > MAX_SIDES) return null;
  if (angles.length !== sides.length - 1) return null;
  return { sides, angles };
}

/** ?fs= → замкнутая форма заказа или null (невалидная / незамкнутая). */
export function parseOrderShapeParam(raw: unknown): ShapeData | null {
  const sa = splitOrderShapeParam(raw);
  if (!sa) return null;
  return shapeFromInput(sa.sides, sa.angles);
}

/** {sides, angles} → значение ?fs= (углы n−1). */
export function encodeOrderShape(sides: readonly number[], angles: readonly number[]): string {
  const r = (n: number) => String(Math.round(n * 10) / 10);
  return `${sides.map(r).join(",")}|${angles.slice(0, sides.length - 1).map(r).join(",")}`;
}

/**
 * Грубый фильтр для SQL: габарит заказа + запас на рез (CUTTING_MARGIN_CM —
 * как у прямоугольного поиска). Необходимое условие для поворотов на 90°:
 * всё, что отсеяно, точно не влезет. Целые см, округление вверх.
 */
export function orderNeed(order: readonly Pt[]): { needMax: number; needMin: number } {
  const b = bbox(order);
  const w = b.maxX - b.minX + CUTTING_MARGIN_CM;
  const h = b.maxY - b.minY + CUTTING_MARGIN_CM;
  const up = (x: number) => Math.ceil(x - 1e-6);
  return { needMax: up(Math.max(w, h)), needMin: up(Math.min(w, h)) };
}

export interface ShapeCandidate {
  id: string;
  /** SLAB — целая плита; PIECE — остаток / бой. */
  unit: "SLAB" | "PIECE";
  shape: unknown;
  length: number | null;
  width: number | null;
  sidesMm?: unknown;
}

export interface ShapeFit<C extends ShapeCandidate> {
  candidate: C;
  polygon: Pt[];
  placement: FitPlacement;
  /** Отход, м²: площадь единицы − площадь заказа. */
  wasteM2: number;
}

/**
 * Точная проверка и ранжирование. Запас на рез — половина CUTTING_MARGIN_CM
 * с каждой стороны контура (прямоугольник L × W → (L+2) × (W+2), как сегодня).
 * Кусок со сторонами без формы (неизвестный контур) не проверить — пропуск.
 * Порядок: остатки и бой → плиты; внутри — меньше отхода выше; затем id.
 */
export function rankShapeFits<C extends ShapeCandidate>(order: readonly Pt[], candidates: readonly C[]): ShapeFit<C>[] {
  const orderArea = polygonArea(order);
  const out: ShapeFit<C>[] = [];
  for (const c of candidates) {
    const polygon = cutPolygonForUnit({ shape: c.shape, length: c.length, width: c.width, sidesMm: c.sidesMm });
    if (!polygon) continue;
    const placement = fitPolygon(order, polygon, { margin: CUTTING_MARGIN_CM / 2 });
    if (!placement) continue;
    out.push({
      candidate: c,
      polygon,
      placement,
      wasteM2: Math.max(0, polygonArea(polygon) - orderArea) / 10_000,
    });
  }
  out.sort((a, b) => {
    const u = (a.candidate.unit === "PIECE" ? 0 : 1) - (b.candidate.unit === "PIECE" ? 0 : 1);
    if (u !== 0) return u;
    const w = a.wasteM2 - b.wasteM2;
    if (Math.abs(w) > 1e-9) return w;
    return a.candidate.id < b.candidate.id ? -1 : a.candidate.id > b.candidate.id ? 1 : 0;
  });
  return out;
}

/** ?fsn= — сколько строк открыто «Показать ещё». */
export function parseShownShapeFits(raw: unknown): number {
  const n = Number.parseInt(typeof raw === "string" ? raw : "", 10);
  if (!Number.isFinite(n) || n <= 0) return SHAPE_FIT_PAGE_SIZE;
  return Math.min(n, SHAPE_FIT_MAX_CANDIDATES * 2);
}
