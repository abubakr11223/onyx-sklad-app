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
    code: null,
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

// ── Бронь: прежняя форма списков (вид → плиты / куски / партии) ──
// Тесты ReserveForm описывают наличие этой короткой структурой; здесь она
// превращается в данные единого выбора камня.
export interface StoneGroup {
  id: string;
  name: string;
  rockType: string;
  slabs: { value: string; label: string }[];
  pieces: { value: string; label: string }[];
  batches: { value: string; label: string; freeSlabs: number | null; freeAreaM2: number | null; disabled?: boolean }[];
}

export function setPickerFromStoneGroups(stones: StoneGroup[]) {
  const types = stones.map((s) => mockType(s.id, s.name, s.rockType));
  data = { types, units: {} };
  for (const s of stones) {
    data.units[s.id] = [
      ...s.batches.map((b) =>
        mockUnit(s.id, b.value, b.label, {
          freeSlabs: b.freeSlabs,
          freeAreaM2: b.freeAreaM2,
          disabledReason: b.disabled ? "Проверить" : null,
        }),
      ),
      ...s.slabs.map((u) => mockUnit(s.id, u.value, u.label)),
      ...s.pieces.map((u) => mockUnit(s.id, u.value, u.label)),
    ];
  }
}

/**
 * Выбор камня в поле формы, как это делает человек: тап по полю → вид →
 * (вкладка «Плиты» / «Куски», если единица там) → единица.
 */
export async function pickStoneUnit(fieldId: string, value: string) {
  const { fireEvent, screen } = await import("@testing-library/react");
  const stoneId = Object.keys(data.units).find((id) => data.units[id].some((u) => u.value === value));
  const type = data.types.find((t) => t.id === stoneId);
  const unit = stoneId ? data.units[stoneId].find((u) => u.value === value) : undefined;
  if (!type || !unit) throw new Error(`pickStoneUnit: нет единицы ${value}`);
  const field = document.getElementById(fieldId);
  if (!field) throw new Error(`pickStoneUnit: нет поля #${fieldId}`);
  fireEvent.click(field);
  // Поле уже с камнем — лист открывается сразу на единицах этого вида.
  const dialog = await screen.findByRole("dialog");
  const { within } = await import("@testing-library/react");
  const inDialog = within(dialog);
  // Вид может стоять и в «Недавних», и в списке — берём строку списка.
  const typeRows = await inDialog.findAllByRole("option", { name: new RegExp(type.name) }).catch(() => []);
  if (typeRows.length > 0) fireEvent.click(typeRows[typeRows.length - 1]);
  const tab = unit.kind === "SLAB" ? "Плиты" : unit.kind === "PIECE" ? "Куски" : "Партии";
  await inDialog.findAllByRole("option");
  const chip = inDialog.queryByRole("button", { name: new RegExp(`^${tab}`) });
  if (chip && chip.getAttribute("aria-pressed") !== "true") fireEvent.click(chip);
  fireEvent.click(await inDialog.findByRole("option", { name: new RegExp(unit.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }));
}

/** Выбор вида камня в поле формы (level="type"): тап по полю → строка вида. */
export async function pickStoneType(fieldId: string, name: string) {
  const { fireEvent, screen, within } = await import("@testing-library/react");
  const field = document.getElementById(fieldId);
  if (!field) throw new Error(`pickStoneType: нет поля #${fieldId}`);
  fireEvent.click(field);
  const rows = await within(await screen.findByRole("dialog")).findAllByRole("option", { name: new RegExp(name) });
  fireEvent.click(rows[rows.length - 1]);
}
