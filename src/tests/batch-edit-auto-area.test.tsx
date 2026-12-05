// @vitest-environment jsdom
//
// ТЗ №22 — правка партии: «Авто» пересчитывается при смене плит/размера,
// «Вручную» остаётся с подсказкой «Пересчитать».

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import BatchEditForm, {
  type EditBatchProps,
  type EditLocation,
  type EditPattern,
} from "@/app/priemka/BatchEditForm";
import { submitBatchEdit } from "@/app/priemka/edit-actions";

vi.mock("@/app/priemka/edit-actions", () => ({
  submitBatchEdit: vi.fn(async () => ({ errors: {} })),
}));

afterEach(cleanup);

const props = (over: Partial<EditBatchProps> = {}): EditBatchProps => ({
  batchId: "b1",
  stoneName: "Травертин",
  batchPhotos: [],
  canEditQuantity: true,
  hasMovements: false,
  minSlabsHint: null,
  freeSlabs: 40,
  freeArea: 179.2,
  reservedSlabs: 0,
  reservedArea: 0,
  slabsTotal: 40,
  areaTotalM2: 179.2,
  areaManual: false,
  slabsSoldDirect: 0,
  areaSoldDirectM2: 0,
  lengthMm: 280,
  widthMm: 160,
  thicknessMm: 2,
  supplierNote: null,
  arrivedAtIso: "2026-12-01",
  patterns: [],
  locations: [],
  blocks: [],
  ...over,
});

const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } });

const pattern = (over: Partial<EditPattern> = {}): EditPattern => ({
  id: "p1",
  description: "светлый",
  thicknessMm: 2,
  lengthMm: 280,
  widthMm: 160,
  slabsCount: 12,
  areaM2: 53.76,
  areaManual: false,
  slabsSold: 0,
  areaSoldM2: 0,
  photoId: null,
  ...over,
});

const location = (over: Partial<EditLocation> = {}): EditLocation => ({
  id: "l1",
  block: "A",
  landmark: "",
  slabsHere: 20,
  areaHereM2: 89.6,
  batchPatternId: null,
  ...over,
});

