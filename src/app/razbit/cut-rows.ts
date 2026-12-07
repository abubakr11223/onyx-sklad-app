// «Разбить» — строки кусков формы и ИИ-обрез (чистые функции, без React).
//
// ИИ-обрез живёт над строками кусков: фото → контур → одна измеренная
// сторона → предложенные куски. Отмеченный «Оставить как кусок» становится
// ОБЫЧНОЙ строкой куска (те же поля pBoundLen/pBoundWidth/pArea… — сервер
// submitBreak не меняется). Строка помнит, из какого предложения она пришла
// (cut), и обновляется вместе с ним, пока складчик не поправил размер руками.
//
// Из партии каждый кусок списывает 1 плиту (§3, fixes0809 BUG-A), поэтому в
// режиме «Из партии» из одного фото можно оставить только ОДИН кусок: иначе
// одна разбитая плита списала бы несколько.

import type { Vertex } from "@/lib/chertyoj";
import { areaM2FromCm } from "@/lib/dimensions";
import {
  boundingSize,
  fitScale,
  longestSideIndex,
  parseSideCm,
  photoPolygon,
  planCut,
  polygonArea,
  sideLengths,
  type CutPlan,
  type Pt,
} from "@/lib/razbit-cut";

export type BreakMode = "slab" | "direct";

/** Откуда строка: предложенный кусок №i или обломок целиком по контуру. */
export type CutRef = number | "whole";

/** Значения одной строки-куска (controlled, чтобы не слетали при ошибке). */
export interface PieceVals {
  kind: "BROKEN" | "OFFCUT";
  /** Стороны вручную («118, 64, 95») — только для непрямоугольного. */
  sides: string;
  len: string;
  width: string;
  thickness: string;
  area: string;
  block: string;
  landmark: string;
  /** false → кусок непрямоугольный: площадь вводится, стороны — вручную. */
  isRect: boolean;
  /** Строка пришла из ИИ-обреза. */
  cut?: CutRef;
  /** Размер строки поправили руками — обрез его больше не трогает. */
  cutEdited?: boolean;
}

export const emptyPiece = (): PieceVals => ({
  kind: "BROKEN",
  sides: "",
  len: "",
  width: "",
  thickness: "",
  area: "",
  block: "",
  landmark: "",
  isRect: true,
});

/**
 * Площадь прямоугольника из длины×ширины (см → м²), иначе null. Уходит на
 * сервер с 3 знаками (как хранится); на экране — 2 знака.
 */
export function rectArea(len: string, width: string): string | null {
  const L = Number(len.replace(",", "."));
  const W = Number(width.replace(",", "."));
  if (Number.isFinite(L) && L > 0 && Number.isFinite(W) && W > 0) {
    return areaM2FromCm(L, W).toFixed(3).replace(".", ",");
  }
  return null;
}

// ──────────────────── Состояние обреза ────────────────────

export interface CutState {
  /** Сторона-мерка (подсвечена на чертеже); null — контура нет. */
  sideIdx: number | null;
  /** Набранные длины сторон, см ("" — посчитать по пропорциям, «≈»). */
  sides: string[];
  /** «Оставить как кусок» по номеру предложения. */
  keep: boolean[];
  /** «Оставить обломок целиком» (по контуру, с чертежом). */
  whole: boolean;
  /** Отметки по умолчанию уже расставлены (один раз, когда появился масштаб). */
  keepInit: boolean;
}

export const EMPTY_CUT: CutState = {
  sideIdx: null,
  sides: [],
  keep: [],
  whole: false,
  keepInit: false,
};

/** Новый контур → обрез с нуля, мерка — самая длинная сторона. */
export function cutForOutline(outline: readonly Vertex[] | null, aspect: number): CutState {
  if (!outline || outline.length < 3) return EMPTY_CUT;
  const poly = photoPolygon(outline, aspect);
  return { ...EMPTY_CUT, sideIdx: longestSideIndex(poly), sides: outline.map(() => "") };
}

export interface CutDerived {
  /** Контур в единицах фото (высота кадра = 1). */
  poly: Pt[];
  /** См на единицу фото; null — ни одной стороны ещё не измерили. */
  k: number | null;
  /** Длины сторон, см: набранные или посчитанные (null — масштаба нет). */
  sidesCm: number[] | null;
  /** true — сторона посчитана по пропорциям (показываем «≈»). */
  auto: boolean[];
  plan: CutPlan;
  /** Обломок целиком: габарит и площадь по контуру. */
  whole: { lengthCm: number; widthCm: number; areaM2: number } | null;
}

/** Всё, что следует из фото и набранных сторон (для чертежа, списка и строк). */
export function deriveCut(
  outline: readonly Vertex[] | null,
  aspect: number,
  cut: CutState,
): CutDerived {
  const empty: CutDerived = {
    poly: [],
    k: null,
    sidesCm: null,
    auto: [],
    plan: { pieces: [], angle: 0 },
    whole: null,
  };
  if (!outline || outline.length < 3) return empty;
  const poly = photoPolygon(outline, aspect);
  const lengths = sideLengths(poly);
  const typed = lengths.map((_, i) => parseSideCm(cut.sides[i] ?? ""));
  const k = fitScale(lengths, typed);
  if (k == null) return { ...empty, poly, auto: lengths.map(() => true) };
  const sidesCm = lengths.map((d, i) => typed[i] ?? Math.max(1, Math.round(d * k)));
  const polyCm = poly.map((p) => ({ x: p.x * k, y: p.y * k }));
  const plan = planCut(polyCm);
  const box = boundingSize(polyCm, plan.angle);
  const wholeArea = polygonArea(polyCm) / 10_000;
  return {
    poly,
    k,
    sidesCm,
    auto: typed.map((t) => t == null),
    plan,
    whole: {
      lengthCm: Math.max(1, Math.round(box.length)),
      widthCm: Math.max(1, Math.round(box.width)),
      areaM2: Math.round(wholeArea * 1000) / 1000,
    },
  };
}

