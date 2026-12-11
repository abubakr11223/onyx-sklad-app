// Тендер ТЗ T-18 — состояние редактора формы (строки полей) и его расчёт.
// Чистый модуль: ShapeEditor держит ShapeDraft, а всё остальное — живой
// контур, ошибка, площадь, значение скрытого поля — выводится отсюда.

import {
  gabaritIntCm,
  normalizeToOrigin,
  parseShape,
  polygonFromSidesAngles,
  rectPolygon,
  shapeAreaM2,
  type Pt,
  type ShapeData,
} from "@/lib/geometry";
import type { ShapeInput } from "@/lib/razbit-shape-plan";
import type { Locale } from "@/lib/i18n/locale";
import shapeDict from "@/i18n/shape";

export interface ShapeDraft {
  mode: "rect" | "poly";
  length: string;
  width: string;
  /** Длины сторон по порядку обхода, см. */
  sides: string[];
  /** Угол в конце стороны i (i = 0…n−2); замыкающий считается сам. */
  angles: string[];
}

/** «12,5» / «12.5» / « 12 » → число; пусто или мусор → null. */
export function parseNum(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (s === "" || !/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const numText = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

export function emptyDraft(mode: ShapeDraft["mode"] = "rect"): ShapeDraft {
  return { mode, length: "", width: "", sides: ["", "", "", ""], angles: ["90", "90", "90"] };
}

/** Черновик из сохранённой формы (или прямоугольника L × W). */
export function draftFromShape(shape: unknown, length: number | null, width: number | null): ShapeDraft {
  const s: ShapeData | null = parseShape(shape);
  if (s) {
    return {
      mode: "poly",
      length: length ? String(length) : "",
      width: width ? String(width) : "",
      sides: s.sides.map(numText),
      angles: s.angles.slice(0, s.sides.length - 1).map(numText),
    };
  }
  const d = emptyDraft("rect");
  return {
    ...d,
    length: length ? String(length) : "",
    width: width ? String(width) : "",
    sides: length && width ? [length, width, length, width].map(String) : d.sides,
  };
}

export type DraftErrorCode =
  | "MISSING"
  | "BAD_SIDE"
  | "BAD_ANGLE"
  | "TOO_FEW"
  | "NOT_CLOSED"
  | "CLOSING_ANGLE"
  | "SELF_INTERSECT";

export interface DraftEval {
  ok: boolean;
  /** Значение скрытого поля (JSON ShapeInput) — только когда ok. */
  input: ShapeInput | null;
  /** Замкнутый контур (ok) — для чертежа и подсчётов. */
  points: Pt[] | null;
  /** Ломаная как ввели (для эскиза незамкнутого контура). */
  path: Pt[];
  error: { code: DraftErrorCode; index: number | null; closureCm: number } | null;
  /** Невязка, подогнанная при замыкании, см (0 — сошлось точно). */
  closureCm: number;
  closingAngle: number | null;
  areaM2: number | null;
  gabarit: { length: number; width: number } | null;
}

const EMPTY_EVAL: DraftEval = {
  ok: false,
  input: null,
  points: null,
  path: [],
  error: null,
  closureCm: 0,
  closingAngle: null,
  areaM2: null,
  gabarit: null,
};

/** Расчёт черновика: пусто — без ошибки (ещё не вводили), иначе ошибка/контур. */
export function evaluateDraft(d: ShapeDraft): DraftEval {
  if (d.mode === "rect") {
    const L = parseNum(d.length);
    const W = parseNum(d.width);
    if (d.length.trim() === "" && d.width.trim() === "") return EMPTY_EVAL;
    if (L === null || W === null || L <= 0 || W <= 0) {
      return { ...EMPTY_EVAL, error: { code: "MISSING", index: null, closureCm: 0 } };
    }
    const pts = rectPolygon(L, W);
    return {
      ...EMPTY_EVAL,
      ok: true,
      input: { mode: "rect", length: L, width: W },
      points: pts,
      path: pts,
      areaM2: shapeAreaM2(pts),
      gabarit: { length: Math.max(L, W), width: Math.min(L, W) },
    };
  }
  const n = d.sides.length;
  if (n < 3) return { ...EMPTY_EVAL, error: { code: "TOO_FEW", index: null, closureCm: 0 } };
  if (d.sides.every((s) => s.trim() === "")) return EMPTY_EVAL;
  const sides: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = parseNum(d.sides[i] ?? "");
    if (v === null || v <= 0) {
      return {
        ...EMPTY_EVAL,
        error: { code: (d.sides[i] ?? "").trim() === "" ? "MISSING" : "BAD_SIDE", index: i, closureCm: 0 },
      };
    }
    sides.push(v);
  }
  const angles: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const v = parseNum(d.angles[i] ?? "");
    if (v === null || v <= 0 || v >= 360) {
      return {
        ...EMPTY_EVAL,
        error: { code: (d.angles[i] ?? "").trim() === "" ? "MISSING" : "BAD_ANGLE", index: i, closureCm: 0 },
      };
    }
    angles.push(v);
  }
  const r = polygonFromSidesAngles(sides, angles);
  if (!r.ok) {
    const code: DraftErrorCode =
      r.error === "NOT_CLOSED"
        ? "NOT_CLOSED"
        : r.error === "SELF_INTERSECTING"
          ? "SELF_INTERSECT"
          : r.error === "CLOSING_ANGLE_MISMATCH"
            ? "CLOSING_ANGLE"
            : r.error === "BAD_SIDE"
              ? "BAD_SIDE"
              : r.error === "BAD_ANGLE"
                ? "BAD_ANGLE"
                : "TOO_FEW";
    return {
      ...EMPTY_EVAL,
      path: r.path,
      error: { code, index: r.errorIndex, closureCm: r.closureError },
    };
  }
  const pts = normalizeToOrigin(r.points);
  return {
    ok: true,
    input: { mode: "poly", sides, angles },
    points: pts,
    path: pts,
    error: null,
    closureCm: r.closureError,
    closingAngle: r.closingAngle,
    areaM2: shapeAreaM2(pts),
    gabarit: gabaritIntCm(pts),
  };
}

