// @vitest-environment jsdom
//
// W8-A — форма правки партии: «+ Ещё узор» / «Убрать» у владельца, у склада —
// нет; узор со связями — кнопка погашена с причиной; локации убранного узора
// уходят вместе с ним; «Вернуть» возвращает. UZ — из словаря.

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import BatchEditForm, {
  type EditBatchProps,
  type EditLocation,
  type EditPattern,
} from "@/app/priemka/BatchEditForm";
import { LocaleProvider } from "@/lib/i18n/client";

vi.mock("@/app/priemka/edit-actions", () => ({
  submitBatchEdit: vi.fn(async () => ({ errors: {} })),
}));

afterEach(cleanup);

const pattern = (id: string, over: Partial<EditPattern> = {}): EditPattern => ({
  id,
  description: `Узор ${id}`,
  thicknessMm: 2,
  lengthMm: 280,
  widthMm: 160,
  slabsCount: 10,
  areaM2: 44.8,
  areaManual: false,
  slabsSold: 0,
  areaSoldM2: 0,
  photoId: null,
  removeBlockedText: null,
  ...over,
});

const location = (id: string, pid: string, block: string, slabs: number): EditLocation => ({
  id,
  block,
  landmark: "",
  slabsHere: slabs,
  areaHereM2: null,
  batchPatternId: pid,
});

const props = (over: Partial<EditBatchProps> = {}): EditBatchProps => ({
  batchId: "b1",
  stoneName: "Calacatta Gold",
  batchPhotos: [],
  canEditQuantity: true,
  hasMovements: false,
  minSlabsHint: null,
  freeSlabs: 30,
  freeArea: 134.4,
  reservedSlabs: 0,
  reservedArea: 0,
  slabsTotal: 30,
  areaTotalM2: 134.4,
  areaManual: false,
  slabsSoldDirect: 0,
  areaSoldDirectM2: 0,
  lengthMm: null,
  widthMm: null,
  thicknessMm: null,
  supplierNote: null,
  arrivedAtIso: "2026-12-01",
  patterns: [
    pattern("p1"),
    pattern("p2", { lengthMm: 250, widthMm: 150, slabsCount: 10, areaM2: 37.5 }),
    pattern("p3", { removeBlockedText: "Есть продажи, брони — убрать нельзя" }),
  ],
  locations: [location("l1", "p1", "A", 10), location("l2", "p2", "B", 10), location("l3", "p3", "C", 10)],
  blocks: [
    { letter: "A", landmarks: [] },
    { letter: "B", landmarks: [] },
    { letter: "C", landmarks: [] },
    { letter: "D", landmarks: [] },
  ],
  ...over,
});

const values = (form: HTMLFormElement, name: string) =>
  [...form.querySelectorAll<HTMLInputElement>(`[name="${name}"]`)].map((x) => x.value);

