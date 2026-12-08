// Чипы онлайн-каталога /katalog и ответа «Поиск по описанию» на /poisk.
// Чистый модуль (без БД) — проверяется тестами.
//
//   • ссылки чипов: меняют/убирают свой параметр, остальные (q, rock, tcolor,
//     tone, pat, vein, aiPhoto, l, w, t…) сохраняют;
//   • «В наличии» / «Все» — пара: активен ровно один (stock=1 или без него);
//   • породы — свободный текст StoneType.rockType: «оникс» и «Оникс» — одна
//     порода (фильтр сравнивает без регистра), один чип;
//   • подписи чипов ИИ-поиска на языке интерфейса (тон, рисунок, цвета).

import type { Locale } from "@/lib/i18n/locale";
import type { CatalogFilters } from "./catalog";
import { formatThickness } from "./dimensions";
import { patternLabel, toneLabel, traitColorLabel, type WantedTraits } from "./stone-traits";

type SP = Record<string, string | string[] | undefined>;

function one(sp: SP, k: string): string {
  const v = sp[k];
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
}

/**
 * Адрес страницы с заменой/удалением параметров: null — убрать, строка —
 * поставить; прочие непустые параметры адреса остаются как были.
 */
export function hrefWithParams(path: string, sp: SP, patch: Record<string, string | null>, hash = ""): string {
  const p = new URLSearchParams();
  for (const k of Object.keys(sp)) {
    const val = one(sp, k);
    if (val && !(k in patch)) p.set(k, val);
  }
  for (const [k, v] of Object.entries(patch)) if (v) p.set(k, v);
  const q = p.toString();
  return `${path}${q ? `?${q}` : ""}${hash}`;
}

// ───────────────────────── «В наличии» / «Все» ─────────────────────────

export function isStockOnly(sp: SP): boolean {
  return one(sp, "stock") === "1";
}

/**
 * Пара чипов наличия: «В наличии» — stock=1, «Все» — без stock. Активен
 * ровно один; ссылка каждого ведёт в его состояние (активный — на себя).
 */
export function stockChips(
  sp: SP,
  path = "/katalog",
): { inStock: { active: boolean; href: string }; all: { active: boolean; href: string } } {
  const stockOnly = isStockOnly(sp);
  return {
    inStock: { active: stockOnly, href: hrefWithParams(path, sp, { stock: "1" }) },
    all: { active: !stockOnly, href: hrefWithParams(path, sp, { stock: null }) },
  };
}

// ───────────────────────── Породы ─────────────────────────

/** Ключ породы: без пробелов по краям и без регистра. */
export function rockKey(s: string | null | undefined): string {
  return (s ?? "").trim().toLocaleLowerCase("ru");
}

/** Та же порода (фильтр rockType сравнивает без регистра). */
export function sameRock(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = rockKey(a);
  return ka !== "" && ka === rockKey(b);
}

/**
 * Список пород без повторов по регистру. Подпись группы — устойчивая, не
 * зависит от порядка строк в БД: вариант с заглавной буквы, иначе первый
 * по коду символов («Оникс» из «оникс» / «Оникс» / «ОНИКС» → «Оникс»).
 */
export function uniqRocks(
  xs: ReadonlyArray<string | null | undefined>,
  compare: (a: string, b: string) => number = (a, b) => a.localeCompare(b, "ru"),
): string[] {
  const byKey = new Map<string, string>();
  const better = (a: string, b: string) => {
    const capA = a.charAt(0) !== a.charAt(0).toLocaleLowerCase("ru");
    const capB = b.charAt(0) !== b.charAt(0).toLocaleLowerCase("ru");
    if (capA !== capB) return capA;
    const lowerA = a.slice(1) === a.slice(1).toLocaleLowerCase("ru");
    const lowerB = b.slice(1) === b.slice(1).toLocaleLowerCase("ru");
    if (lowerA !== lowerB) return lowerA;
    return a < b;
  };
  for (const raw of xs) {
    const v = (raw ?? "").trim();
    const k = rockKey(v);
    if (!k) continue;
    const cur = byKey.get(k);
    if (cur === undefined || better(v, cur)) byKey.set(k, v);
  }
  return [...byKey.values()].sort(compare);
}

/** Подпись чипа породы: с заглавной буквы. */
export function rockChipLabel(r: string): string {
  return r.charAt(0).toLocaleUpperCase("ru") + r.slice(1);
}

// ───────────────────────── Чипы ИИ-поиска ─────────────────────────

export interface AiChipNames {
  chipRock: string;
  chipColor: string;
  chipTone: string;
  chipPattern: string;
  chipVein: string;
  chipSize: string;
  chipThickness: string;
  cm: string;
}

export interface AiFilterChip {
  /** Параметры, которые чип убирает. */
  keys: string[];
  label: string;
}

/**
 * «Что ищем»: каждый фильтр — чип с подписью на языке интерфейса. Значения
 * в адресе прежние (тон/рисунок — enum, цвета — русские слова палитры).
 */
export function aiFilterChips(args: {
  sp: SP;
  filters: CatalogFilters;
  wanted: WantedTraits;
  locale: Locale;
  names: AiChipNames;
  /** Показывать чип текста q (на /katalog — только в режиме ИИ). */
  withQuery: boolean;
}): AiFilterChip[] {
  const { sp, filters, wanted, locale, names: t } = args;
  const color = (c: string) => traitColorLabel(c, locale);
  const chips: AiFilterChip[] = [];
  if (filters.rock) chips.push({ keys: ["rock"], label: `${t.chipRock}: ${filters.rock}` });
  if (filters.color) chips.push({ keys: ["color"], label: `${t.chipColor}: ${color(filters.color)}` });
  const tcolor = one(sp, "tcolor");
  if (tcolor) chips.push({ keys: ["tcolor"], label: `${t.chipColor}: ${color(tcolor)}` });
  if (wanted.tone) chips.push({ keys: ["tone"], label: `${t.chipTone}: ${toneLabel(wanted.tone, locale)}` });
  if (wanted.pattern) {
    chips.push({ keys: ["pat"], label: `${t.chipPattern}: ${patternLabel(wanted.pattern, locale)}` });
  }
  if (wanted.veinColor) chips.push({ keys: ["vein"], label: `${t.chipVein}: ${color(wanted.veinColor)}` });
  if (filters.lengthCm !== null && filters.widthCm !== null) {
    chips.push({ keys: ["l", "w"], label: `${t.chipSize}: ${filters.lengthCm} × ${filters.widthCm} ${t.cm}` });
  }
  if (filters.thickness !== null) {
    chips.push({ keys: ["t"], label: `${t.chipThickness}: ${formatThickness(filters.thickness)} ${t.cm}` });
  }
  if (filters.q && args.withQuery) chips.push({ keys: ["q"], label: `«${filters.q}»` });
  return chips;
}
