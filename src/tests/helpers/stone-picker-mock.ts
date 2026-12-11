// Тестовая подмена /api/stone-picker для компонентных тестов форм: единый
// выбор камня берёт виды и единицы из памяти, без сети.
//
//   vi.mock("@/components/stone-picker/api", async () =>
//     (await import("./helpers/stone-picker-mock")).pickerApiMock());
//   setPickerData({ types: [...], units: { "st-1": [...] } });
import type { PickerKind, PickerType, PickerUnit, PickerUnitsPage } from "@/lib/stone-picker";

export interface PickerMockData {
  types: PickerType[];
  units: Record<string, PickerUnit[]>;
}

let data: PickerMockData = { types: [], units: {} };

export function setPickerData(next: Partial<PickerMockData>) {
  data = { types: next.types ?? [], units: next.units ?? {} };
}

export function mockType(id: string, name: string, rockType = "оникс"): PickerType {
  return { id, name, rockType, color: null, code: `ONX-${id}`, photoId: null, facts: "" };
}

export function mockUnit(
  stoneTypeId: string,
  value: string,
  title: string,
  over: Partial<PickerUnit> = {},
): PickerUnit {
  const kind = value.startsWith("SLAB")
    ? "SLAB"
    : value.startsWith("PIECE")
      ? "PIECE"
      : value.startsWith("PATTERN")
        ? "PATTERN"
        : "BATCH";
  return {
    value,
    kind,
    id: value.split(":").pop() ?? value,
    stoneTypeId,
    stoneName: data.types.find((t) => t.id === stoneTypeId)?.name ?? "",
    title,
    subtitle: "",
    place: null,
    photoId: null,
    badges: [],
    disabledReason: null,
    ...over,
  };
}

const kindOf = (u: PickerUnit): PickerKind => (u.kind === "SLAB" ? "slab" : u.kind === "PIECE" ? "piece" : "batch");

export function pickerApiMock() {
  return {
    fetchPickerHome: async () => ({ categories: [], total: data.types.length }),
    fetchPickerTypes: async ({ q }: { q?: string }) => {
      const text = (q ?? "").toLowerCase();
      const items = data.types.filter((t) => t.name.toLowerCase().includes(text));
      return { items, total: items.length, nextOffset: null };
    },
    fetchPickerUnits: async ({ type, kind }: { type: string; kind?: PickerKind | null }): Promise<PickerUnitsPage | null> => {
      const t = data.types.find((x) => x.id === type);
      if (!t) return null;
      const all = data.units[type] ?? [];
      const kinds = (["batch", "slab", "piece"] as const)
        .map((k) => ({ kind: k, count: all.filter((u) => kindOf(u) === k).length }))
        .filter((k) => k.count > 0);
      const cur = kind ?? kinds[0]?.kind ?? null;
      return { type: t, kinds, kind: cur, items: all.filter((u) => kindOf(u) === cur), nextOffset: null };
    },
    fetchPickerType: async (_c: string, type: string) => data.types.find((x) => x.id === type) ?? null,
    fetchPickerUnit: async (_c: string, value: string) =>
      Object.values(data.units).flat().find((u) => u.value === value) ?? null,
    fetchPickerCode: async () => null,
  };
}
