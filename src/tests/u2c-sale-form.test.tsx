// @vitest-environment jsdom
//
// U2-C — форма продажи без галочки «Выдать как образец»; выдача образца —
// тот же пошаговый флоу с kind="sample" (экран /obraztsy/vydat).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/app/prodazha/actions", () => ({
  submitSale: vi.fn(),
  returnSalePartialAction: vi.fn(),
  returnSalePartialState: vi.fn(),
}));
vi.mock("@/app/prodazha/client-actions", () => ({
  searchClientsForSale: async () => ({ ok: true, clients: [] }),
  createClientForSale: vi.fn(),
  listSitesForClient: async () => ({ ok: true, sites: [] }),
  createSiteForSale: vi.fn(),
}));
vi.mock("@/app/obraztsy/actions", () => ({
  issueSampleAction: vi.fn(),
  sellSampleAction: vi.fn(),
}));

vi.mock("@/components/stone-picker/api", async () =>
  (await import("./helpers/stone-picker-mock")).pickerApiMock(),
);

import SaleForm, { type StoneTypeGroup } from "@/app/prodazha/SaleForm";
import { mockType, setPickerData } from "./helpers/stone-picker-mock";

afterEach(cleanup);

const STONES: StoneTypeGroup[] = [
  {
    id: "st-1",
    name: "Оникс Белый",
    rockType: "оникс",
    slabs: [
      {
        id: "s-1",
        label: "Плита №1",
        status: "AVAILABLE",
        needsCheck: false,
        detail: "280×160×2 см",
        place: "Блок A1",
        reservedBy: null,
      },
    ],
    pieces: [],
    batches: [],
  },
];

const PICK = {
  stoneTypeId: "st-1",
  mode: "SLAB" as const,
  unitId: "s-1",
  title: "Оникс Белый — Плита №1",
  subtitle: "280×160×2 см",
};

describe("SaleForm — продажа", () => {
  it("шаг 3: клиент и оплата, галочки «как образец» нет, поиск клиента без кнопки «Найти»", () => {
    render(<SaleForm stoneTypes={STONES} initialPick={PICK} />);
    expect(screen.getByText("3. Клиент и оплата")).toBeTruthy();
    expect(screen.queryByText(/как образец/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Найти" })).toBeNull();
    expect(screen.getByPlaceholderText("Имя или телефон клиента")).toBeTruthy();
  });
});

describe("SaleForm kind=sample — выдача образца", () => {
  it("шаг 2: «Что выдаём», без «Вся партия»", async () => {
    // Шаг 1 — единый выбор камня (StonePicker): вид приходит с сервера.
    setPickerData({ types: [mockType("st-1", "Оникс Белый")] });
    render(<SaleForm kind="sample" stoneTypes={STONES} />);
    fireEvent.click(await screen.findByRole("option", { name: /Оникс Белый/ }));
    // F2-B: iOS-флоу — шаг без номера, камень отдельной строкой.
    expect(await screen.findByRole("heading", { name: "Что выдаём" })).toBeTruthy();
    expect(screen.getByText("Оникс Белый")).toBeTruthy();
  });

  it("шаг 3: клиент и срок возврата, без оплаты", () => {
    const { container } = render(
      <SaleForm kind="sample" stoneTypes={STONES} initialPick={PICK} />,
    );
    expect(screen.getByText("3. Клиент и срок возврата")).toBeTruthy();
    expect(container.querySelector("#f-sample-due")).not.toBeNull();
    expect(container.querySelector("#f-price")).toBeNull();
    expect(container.querySelector("#f-pay-amount-0")).toBeNull();
  });
});
