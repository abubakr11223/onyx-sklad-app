// @vitest-environment jsdom
//
// U2-A — приёмка и правка партии:
//  • ответ сервера с ошибкой НЕ сбрасывает выбранные селекты (форма уходит
//    через onSubmit + startTransition, а не <form action> — тот после экшена
//    сбрасывал форму, и контролируемые селекты показывали пустое значение);
//  • «Дата, поставщик, фото» — одна свёрнутая строка с датой; раскрывается
//    сама, если в черновике есть поставщик.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import BatchEditForm, { type EditBatchProps } from "@/app/priemka/BatchEditForm";
import IntakeForm from "@/app/priemka/IntakeForm";

const M = vi.hoisted(() => ({
  submitBatchEdit: vi.fn(async () => ({ errors: { slabsTotal: "Ошибка сервера" } })),
  submitIntake: vi.fn(async () => ({ errors: {} })),
}));

vi.mock("@/app/priemka/edit-actions", () => ({ submitBatchEdit: M.submitBatchEdit }));
vi.mock("@/app/priemka/actions", () => ({ submitIntake: M.submitIntake }));

const DRAFT_KEY = "onyx-intake-draft-v1";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const uniform = (): EditBatchProps => ({
  batchId: "b1",
  stoneName: "Calacatta Gold",
  batchPhotos: [],
  canEditQuantity: true,
  hasMovements: false,
  minSlabsHint: 0,
  freeSlabs: 10,
  freeArea: 44.8,
  reservedSlabs: 0,
  reservedArea: 0,
  slabsTotal: 10,
  areaTotalM2: 44.8,
  areaManual: false,
  slabsSoldDirect: 0,
  areaSoldDirectM2: 0,
  lengthMm: 280,
  widthMm: 160,
  thicknessMm: 2,
  supplierNote: null,
  arrivedAtIso: "2026-12-01",
  patterns: [],
  locations: [
    { id: "l1", block: "A", landmark: "1", slabsHere: 10, areaHereM2: 44.8, batchPatternId: null },
  ],
  blocks: [
    { letter: "A", landmarks: ["1", "2"] },
    { letter: "B", landmarks: ["1", "3"] },
  ],
});

describe("U2-A — BatchEditForm: ошибка сервера не стирает селекты", () => {
  it("выбрали блок B / ориентир 3 → ответ с ошибкой → B / 3 на месте", async () => {
    const { container, findAllByText } = render(<BatchEditForm {...uniform()} />);
    const block = container.querySelector<HTMLSelectElement>("#locBlock-0")!;
    fireEvent.change(block, { target: { value: "B" } });
    const lm = container.querySelector<HTMLSelectElement>("#locLandmark-0")!;
    fireEvent.change(lm, { target: { value: "3" } });
    fireEvent.submit(container.querySelector("form")!);
    await flush();
    expect(M.submitBatchEdit).toHaveBeenCalledTimes(1);
    expect((await findAllByText("Ошибка сервера")).length).toBeGreaterThan(0);
    expect(container.querySelector<HTMLSelectElement>("#locBlock-0")!.value).toBe("B");
    expect(container.querySelector<HTMLSelectElement>("#locLandmark-0")!.value).toBe("3");
  });
});

describe("U2-A — IntakeForm: строка «Дата, поставщик, фото»", () => {
  const renderForm = () =>
    render(
      <IntakeForm
        stoneTypes={[{ id: "st1", name: "Травертин", rockType: "травертин" }]}
        defaultDate="2026-11-30"
      />,
    );

  it("свёрнута по умолчанию, показывает дату; тап раскрывает", async () => {
    const { container, getByText } = renderForm();
    await flush();
    const toggle = container.querySelector<HTMLButtonElement>("#intakeDetailsToggle")!;
    const details = container.querySelector<HTMLElement>("#intakeDetails")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(details.className).toContain("hidden");
    getByText("Дата, поставщик, фото");
    getByText("30.11.2026");
    // Поля в DOM и при свёрнутой строке — дата уходит с формой.
    expect(container.querySelector<HTMLInputElement>("#arrivedAt")!.value).toBe("2026-11-30");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(details.className).not.toContain("hidden");
  });

  it("черновик с поставщиком → строка раскрыта сама", async () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ values: { stoneTypeId: "st1", supplierNote: "TR-118" } }),
    );
    const { container } = renderForm();
    await flush();
    expect(
      container.querySelector("#intakeDetailsToggle")!.getAttribute("aria-expanded"),
    ).toBe("true");
    expect(container.querySelector<HTMLInputElement>("#supplierNote")!.value).toBe("TR-118");
  });

  it("пустая форма → «Принять партию» не молчит: ошибка у первого поля, экшен не вызван", async () => {
    const { container, getByRole } = renderForm();
    await flush();
    fireEvent.click(getByRole("button", { name: /Принять партию/ }));
    await flush();
    expect(M.submitIntake).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-invalid="true"]')).not.toBeNull();
  });
});
