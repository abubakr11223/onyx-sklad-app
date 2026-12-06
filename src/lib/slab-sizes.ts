/**
 * W11-A — размер у каждой плиты узора.
 *
 * Пара (или 3–4 плиты подряд) из одного блока: камень и узор одни, а размеры
 * отличаются на пару см (280×160 и 278×158). Узор остаётся ОДНИМ, у него
 * `BatchPattern.slabSizes` — массив размеров, по записи на плиту.
 *
 * Единица — см (как `lengthMm/widthMm`, суффикс `Mm` исторический, ТЗ №12 —
 * см. dimensions.ts). Ничего на 10 не делим.
 *
 * Правила хранения:
 *  • null — один размер на все плиты (как было до W11-A);
 *  • массив — длина = slabsCount; если все размеры одинаковые, храним null
 *    (normalizeSlabSizes): «2 × 280×160» и «280×160» — одно и то же;
 *  • lengthMm/widthMm узора = размер ПЕРВОЙ плиты: это реальная плита (у
 *    «максимума» длина и ширина могли бы взяться от разных плит), и старые
 *    читатели (поиск по размеру, этикетка, 3D) работают как раньше.
 * Остаток узора считается как раньше: pattern-stock берёт среднюю площадь
 * плиты, когда м² узора ≠ плит × габарит первой плиты.
 */

import type { Locale } from "@/lib/i18n/locale";
import stockLabels from "@/i18n/stock-labels";
import { areaM2FromCm, formatArea2, formatGabarit, formatThickness } from "@/lib/dimensions";

/** Размер одной плиты, см. */
// type, не interface: значение уходит в Prisma Json (нужна индекс-сигнатура).
export type SlabSize = {
  lengthMm: number;
  widthMm: number;
};

/** Строка формы «Плита N: длина × ширина» (сырые строки). */
export type SlabSizeRaw = {
  lengthMm: string;
  widthMm: string;
};

/** Сколько строк «свой размер» максимум (пара — 2, серия — 3–4; запас). */
export const MAX_SLAB_SIZE_ROWS = 50;

const INT_RE = /^\d+$/;

