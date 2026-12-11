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

async function get<T>(params: Record<string, string | number | null | undefined>, signal?: AbortSignal): Promise<T | null> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== "") sp.set(k, String(v));
  }
  const res = await fetch(`/api/stone-picker?${sp.toString()}`, { signal, cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`stone-picker ${res.status}`);
  return (await res.json()) as T;
}

export function fetchPickerHome(context: PickerContext, signal?: AbortSignal) {
  return get<PickerHome>({ op: "home", context }, signal);
}

export function fetchPickerTypes(
  args: { context: PickerContext; q?: string; rock?: string | null; offset?: number },
  signal?: AbortSignal,
) {
  return get<PickerTypesPage>({ op: "types", ...args }, signal);
}

export function fetchPickerUnits(
  args: { context: PickerContext; type: string; kind?: PickerKind | null; q?: string; offset?: number },
  signal?: AbortSignal,
) {
  return get<PickerUnitsPage>({ op: "units", ...args }, signal);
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