describe("BatchEditForm — ТЗ №22", () => {
  // W7-A B1 — в поле только введённое руками; авто-число — подсказкой.
  it("авто-площадь пересчитывается при смене плит (число — подсказкой, поле пустое)", () => {
    const { container } = render(<BatchEditForm {...props()} />);
    const area = container.querySelector<HTMLInputElement>("#areaTotalM2")!;
    expect(area.value).toBe("");
    expect(area.placeholder).toBe("179,20");
    type(container.querySelector("#slabsTotal")!, "50");
    expect(area.value).toBe("");
    expect(area.placeholder).toBe("224,00");
    expect(container.querySelector<HTMLInputElement>('input[name="areaManual"]')!.value).toBe("0");
  });

  it("W7-A B1: стёрли авто-площадь — поле остаётся пустым, набранное не склеивается с расчётом", () => {
    const { container } = render(<BatchEditForm {...props()} />);
    const area = container.querySelector<HTMLInputElement>("#areaTotalM2")!;
    type(area, "1");
    expect(area.value).toBe("1");
    type(area, "");
    expect(area.value).toBe("");
    expect(container.querySelector<HTMLInputElement>('input[name="areaManual"]')!.value).toBe("0");
    type(area, "175,5");
    expect(area.value).toBe("175,5");
    expect(container.querySelector<HTMLInputElement>('input[name="areaManual"]')!.value).toBe("1");
  });

  it("ручная площадь остаётся ручной; «Пересчитать» возвращает расчёт", () => {
    const { container, getByText } = render(
      <BatchEditForm {...props({ areaTotalM2: 175, areaManual: true })} />,
    );
    const area = container.querySelector<HTMLInputElement>("#areaTotalM2")!;
    type(container.querySelector("#slabsTotal")!, "50");
    expect(area.value).toBe("175");
    getByText(/Изменено вручную\. По размерам выходит 224,00 м²/);
    fireEvent.click(getByText("Пересчитать"));
    expect(area.value).toBe("");
    expect(area.placeholder).toBe("224,00");
  });

  // W7-A B3 — склад меняет размер авто-партии → м² следуют (те же плиты);
  // ручную площадь размер не трогает.
  it("склад: новый размер авто-партии пересчитывает м²; ручная — как была", () => {
    const { container } = render(
      <BatchEditForm {...props({ canEditQuantity: false })} />,
    );
    const area = container.querySelector<HTMLInputElement>("#areaTotalM2")!;
    expect(area.value).toBe("179,2");
    type(container.querySelector("#widthMm")!, "100");
    expect(area.value).toBe("112,00");
    cleanup();
    const manual = render(
      <BatchEditForm {...props({ canEditQuantity: false, areaManual: true, areaTotalM2: 175 })} />,
    );
    type(manual.container.querySelector("#widthMm")!, "100");
    expect(manual.container.querySelector<HTMLInputElement>("#areaTotalM2")!.value).toBe("175");
  });

  it("склад: размер авто-узора → м² узора и итог пересчитаны сразу", () => {
    const { container, getByText } = render(
      <BatchEditForm
        {...props({
          canEditQuantity: false,
          slabsTotal: 22,
          areaTotalM2: 98.56,
          patterns: [
            pattern(),
            pattern({ id: "p2", description: "тёмный", slabsCount: 10, areaM2: 44.8, areaManual: true }),
          ],
        })}
      />,
    );
    const a0 = container.querySelector<HTMLInputElement>("#patArea-0")!;
    expect(a0.value).toBe("53,76");
    type(container.querySelector("#patWid-0")!, "150");
    // 12 × 280 × 150 = 50,40
    expect(a0.value).toBe("50,40");
    // Ручной узор размер не пересчитывает.
    type(container.querySelector("#patWid-1")!, "150");
    expect(container.querySelector<HTMLInputElement>("#patArea-1")!.value).toBe("44,8");
    getByText("Всего: 22 пл. · 95,20 м²");
    getByText("Узор 1 · 280×150 · 2 см · 12 пл.");
    getByText(/Вы можете менять размеры, толщину, описание, фото и места/);
  });

  // W7-A B6 — м² строки локации: пусто = авто (доля по плитам), число подсказкой.
  it("локации: м² совпавшие с долей — авто (подсказка), иначе как в БД", () => {
    const { container } = render(
      <BatchEditForm
        {...props({
          locations: [
            location(),
            location({ id: "l2", block: "B", slabsHere: 20, areaHereM2: 80 }),
          ],
        })}
      />,
    );
    const l0 = container.querySelector<HTMLInputElement>("#locArea-0")!;
    const l1 = container.querySelector<HTMLInputElement>("#locArea-1")!;
    expect(l0.value).toBe("");
    expect(l0.placeholder).toBe("89,60");
    expect(l1.value).toBe("80");
    type(container.querySelector("#locSlabs-0")!, "10");
    expect(l0.placeholder).toBe("44,80");
  });

  it("локация с узором: авто-м² = плиты здесь × м² плиты узора", () => {
    const { container } = render(
      <BatchEditForm
        {...props({
          slabsTotal: 12,
          areaTotalM2: 53.76,
          patterns: [pattern()],
          locations: [location({ slabsHere: 5, areaHereM2: null, batchPatternId: "p1" })],
        })}
      />,
    );
    const l0 = container.querySelector<HTMLInputElement>("#locArea-0")!;
    expect(l0.value).toBe("");
    expect(l0.placeholder).toBe("22,40");
    // «Что здесь» с размером узора.
    expect(container.querySelector("#locPattern-0")!.textContent).toContain(
      "Узор 1 · 280×160 — светлый",
    );
  });

  // W7-A B5 — ошибка сервера: у своего поля + «Узор N» в баннере + фокус.
  it("ошибка узора 2: inline у поля, «Узор 2: …» в баннере, фокус на поле", async () => {
    vi.mocked(submitBatchEdit).mockResolvedValueOnce({
      errors: { "pat-1-len": "Длина — целое число см", form: "Длина — целое число см" },
    });
    const { container, findByText } = render(
      <BatchEditForm
        {...props({
          slabsTotal: 24,
          areaTotalM2: 107.52,
          patterns: [pattern(), pattern({ id: "p2" })],
        })}
      />,
    );
    const form = container.querySelector("form")!;
    await act(async () => {
      fireEvent.submit(form);
    });
    await findByText("Узор 2: Длина — целое число см");
    const len = container.querySelector<HTMLInputElement>("#patLen-1")!;
    expect(len.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(len));
  });
});
