// @vitest-environment jsdom
//
// ТЗ №22 — приёмка: площадь считается САМА (длина × ширина × плит), но только
// когда все три заполнены; ручная правка побеждает до «Пересчитать».

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import IntakeForm from "@/app/priemka/IntakeForm";
import { autoAreaM2Text } from "@/lib/dimensions";

vi.mock("@/app/priemka/actions", () => ({
  submitIntake: vi.fn(async () => ({ errors: {} })),
}));

const DRAFT_KEY = "onyx-intake-draft-v1";

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const renderForm = () =>
  render(
    <IntakeForm
      stoneTypes={[{ id: "st1", name: "Травертин", rockType: "травертин" }]}
      defaultDate="2026-11-30"
    />,
  );

const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } });

describe("autoAreaM2Text", () => {
  it("пусто, пока не введены все три", () => {
    expect(autoAreaM2Text("", "", "40")).toBe("");
    expect(autoAreaM2Text("280", "", "40")).toBe("");
    expect(autoAreaM2Text("280", "160", "")).toBe("");
    expect(autoAreaM2Text("280", "160", "0")).toBe("");
    expect(autoAreaM2Text(undefined, "160", "4")).toBe("");
  });
  it("плит × L × W / 10 000, 2 знака, запятая; точка и запятая равны", () => {
    expect(autoAreaM2Text("280", "160", "40")).toBe("179,20");
    expect(autoAreaM2Text("280", "160", "50")).toBe("224,00");
    expect(autoAreaM2Text("123", "77", "3")).toBe("2,84");
    expect(autoAreaM2Text("280,5", "100", "1")).toBe(autoAreaM2Text("280.5", "100", "1"));
  });
});

describe("IntakeForm — ТЗ №22 авто-площадь", () => {
  it("размер стоит до количества", async () => {
    const { container } = renderForm();
    await flush();
    const ids = [...container.querySelectorAll("input")].map((i) => i.id);
    expect(ids.indexOf("lengthMm")).toBeLessThan(ids.indexOf("slabsTotal"));
  });

  it("чек-лист A: 40 → 179,20; 50 → 224,00; без размера — без подсказки", async () => {
    const { container, getByText, queryByText } = renderForm();
    await flush();
    const area = container.querySelector<HTMLInputElement>("#areaTotalM2")!;
    expect(area.placeholder).toBe("авто");
    type(container.querySelector("#slabsTotal")!, "40");
    expect(area.value).toBe("");
    expect(queryByText("Площадь посчитается из размера")).toBeNull();
    type(container.querySelector("#lengthMm")!, "280");
    expect(area.value).toBe("");
    type(container.querySelector("#widthMm")!, "160");
    // W7-A B1 — поле пустое (= авто), расчёт — подсказкой в нём.
    expect(area.value).toBe("");
    expect(area.placeholder).toBe("179,20");
    getByText("Посчитано: 40 × 280 × 160 см = 179,20 м²");
    expect(queryByText(/можно поправить вручную/)).toBeNull();
    type(container.querySelector("#slabsTotal")!, "50");
    expect(area.value).toBe("");
    expect(area.placeholder).toBe("224,00");
    expect(container.querySelector<HTMLInputElement>('input[name="areaManual"]')!.value).toBe("0");
  });

  it("ручная правка держится; «Пересчитать» и очистка возвращают авто", async () => {
    const { container, getByText } = renderForm();
    await flush();
    const area = container.querySelector<HTMLInputElement>("#areaTotalM2")!;
    type(container.querySelector("#lengthMm")!, "280");
    type(container.querySelector("#widthMm")!, "160");
    type(container.querySelector("#slabsTotal")!, "50");
    type(area, "175");
    getByText(/Изменено вручную\. По размерам выходит 224,00 м²/);
    expect(container.querySelector<HTMLInputElement>('input[name="areaManual"]')!.value).toBe("1");
    type(container.querySelector("#widthMm")!, "150");
    expect(area.value).toBe("175");
    getByText(/По размерам выходит 210,00 м²/);
    fireEvent.click(getByText("Пересчитать"));
    expect(area.value).toBe("");
    expect(area.placeholder).toBe("210,00");
    // W7-A B1 — стёрли поле: остаётся пустым (= авто), не прыгает обратно в
    // расчёт; набранное потом — ровно то, что набрали.
    type(area, "100");
    type(area, "");
    expect(area.value).toBe("");
    expect(container.querySelector<HTMLInputElement>('input[name="areaManual"]')!.value).toBe("0");
    type(area, "52,75");
    expect(area.value).toBe("52,75");
  });

  it("старый черновик с введённой площадью остаётся ручным", async () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        values: {
          stoneTypeId: "st1",
          slabsTotal: "40",
          areaTotalM2: "170",
          lengthMm: "280",
          widthMm: "160",
        },
      }),
    );
    const { container } = renderForm();
    await flush();
    expect(container.querySelector<HTMLInputElement>("#areaTotalM2")!.value).toBe("170");
  });

  it("узоры: описание/толщина/м² без звёздочки; м² по строкам независимо; итог с ручными", async () => {
    const { container, getByText } = renderForm();
    await flush();
    fireEvent.click(container.querySelector('input[type="checkbox"]')!);
    for (const id of ["patDescription-0", "patThickness-0", "patArea-0"]) {
      const label = container.querySelector(`label[for="${id}"]`)!;
      expect(label.querySelector(".text-carnelian")).toBeNull();
    }
    const patArea = container.querySelector<HTMLInputElement>("#patArea-0")!;
    type(container.querySelector("#patSlabs-0")!, "3");
    expect(patArea.value).toBe("");
    type(container.querySelector("#patLength-0")!, "280");
    type(container.querySelector("#patWidth-0")!, "160");
    expect(patArea.value).toBe("");
    expect(patArea.placeholder).toBe("13,44");
    getByText("авто");
    fireEvent.click(getByText("+ Ещё узор"));
    const patArea1 = container.querySelector<HTMLInputElement>("#patArea-1")!;
    // W7-A — новый узор берёт размер предыдущего.
    expect(container.querySelector<HTMLInputElement>("#patLength-1")!.value).toBe("280");
    expect(container.querySelector<HTMLInputElement>("#patWidth-1")!.value).toBe("160");
    type(container.querySelector("#patSlabs-1")!, "2");
    type(container.querySelector("#patLength-1")!, "100");
    type(container.querySelector("#patWidth-1")!, "100");
    expect(patArea1.value).toBe("");
    expect(patArea1.placeholder).toBe("2,00");
    type(patArea, "13");
    type(container.querySelector("#patSlabs-0")!, "4");
    expect(patArea.value).toBe("13");
    expect(patArea1.placeholder).toBe("2,00");
    expect(container.querySelector<HTMLInputElement>("#areaTotalM2")!.value).toBe("15,00");
    getByText("Всего: 6 пл. · 15,00 м²");
    fireEvent.click(getByText("пересчитать"));
    expect(patArea.value).toBe("");
    expect(patArea.placeholder).toBe("17,92");
  });
});
