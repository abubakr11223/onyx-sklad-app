// @vitest-environment jsdom
//
// ТЗ №22 — правка партии: «Авто» пересчитывается при смене плит/размера,
// «Вручную» остаётся с подсказкой «Пересчитать».

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import BatchEditForm, { type EditBatchProps } from "@/app/priemka/BatchEditForm";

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

describe("BatchEditForm — ТЗ №22", () => {
  it("авто-площадь пересчитывается при смене плит", () => {
    const { container } = render(<BatchEditForm {...props()} />);
    const area = container.querySelector<HTMLInputElement>("#areaTotalM2")!;
    expect(area.value).toBe("179,20");
    type(container.querySelector("#slabsTotal")!, "50");
    expect(area.value).toBe("224,00");
    expect(container.querySelector<HTMLInputElement>('input[name="areaManual"]')!.value).toBe("0");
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
    expect(area.value).toBe("224,00");
  });

  it("без права на количество площадь не пересчитывается", () => {
    const { container } = render(
      <BatchEditForm {...props({ canEditQuantity: false })} />,
    );
    type(container.querySelector("#widthMm")!, "100");
    expect(container.querySelector<HTMLInputElement>("#areaTotalM2")!.value).toBe("179,2");
  });
});