function posInt(v: unknown): number | null {
  if (typeof v === "number") {
    return Number.isSafeInteger(v) && v > 0 ? v : null;
  }
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!INT_RE.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Json из БД → размеры или null (не массив / битая запись → null). */
export function slabSizesFromJson(v: unknown): SlabSize[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out: SlabSize[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") return null;
    const r = x as Record<string, unknown>;
    const l = posInt(r.lengthMm);
    const w = posInt(r.widthMm);
    if (l === null || w === null) return null;
    out.push({ lengthMm: l, widthMm: w });
  }
  return out;
}

/** Все плиты одного размера (или нет размеров) → null; иначе копия массива. */
export function normalizeSlabSizes(
  sizes: readonly SlabSize[] | null | undefined,
): SlabSize[] | null {
  if (!sizes || sizes.length === 0) return null;
  const [first] = sizes;
  const same = sizes.every(
    (s) => s.lengthMm === first.lengthMm && s.widthMm === first.widthMm,
  );
  return same ? null : sizes.map((s) => ({ lengthMm: s.lengthMm, widthMm: s.widthMm }));
}

/** Одинаковые ли два набора размеров (null = «один размер»). */
export function sameSlabSizes(
  a: readonly SlabSize[] | null | undefined,
  b: readonly SlabSize[] | null | undefined,
): boolean {
  const x = normalizeSlabSizes(a);
  const y = normalizeSlabSizes(b);
  if (x === null || y === null) return x === y;
  return (
    x.length === y.length &&
    x.every((s, i) => s.lengthMm === y[i].lengthMm && s.widthMm === y[i].widthMm)
  );
}

/** Σ площадей плит, м² (без округления — округляет roundArea2 при показе/сохранении). */
export function slabSizesAreaM2(sizes: readonly SlabSize[]): number {
  return sizes.reduce((s, x) => s + areaM2FromCm(x.lengthMm, x.widthMm), 0);
}

/**
 * Строки формы → размеры. null — хоть одна строка не заполнена целыми см
 * (то же правило, что computeAreaM2: «280,5» не считаем).
 */
export function parseSlabSizeRows(rows: readonly SlabSizeRaw[]): SlabSize[] | null {
  if (rows.length === 0) return null;
  const out: SlabSize[] = [];
  for (const r of rows) {
    const l = posInt(r.lengthMm ?? "");
    const w = posInt(r.widthMm ?? "");
    if (l === null || w === null) return null;
    out.push({ lengthMm: l, widthMm: w });
  }
  return out;
}

/** Авто-м² из строк формы: «8,87» или "" (не всё введено). */
export function autoAreaFromRowsText(rows: readonly SlabSizeRaw[]): string {
  const sizes = parseSlabSizeRows(rows);
  return sizes === null ? "" : formatArea2(slabSizesAreaM2(sizes));
}

/**
 * Авто-м² узора: плиты со своими размерами — сумма; иначе плит × L × W.
 * null — посчитать не из чего.
 */
export function patternAutoAreaM2(
  lengthMm: number | null | undefined,
  widthMm: number | null | undefined,
  slabs: number | null | undefined,
  sizes: readonly SlabSize[] | null | undefined,
): number | null {
  if (sizes && sizes.length > 0) return slabSizesAreaM2(sizes);
  if (
    typeof lengthMm !== "number" ||
    typeof widthMm !== "number" ||
    typeof slabs !== "number" ||
    !(lengthMm > 0 && widthMm > 0 && slabs > 0)
  ) {
    return null;
  }
  return areaM2FromCm(lengthMm, widthMm) * slabs;
}

/** Одинаковые размеры подряд и вразброс — в группы (порядок первого появления). */
export function groupSlabSizes(
  sizes: readonly SlabSize[],
): { lengthMm: number; widthMm: number; count: number }[] {
  const groups: { lengthMm: number; widthMm: number; count: number }[] = [];
  for (const s of sizes) {
    const g = groups.find((x) => x.lengthMm === s.lengthMm && x.widthMm === s.widthMm);
    if (g) g.count += 1;
    else groups.push({ lengthMm: s.lengthMm, widthMm: s.widthMm, count: 1 });
  }
  return groups;
}

/** «2 × 280×160, 278×158» — без единицы; `joiner` — « + » для формулы. */
export function slabSizesText(sizes: readonly SlabSize[], joiner = ", "): string {
  return groupSlabSizes(sizes)
    .map((g) => `${g.count > 1 ? `${g.count} × ` : ""}${g.lengthMm}×${g.widthMm}`)
    .join(joiner);
}

/**
 * Габарит узора для показа: один размер — как formatGabarit («280×160×2 см»);
 * плиты разных размеров — «280×160, 278×158 см · толщина 2 см»
 * (одинаковые склеены: «2 × 280×160, 278×158 см»).
 */
export function formatPatternGabarit(
  lengthMm: number | null | undefined,
  widthMm: number | null | undefined,
  thickness: number | null | undefined,
  slabSizes: readonly SlabSize[] | null | undefined,
  locale: Locale = "ru",
): string {
  const sizes = normalizeSlabSizes(slabSizes ?? null);
  if (sizes === null) return formatGabarit(lengthMm, widthMm, thickness, locale);
  const t = stockLabels[locale];
  const base = `${slabSizesText(sizes)} ${t.dimUnit}`;
  return thickness != null ? `${base} · ${t.thicknessList(formatThickness(thickness))}` : base;
}

/**
 * Строки формы под число плит: не хватает — добавляем копии последней строки
 * (поправить пару см проще, чем набрать заново); лишние НЕ удаляем — их
 * прячет visibleSlabRows (стёр «12», чтобы набрать «2», — введённое не пропало).
 */
export function growSlabRows(rows: readonly SlabSizeRaw[], n: number): SlabSizeRaw[] {
  const target = Math.min(Math.max(0, Math.floor(n)), MAX_SLAB_SIZE_ROWS);
  if (rows.length >= target) return [...rows];
  const last = rows[rows.length - 1] ?? { lengthMm: "", widthMm: "" };
  const out = [...rows];
  while (out.length < target) out.push({ lengthMm: last.lengthMm, widthMm: last.widthMm });
  return out;
}

/** Видимые строки: первые N (N — плит, не больше MAX); N не задано — все. */
export function visibleSlabRows(
  rows: readonly SlabSizeRaw[] | undefined,
  slabsRaw: string,
): SlabSizeRaw[] {
  const all = rows ?? [];
  const n = posInt(slabsRaw);
  if (n === null) return [...all];
  return all.slice(0, Math.min(n, MAX_SLAB_SIZE_ROWS));
}

/** Скрытое поле формы: "" — один размер; иначе JSON строк. */
export function encodeSlabSizesField(rows: readonly SlabSizeRaw[] | null): string {
  if (rows === null) return "";
  return JSON.stringify(rows.map((r) => ({ lengthMm: r.lengthMm, widthMm: r.widthMm })));
}

/**
 * Разбор скрытого поля: "" / нет → undefined (один размер); битый JSON → []
 * (валидатор скажет «размеров не столько, сколько плит»).
 */
export function decodeSlabSizesField(raw: string | null | undefined): SlabSizeRaw[] | undefined {
  const s = (raw ?? "").trim();
  if (s === "") return undefined;
  try {
    const v: unknown = JSON.parse(s);
    if (!Array.isArray(v)) return [];
    return v.slice(0, MAX_SLAB_SIZE_ROWS + 1).map((x) => {
      const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      const str = (y: unknown) =>
        typeof y === "string" ? y : typeof y === "number" ? String(y) : "";
      return { lengthMm: str(r.lengthMm), widthMm: str(r.widthMm) };
    });
  } catch {
    return [];
  }
}
