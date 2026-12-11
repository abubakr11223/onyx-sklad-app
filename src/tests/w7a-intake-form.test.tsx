// @vitest-environment jsdom
//
// W7-A — форма приёмки с разными размерами:
//  B7 — ошибка во 2-м узоре: в баннере «Узор 2: …» (сначала узоры, потом
//       локации), фокус и прокрутка — к полю узора 2;
//  B4 — «м² здесь (авто)» у строки с авто-узором не пустое;
//  UX — заголовок узора с размером/толщиной/плитами, «+ Ещё узор» копирует
//       размер и толщину, фото свёрнуто в «+ Фото», ✓ у счётчика раскладки.

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import IntakeForm from "@/app/priemka/IntakeForm";
import { mockType, pickStoneType, setPickerData } from "./helpers/stone-picker-mock";

vi.mock("@/components/stone-picker/api", async () =>
  (await import("./helpers/stone-picker-mock")).pickerApiMock(),
);

vi.mock("@/app/priemka/actions", () => ({
  submitIntake: vi.fn(async () => ({ errors: {} })),
}));

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } });

async function renderMulti() {
  const utils = render(
    <IntakeForm
      stoneTypes={[{ id: "st1", name: "Травертин", rockType: "травертин" }]}
      defaultDate="2026-12-01"
      blocks={[{ letter: "A", landmarks: [] }, { letter: "B", landmarks: [] }]}
    />,
  );
  await flush();
  const { container } = utils;
  setPickerData({ types: [mockType("st1", "Травертин", "травертин")] });
  await pickStoneType("stoneTypeId", "Травертин");
  fireEvent.click(container.querySelector('input[type="checkbox"]')!);
  type(container.querySelector("#patLength-0")!, "280");
  type(container.querySelector("#patWidth-0")!, "160");
  type(container.querySelector("#patThickness-0")!, "2");
  type(container.querySelector("#patSlabs-0")!, "12");
  return utils;
}

describe("W7-A — приёмка, несколько узоров", () => {
  it("заголовок узора: «Узор 1 · 280×160 · 2 см · 12 пл.»; «+ Ещё узор» копирует размер и толщину", async () => {
    const { container, getByText } = await renderMulti();
    getByText("Узор 1 · 280×160 · 2 см · 12 пл.");
    fireEvent.click(getByText("+ Ещё узор"));
    expect(container.querySelector<HTMLInputElement>("#patLength-1")!.value).toBe("280");
    expect(container.querySelector<HTMLInputElement>("#patWidth-1")!.value).toBe("160");
    expect(container.querySelector<HTMLInputElement>("#patThickness-1")!.value).toBe("2");
    expect(container.querySelector<HTMLInputElement>("#patSlabs-1")!.value).toBe("");
    getByText("Узор 2 · 280×160 · 2 см");
  });

  it("фото узора свёрнуто в «+ Фото», input на месте (индексы patPhoto не съезжают)", async () => {
    const { container, getByText } = await renderMulti();
    const box = container.querySelector("#patPhotoBox-0")!;
    expect(box.className).toContain("hidden");
    expect(container.querySelector('input[name="patPhoto"]')).not.toBeNull();
    fireEvent.click(getByText("+ Фото"));
    expect(box.className).not.toContain("hidden");
  });

  it("B4: «м² здесь (авто)» у строки с авто-узором — посчитано, с запятой; ✓ когда всё разложено", async () => {
    const { container } = await renderMulti();
    type(container.querySelector("#locPattern-0")!, "0");
    type(container.querySelector("#locSlabsHere-0")!, "12");
    const area = container.querySelector<HTMLInputElement>("#locAreaHereM2-0")!;
    expect(area.value).toBe("53,76");
    expect(container.textContent).toContain("✓");
  });

  it("B7: ошибка в узоре 2 → «Узор 2: …» в баннере, фокус на поле узора 2", async () => {
    const { container, getByText, findByText } = await renderMulti();
    fireEvent.click(getByText("+ Ещё узор"));
    // Узор 2 без плит; локация ссылается на него — её «сколько плит» молчит.
    type(container.querySelector("#locBlock-0")!, "A");
    type(container.querySelector("#locPattern-0")!, "1");
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    await act(async () => {
      fireEvent.submit(container.querySelector("form")!);
    });
    const line = await findByText(/^Узор 2: /);
    expect(line.textContent).toMatch(/^Узор 2: /);
    expect(container.textContent).not.toContain("Укажите, сколько плит лежит здесь");
    const slabs1 = container.querySelector<HTMLInputElement>("#patSlabs-1")!;
    expect(slabs1.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(slabs1));
    expect(scrolled).toContain(slabs1);
  });
});
