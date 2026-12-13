// Запросы выбора камня к /api/stone-picker. Отдельный модуль — чтобы формы и
// тесты подменяли источник данных одним vi.mock.
import type {
  PickerCodeHit,
  PickerContext,
  PickerHome,
  PickerKind,
  PickerType,
  PickerTypesPage,
  PickerUnit,
  PickerUnitsPage,
} from "@/lib/stone-picker";
import { cacheGet, cachePut, cachedRead, isOffline } from "@/lib/offline/client";
import { isNetworkError } from "@/lib/offline/outbox";
import { nameVariantsOf } from "@/lib/global-search-query";

async function fetchJson<T>(qs: string, signal?: AbortSignal): Promise<T | null> {
  const res = await fetch(`/api/stone-picker?${qs}`, { signal, cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`stone-picker ${res.status}`);
  return (await res.json()) as T;
}

function queryString(params: Record<string, string | number | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== "") sp.set(k, String(v));
  }
  return sp.toString();
}

/**
 * Ответ сервера с копией на телефоне (src/lib/offline/client.ts): без сети —
 * последний ответ на тот же запрос. Нет копии — исходная ошибка (дальше
 * поиск по накопленному индексу, см. fetchPickerTypes/Units).
 */
async function get<T>(params: Record<string, string | number | null | undefined>, signal?: AbortSignal): Promise<T | null> {
  const qs = queryString(params);
  return cachedRead<T | null>(`picker:${qs}`, () => fetchJson<T>(qs, signal), { keep: (v) => v !== null });
}

// ── Индекс для поиска без сети: всё, что выбор камня уже видел ──

const typesIndexKey = (context: PickerContext) => `picker:index:types:${context}`;
const unitsIndexKey = (context: PickerContext, type: string) => `picker:index:units:${context}:${type}`;

function mergeById<T extends { id: string }>(base: T[], fresh: T[]): T[] {
  const seen = new Set(fresh.map((x) => x.id));
  return [...fresh, ...base.filter((x) => !seen.has(x.id))];
}

async function remember<T extends { id: string }>(key: string, items: T[]): Promise<void> {
  if (items.length === 0) return;
  const prev = (await cacheGet<T[]>(key)) ?? [];
  await cachePut(key, mergeById(prev, items));
}

/** batch — партия и её узоры; slab, piece — как есть. */
function unitMatchesKind(unit: PickerUnit["kind"], kind: PickerKind): boolean {
  if (kind === "batch") return unit === "BATCH" || unit === "PATTERN";
  return unit === (kind === "slab" ? "SLAB" : "PIECE");
}

function matches(q: string | undefined, ...fields: (string | null | undefined)[]): boolean {
  const query = (q ?? "").trim().toLowerCase();
  if (!query) return true;
  const variants = [query, ...nameVariantsOf(query).map((v) => v.toLowerCase())];
  return fields.some((f) => {
    const v = (f ?? "").toLowerCase();
    return variants.some((x) => v.includes(x));
  });
}

export function fetchPickerHome(context: PickerContext, signal?: AbortSignal) {
  return get<PickerHome>({ op: "home", context }, signal);
}

export async function fetchPickerTypes(
  args: { context: PickerContext; q?: string; rock?: string | null; offset?: number },
  signal?: AbortSignal,
): Promise<PickerTypesPage | null> {
  try {
    const page = await get<PickerTypesPage>({ op: "types", ...args }, signal);
    if (page) void remember(typesIndexKey(args.context), page.items).catch(() => undefined);
    return page;
  } catch (e) {
    if (!isNetworkError(e) && !isOffline()) throw e;
    const all = (await cacheGet<PickerType[]>(typesIndexKey(args.context))) ?? [];
    if (all.length === 0) throw e;
    const items = all.filter(
      (t) => (!args.rock || t.rockType === args.rock) && matches(args.q, t.name, t.code),
    );
    return { items, total: items.length, nextOffset: null };
  }
}

export async function fetchPickerUnits(
  args: { context: PickerContext; type: string; kind?: PickerKind | null; q?: string; offset?: number },
  signal?: AbortSignal,
): Promise<PickerUnitsPage | null> {
  try {
    const page = await get<PickerUnitsPage>({ op: "units", ...args }, signal);
    if (page) void remember(unitsIndexKey(args.context, args.type), page.items).catch(() => undefined);
    return page;
  } catch (e) {
    if (!isNetworkError(e) && !isOffline()) throw e;
    // Без сети: первая сохранённая страница вида (для шапки) + всё, что видели.
    const base = await cacheGet<PickerUnitsPage>(
      `picker:${queryString({ op: "units", context: args.context, type: args.type })}`,
    );
    const all = (await cacheGet<PickerUnit[]>(unitsIndexKey(args.context, args.type))) ?? [];
    if (!base) throw e;
    const items = all.filter(
      (u) => (!args.kind || unitMatchesKind(u.kind, args.kind)) && matches(args.q, u.title, u.subtitle, u.code),
    );
    return { ...base, kind: args.kind ?? null, items, nextOffset: null };
  }
}

export function fetchPickerType(context: PickerContext, type: string, signal?: AbortSignal) {
  return get<PickerType>({ op: "type", context, type }, signal);
}

export function fetchPickerUnit(context: PickerContext, value: string, signal?: AbortSignal) {
  return get<PickerUnit>({ op: "unit", context, value }, signal);
}

export function fetchPickerCode(context: PickerContext, code: string, signal?: AbortSignal) {
  return get<PickerCodeHit>({ op: "code", context, code }, signal);
}
