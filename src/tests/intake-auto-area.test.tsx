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
    expect(autoAreaM2Text("280", "16,5", "4")).toBe("");
  });
  it("L×W×N в м², запятая, до 3 знаков", () => {
    expect(autoAreaM2Text("280", "160", "40")).toBe("179,2");
    expect(autoAreaM2Text("300", "200", "10")).toBe("60");
    expect(autoAreaM2Text("123", "77", "3")).toBe("2,841");
  });
});

describe("IntakeForm — ТЗ №22 авто-площадь", () => {
  it("размер стоит до количества", async () => {
    const { container } = renderForm();
    await flush();
    const ids = [...container.querySelectorAll("input")].map((i) => i.id);
    expect(ids.indexOf("lengthMm")).toBeLessThan(ids.indexOf("slabsTotal"));
  });

  it("площадь не появляется по одному «Плит» — только после длины и ширины", async () => {
    const { container } = renderForm();
    await flush();
    const area = container.querySelector<HTMLInputElement>("#areaTotalM2")!;
    type(container.querySelector("#slabsTotal")!, "40");
    expect(area.value).toBe("");
    type(container.querySelector("#lengthMm")!, "280");
    expect(area.value).toBe("");
    type(container.querySelector("#widthMm")!, "160");
    expect(area.value).toBe("179,2");
    // Плиты поменяли — площадь пересчиталась.
    type(container.querySelector("#slabsTotal")!, "10");
    expect(area.value).toBe("44,8");
  });

  it("ручная правка не затирается; «Пересчитать» возвращает расчёт", async () => {
    const { container, getByText } = renderForm();
    await flush();
    const area = container.querySelector<HTMLInputElement>("#areaTotalM2")!;
    type(container.querySelector("#lengthMm")!, "280");
    type(container.querySelector("#widthMm")!, "160");
    type(container.querySelector("#slabsTotal")!, "40");
    type(area, "175");
    expect(area.value).toBe("175");
    type(container.querySelector("#slabsTotal")!, "41");
    expect(area.value).toBe("175");
    fireEvent.click(getByText("Пересчитать"));
    expect(area.value).toBe("183,68");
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

  it("узор: м² считаются после длины, ширины и плит; ручная правка держится", async () => {
    const { container, getByText } = renderForm();
    await flush();
    fireEvent.click(container.querySelector('input[type="checkbox"]')!);
    const patArea = container.querySelector<HTMLInputElement>("#patArea-0")!;
    type(container.querySelector("#patSlabs-0")!, "3");
    expect(patArea.value).toBe("");
    type(container.querySelector("#patLength-0")!, "280");
    type(container.querySelector("#patWidth-0")!, "160");
    expect(patArea.value).toBe("13,44");
    expect(container.querySelector<HTMLInputElement>("#areaTotalM2")!.value).toBe("13,44");
    type(patArea, "13");
    type(container.querySelector("#patSlabs-0")!, "4");
    expect(patArea.value).toBe("13");
    fireEvent.click(getByText("Пересчитать"));
    expect(patArea.value).toBe("17,92");
  });
});