/** Текст ошибки черновика на языке интерфейса. */
export function draftErrorText(err: NonNullable<DraftEval["error"]>, locale: Locale): string {
  const t = shapeDict[locale].editor;
  const cm = numText(err.closureCm);
  switch (err.code) {
    case "NOT_CLOSED":
      return t.errNotClosed(cm);
    case "CLOSING_ANGLE":
      return t.errClosingAngle;
    case "SELF_INTERSECT":
      return t.errSelfIntersect;
    case "BAD_SIDE":
      return t.errBadSide((err.index ?? 0) + 1);
    case "BAD_ANGLE":
      return t.errBadAngle((err.index ?? 0) + 1);
    case "TOO_FEW":
      return t.errTooFew;
    default:
      return t.errMissing;
  }
}

/** Значение скрытого поля формы (пусто, пока контур не готов). */
export function draftFieldValue(ev: DraftEval): string {
  return ev.ok && ev.input ? JSON.stringify(ev.input) : "";
}

/** Добавить сторону (новый угол по умолчанию — 90°). */
export function addSide(d: ShapeDraft): ShapeDraft {
  if (d.sides.length >= 20) return d;
  return { ...d, sides: [...d.sides, ""], angles: [...d.angles, "90"].slice(0, d.sides.length) };
}

/** Убрать последнюю сторону (не меньше трёх). */
export function removeSide(d: ShapeDraft): ShapeDraft {
  if (d.sides.length <= 3) return d;
  return { ...d, sides: d.sides.slice(0, -1), angles: d.angles.slice(0, d.sides.length - 2) };
}

/** Переключение режима: прямоугольник ↔ стороны (переносит L × W в стороны). */
export function switchMode(d: ShapeDraft, mode: ShapeDraft["mode"]): ShapeDraft {
  if (mode === d.mode) return d;
  if (mode === "poly" && d.sides.every((s) => s.trim() === "") && d.length && d.width) {
    return { ...d, mode, sides: [d.length, d.width, d.length, d.width], angles: ["90", "90", "90"] };
  }
  return { ...d, mode };
}