/** Один раз, когда появился масштаб: плита — все куски, партия — самый большой. */
export function withDefaultKeep(cut: CutState, d: CutDerived, mode: BreakMode): CutState {
  if (cut.keepInit || d.k == null) return cut;
  return {
    ...cut,
    keepInit: true,
    keep: d.plan.pieces.map((_, i) => mode === "slab" || i === 0),
    whole: false,
  };
}

/**
 * Отметить/снять «Оставить». Кусок и «обломок целиком» друг друга исключают
 * (обломок либо режут, либо оставляют как есть); из партии — только один.
 */
export function toggleKeep(
  cut: CutState,
  ref: CutRef,
  checked: boolean,
  mode: BreakMode,
): CutState {
  if (ref === "whole") {
    return { ...cut, whole: checked, keep: checked ? cut.keep.map(() => false) : cut.keep };
  }
  const n = Math.max(cut.keep.length, ref + 1);
  const keep = Array.from({ length: n }, (_, i) =>
    i === ref ? checked : mode === "direct" && checked ? false : Boolean(cut.keep[i]),
  );
  return { ...cut, keep, whole: checked ? false : cut.whole };
}

/** Переход в «Из партии»: оставляем только первую отметку. */
export function keepForMode(cut: CutState, mode: BreakMode): CutState {
  if (mode !== "direct") return cut;
  const first = cut.keep.indexOf(true);
  if (first < 0) return cut;
  return { ...cut, keep: cut.keep.map((_, i) => i === first), whole: false };
}

/** Что должно стоять в строках сейчас. */
export function keptRefs(cut: CutState, d: CutDerived): CutRef[] {
  if (d.k == null) return [];
  const refs: CutRef[] = d.plan.pieces.map((_, i) => i).filter((i) => cut.keep[i]);
  if (cut.whole && d.whole) refs.push("whole");
  return refs;
}

/** Размер строки из обреза. */
function cutValues(ref: CutRef, d: CutDerived): Pick<PieceVals, "kind" | "isRect" | "len" | "width" | "area"> {
  if (ref === "whole") {
    const w = d.whole!;
    return {
      kind: "BROKEN",
      isRect: false,
      len: String(w.lengthCm),
      width: String(w.widthCm),
      area: w.areaM2.toFixed(3).replace(".", ","),
    };
  }
  const p = d.plan.pieces[ref];
  const len = String(p.lengthCm);
  const width = String(p.widthCm);
  return { kind: "OFFCUT", isRect: true, len, width, area: rectArea(len, width) ?? "" };
}

/** Строка ещё ничем не заполнена (её можно занять под кусок из обреза). */
export function isPristine(r: PieceVals): boolean {
  return r.cut === undefined && !r.len.trim() && !r.width.trim() && !r.area.trim() && !r.sides.trim();
}

export interface RowsState {
  rowIds: number[];
  rows: Record<number, PieceVals>;
  nextId: number;
}

/**
 * Привести строки к отметкам обреза: снятые — убрать (последнюю строку не
 * убираем, а очищаем), новые — занять пустую строку или добавить, связанные
 * и не правленные руками — обновить размер.
 */
export function syncCutRows(
  state: RowsState,
  refs: readonly CutRef[],
  d: CutDerived,
  defaults: { thickness: string; block: string; landmark: string },
): RowsState {
  let rowIds = [...state.rowIds];
  const rows: Record<number, PieceVals> = { ...state.rows };
  let nextId = state.nextId;
  const want = new Set<CutRef>(refs);

  for (const id of [...rowIds]) {
    const r = rows[id];
    if (r?.cut === undefined || want.has(r.cut)) continue;
    if (rowIds.length > 1) {
      rowIds = rowIds.filter((x) => x !== id);
      delete rows[id];
    } else {
      rows[id] = { ...emptyPiece(), thickness: r.thickness, block: r.block, landmark: r.landmark };
    }
  }

  for (const ref of refs) {
    const linked = rowIds.find((id) => rows[id]?.cut === ref);
    if (linked !== undefined) {
      const r = rows[linked];
      if (!r.cutEdited) rows[linked] = { ...r, ...cutValues(ref, d), kind: r.kind };
      continue;
    }
    let id = rowIds.find((x) => rows[x] && isPristine(rows[x]));
    const base = id !== undefined ? rows[id] : emptyPiece();
    if (id === undefined) {
      id = nextId++;
      rowIds = [...rowIds, id];
    }
    rows[id] = {
      ...base,
      ...cutValues(ref, d),
      sides: "",
      thickness: base.thickness || defaults.thickness,
      block: base.block || defaults.block,
      landmark: base.block ? base.landmark : defaults.landmark,
      cut: ref,
      cutEdited: false,
    };
  }
  return { rowIds, rows, nextId };
}