describe("W8-A — добавить / убрать узор в форме правки", () => {
  it("склад: нет «+ Ещё узор» и «Убрать» у узоров", () => {
    const { queryByText, container } = render(
      <BatchEditForm {...props({ canEditQuantity: false })} />,
    );
    expect(queryByText("+ Ещё узор")).toBeNull();
    for (const i of [0, 1, 2]) {
      const card = container.querySelector(`#patDesc-${i}`)!.closest("[data-pattern-card]") as HTMLElement;
      expect(within(card).queryByText("Убрать")).toBeNull();
    }
    // Причину «нельзя» склад тоже не видит — кнопки у него нет вовсе.
    expect(queryByText("Есть продажи, брони — убрать нельзя")).toBeNull();
  });

  it("владелец: «+ Ещё узор» копирует размер и толщину последнего узора; итог растёт", () => {
    const { getByText, container } = render(<BatchEditForm {...props()} />);
    fireEvent.click(getByText("+ Ещё узор"));
    const form = container.querySelector("form")!;
    expect(values(form, "patId")).toEqual(["p1", "p2", "p3", "new:1"]);
    expect(values(form, "patLength")[3]).toBe("280");
    expect(values(form, "patWidth")[3]).toBe("160");
    expect(values(form, "patThickness")[3]).toBe("2");
    expect(getByText("новый")).toBeTruthy();
    fireEvent.change(container.querySelector("#patSlabs-3")!, { target: { value: "5" } });
    // 30 + 5 плит; 127,1 + 5 × 4,48 = 149,5 м² (авто-м² нового узора).
    expect(getByText("Всего: 35 пл. · 149,50 м²")).toBeTruthy();
    // Новый узор есть в «Что здесь».
    const opts = [...container.querySelectorAll<HTMLOptionElement>("#locPattern-0 option")].map((o) => o.value);
    expect(opts).toContain("new:1");
  });

  it("узор со связями: «Убрать» погашена, причина видна", () => {
    const { getAllByText, getByText } = render(<BatchEditForm {...props()} />);
    const buttons = getAllByText("Убрать", { selector: "button" });
    // 3 узора + 3 локации; кнопка 3-го узора погашена.
    const patButtons = buttons.filter((b) => b.closest("[data-pattern-card]")?.querySelector('input[name="patId"]'));
    expect(patButtons).toHaveLength(3);
    expect((patButtons[2] as HTMLButtonElement).disabled).toBe(true);
    expect((patButtons[0] as HTMLButtonElement).disabled).toBe(false);
    expect(getByText("Есть продажи, брони — убрать нельзя")).toBeTruthy();
  });

  it("убрать узор: уходит вместе с локацией, patRemove в форме, «Вернуть» возвращает", () => {
    const { getAllByText, getByText, container, queryByText } = render(<BatchEditForm {...props()} />);
    const form = container.querySelector("form")!;
    const p2card = container.querySelector("#patDesc-1")!.closest("[data-pattern-card]") as HTMLElement;
    fireEvent.click(within(p2card).getByText("Убрать"));

    expect(values(form, "patId")).toEqual(["p1", "p3"]);
    expect(values(form, "patRemove")).toEqual(["p2"]);
    // Локация узора 2 (B) больше не отправляется.
    expect(values(form, "locId")).toEqual(["l1", "l3"]);
    expect(getByText("Будет убран при сохранении")).toBeTruthy();
    expect(getByText("Вместе с ним уйдут локации: Блок B (10 пл.)")).toBeTruthy();
    expect(getByText("Всего: 20 пл. · 89,60 м²")).toBeTruthy();
    // Остался 2 узора: «Убрать» у первого ещё есть (минимум — один).
    expect(getAllByText("Убрать", { selector: "button" }).length).toBeGreaterThan(0);

    fireEvent.click(getByText("Вернуть"));
    expect(values(form, "patId")).toEqual(["p1", "p2", "p3"]);
    expect(values(form, "patRemove")).toEqual([]);
    expect(values(form, "locId")).toEqual(["l1", "l2", "l3"]);
    expect(queryByText("Будет убран при сохранении")).toBeNull();
  });

  it("последний узор убрать нельзя: при одном узоре кнопки нет", () => {
    const { container } = render(
      <BatchEditForm
        {...props({ patterns: [pattern("p1")], locations: [location("l1", "p1", "A", 10)] })}
      />,
    );
    const card = container.querySelector("#patDesc-0")!.closest("[data-pattern-card]") as HTMLElement;
    expect(within(card).queryByText("Убрать")).toBeNull();
  });

  it("однородная партия: «+ Ещё узор» нет (переход в узоры — не здесь)", () => {
    const { queryByText } = render(
      <BatchEditForm {...props({ patterns: [], locations: [], lengthMm: 280, widthMm: 160, thicknessMm: 2 })} />,
    );
    expect(queryByText("+ Ещё узор")).toBeNull();
  });

  it("UZ: кнопки и подписи из словаря", () => {
    const { getByText, container } = render(
      <LocaleProvider locale="uz">
        <BatchEditForm {...props()} />
      </LocaleProvider>,
    );
    fireEvent.click(getByText("+ Yana naqsh"));
    expect(getByText("yangi")).toBeTruthy();
    const p1card = container.querySelector("#patDesc-0")!.closest("[data-pattern-card]") as HTMLElement;
    fireEvent.click(within(p1card).getByText("Olib tashlash"));
    expect(getByText("Saqlanganda olib tashlanadi")).toBeTruthy();
    expect(getByText("Qaytarish")).toBeTruthy();
  });
});
