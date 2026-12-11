// Тендер ТЗ §4.1 (T-03) — технические характеристики вида камня и теги.
//
// ЧИСТЫЙ модуль (без БД и next): разбор формы «Характеристики» карточки камня,
// имена тегов, фильтр «Применение» каталога и поиска. Server actions
// (src/app/kamen/specs-actions.ts, src/app/tegi/actions.ts) только вызывают
// эти функции и пишут результат + AuditLog(STONE_EDIT).
//
// Характеристики не секретны: их видит и клиент на публичной карточке (/q, /k).
// Цены сюда не входят никогда.

import { parseBoundedDecimal } from "./decimal";
import { parseLeadTimeDays } from "./lead-time";

/** Порядок чипов «Применение» (= enum StoneApplication в schema.prisma). */
export const STONE_APPLICATIONS = [
  "FLOOR",
  "WALL",
  "FACADE",
  "WET_AREA",
  "COUNTERTOP",
  "STAIRS",
  "OUTDOOR",
] as const;

export type StoneApplicationCode = (typeof STONE_APPLICATIONS)[number];

export function isStoneApplication(v: unknown): v is StoneApplicationCode {
  return typeof v === "string" && (STONE_APPLICATIONS as readonly string[]).includes(v);
}

/** Пределы полей (Decimal(6,3) в БД; разумные значения для камня). */
export const SPEC_LIMITS = {
  countryMax: 80,
  densityMax: 10, // г/см³ — у самого тяжёлого камня ~3,5
  waterMax: 100, // %
  frostMax: 2000, // циклов
} as const;

export interface StoneSpecsInput {
  originCountry: string;
  densityGcm3: string;
  waterAbsorptionPct: string;
  frostResistanceCycles: string;
  /** Срок поставки под заказ, дней (пусто — неизвестен). */
  leadTimeDays?: string;
  /** Отмеченные чипы «Применение» (FormData.getAll). */
  applications: readonly string[];
  /** Отмеченные теги (id). */
  tagIds: readonly string[];
}

export interface ValidStoneSpecs {
  originCountry: string | null;
  densityGcm3: number | null;
  waterAbsorptionPct: number | null;
  frostResistanceCycles: number | null;
  leadTimeDays: number | null;
  applications: StoneApplicationCode[];
  tagIds: string[];
}

export type StoneSpecsError = "country" | "density" | "water" | "frost" | "leadTime";

/**
 * Разбор формы «Характеристики». Все поля необязательны: пусто → null.
 * Плотность и водопоглощение — десятичные (запятая тоже), морозостойкость —
 * целое число циклов. Неизвестные коды применения и пустые id тегов
 * отбрасываются молча (форма их не шлёт), повторы — убираются.
 */
export function validateStoneSpecs(
  input: StoneSpecsInput,
): { ok: true; value: ValidStoneSpecs } | { ok: false; error: StoneSpecsError } {
  const country = input.originCountry.trim().replace(/\s+/g, " ");
  if (country.length > SPEC_LIMITS.countryMax) return { ok: false, error: "country" };

  const density = parseBoundedDecimal(input.densityGcm3, { max: SPEC_LIMITS.densityMax, allowZero: false });
  if (!density.ok) return { ok: false, error: "density" };

  const water = parseBoundedDecimal(input.waterAbsorptionPct, {
    max: SPEC_LIMITS.waterMax,
    allowZero: true,
  });
  if (!water.ok) return { ok: false, error: "water" };

  const frostRaw = input.frostResistanceCycles.trim();
  let frost: number | null = null;
  if (frostRaw !== "") {
    if (!/^\d+$/.test(frostRaw)) return { ok: false, error: "frost" };
    frost = Number(frostRaw);
    if (!Number.isSafeInteger(frost) || frost > SPEC_LIMITS.frostMax) {
      return { ok: false, error: "frost" };
    }
  }

  const leadTime = parseLeadTimeDays(input.leadTimeDays ?? "");
  if (leadTime === undefined) return { ok: false, error: "leadTime" };

  const apps = STONE_APPLICATIONS.filter((a) => input.applications.includes(a));
  const tagIds = [...new Set(input.tagIds.map((t) => t.trim()).filter(Boolean))];

  return {
    ok: true,
    value: {
      originCountry: country || null,
      densityGcm3: density.value === null ? null : round3(density.value),
      waterAbsorptionPct: water.value === null ? null : round3(water.value),
      frostResistanceCycles: frost,
      leadTimeDays: leadTime,
      applications: [...apps],
      tagIds,
    },
  };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

// ───────────────────────── Теги ─────────────────────────

export const TAG_NAME_MAX = 40;

/**
 * Имя тега: обрезка, схлопывание пробелов. Пусто или длиннее TAG_NAME_MAX →
 * null (форма показывает ошибку). Регистр сохраняем (как ввёл владелец), а
 * уникальность проверяем без регистра — см. sameTagName.
 */
export function normalizeTagName(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, " ");
  if (!s || s.length > TAG_NAME_MAX) return null;
  return s;
}

/** «Премиум» и «премиум» — один тег. */
export function sameTagName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase("ru") === b.trim().toLocaleLowerCase("ru");
}

// ───────────────────────── Фильтры каталога / поиска ─────────────────────────

/** ?app=FLOOR → код; мусор → "". */
export function parseApplicationParam(v: string | string[] | undefined): StoneApplicationCode | "" {
  const s = ((Array.isArray(v) ? v[0] : v) ?? "").trim().toUpperCase();
  return isStoneApplication(s) ? s : "";
}

/** ?tag=<имя тега> (до TAG_NAME_MAX). */
export function parseTagParam(v: string | string[] | undefined): string {
  const s = ((Array.isArray(v) ? v[0] : v) ?? "").trim();
  return s.slice(0, TAG_NAME_MAX);
}

/**
 * Условие Prisma на вид камня по тегу и применению. Пустые значения — без
 * условия (null). Тег — по имени без регистра (имя в адресе читаемое).
 */
export function specFilterWhere(f: { tag?: string; app?: StoneApplicationCode | "" }) {
  const and: Array<Record<string, unknown>> = [];
  if (f.tag) {
    and.push({ tags: { some: { tag: { name: { equals: f.tag, mode: "insensitive" } } } } });
  }
  if (f.app) and.push({ applications: { has: f.app } });
  return and.length === 0 ? null : { AND: and };
}

// ───────────────────────── Показ ─────────────────────────

export interface StoneSpecsView {
  originCountry: string | null;
  densityGcm3: { toString(): string } | number | null;
  waterAbsorptionPct: { toString(): string } | number | null;
  frostResistanceCycles: number | null;
}

/** Число из Decimal без хвостовых нулей, с запятой: 2.700 → «2,7». */
export function formatSpecNumber(v: { toString(): string } | number | null): string | null {
  if (v === null || v === undefined) return null;
  const n = Number(v.toString());
  if (!Number.isFinite(n)) return null;
  return String(round3(n)).replace(".", ",");
}

/**
 * Строки «подпись — значение» для карточки (сотрудник и клиент — одинаково).
 * Пустые поля не показываются.
 */
export function specRows(
  st: StoneSpecsView,
  labels: {
    country: string;
    density: string;
    water: string;
    frost: string;
    densityUnit: string;
    frostUnit: (n: number) => string;
  },
): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  if (st.originCountry) rows.push([labels.country, st.originCountry]);
  const d = formatSpecNumber(st.densityGcm3);
  if (d) rows.push([labels.density, `${d} ${labels.densityUnit}`]);
  const w = formatSpecNumber(st.waterAbsorptionPct);
  if (w) rows.push([labels.water, `${w} %`]);
  if (st.frostResistanceCycles !== null && st.frostResistanceCycles !== undefined) {
    rows.push([labels.frost, labels.frostUnit(st.frostResistanceCycles)]);
  }
  return rows;
}

/** Фильтр «Тег» на /katalog и /poisk: больше стольких тегов — выпадающий список вместо чипов. */
export const TAG_CHIPS_MAX = 12;

/** Параметры адреса, которые GET-форма тега передаёт дальше (кроме tag и курсоров «Показать ещё»). */
export function carriedParams(sp: Record<string, string | string[] | undefined>): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(sp)) {
    if (k === "tag" || k === "after" || k === "pn") continue;
    const one = Array.isArray(v) ? v[0] : v;
    if (one) out.push([k, one]);
  }
  return out;
}
