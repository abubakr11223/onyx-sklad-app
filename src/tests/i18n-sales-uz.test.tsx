// @vitest-environment jsdom
//
// W3-3 i18n — «Продажа», «Бронь», «Образцы» на узбекском: клиентские формы
// в <LocaleProvider locale="uz">, сообщения lib-хелперов с locale="uz".
// Без провайдера / без locale — прежний русский (существующие тесты).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/app/prodazha/actions", () => ({
  submitSale: vi.fn(),
  returnSalePartialAction: vi.fn(),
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
vi.mock("@/app/bron/actions", () => ({ createReservation: vi.fn() }));

vi.mock("@/components/stone-picker/api", async () =>
  (await import("./helpers/stone-picker-mock")).pickerApiMock(),
);

import { LocaleProvider } from "@/lib/i18n/client";
import { mockType, mockUnit, setPickerData } from "./helpers/stone-picker-mock";
import SaleForm, { type StoneTypeGroup } from "@/app/prodazha/SaleForm";
import ReturnSaleForm from "@/app/prodazha/ReturnSaleForm";
import ReserveForm, { type StoneGroup } from "@/app/bron/ReserveForm";
import SellSampleForm from "@/app/obraztsy/SellSampleForm";
import { validateSellSampleFields } from "@/app/obraztsy/sell-sample-state";
import { canReserveVolume } from "@/lib/reservations";
import { resolveReturnQty, formatReturnQty } from "@/lib/sale-returns";
import { checkSampleVolumeAgainstFree } from "@/lib/samples";

afterEach(cleanup);

const CYR = /[А-Яа-яЁё]/;

const SALE_STONES: StoneTypeGroup[] = [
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

describe("SaleForm — uz", () => {
  it("шаги 1–2: заголовки и кнопка на узбекском, имя камня как есть", async () => {
    setPickerData({ types: [mockType("st-1", "Оникс Белый")] });
    render(
      <LocaleProvider locale="uz">
        <SaleForm stoneTypes={SALE_STONES} />
      </LocaleProvider>,
    );
    // F2-B: iOS-флоу — шаги без номеров («Tosh turi», «Nima sotamiz»).
    // Шаг 1 — единый выбор камня: поиск и список видов на узбекском.
    expect(screen.getByPlaceholderText("Nomi, jinsi, rangi yoki ONX kodi")).toBeTruthy();
    expect(await screen.findByText("Tosh turlari")).toBeTruthy();
    fireEvent.click(await screen.findByRole("option", { name: /Оникс Белый/ }));
    expect(await screen.findByRole("heading", { name: "Nima sotamiz" })).toBeTruthy();
    expect(screen.getAllByText("Tosh turi").length).toBeGreaterThan(0);
    expect(screen.getByText("Оникс Белый")).toBeTruthy();
    expect(screen.getByText("Plitalar")).toBeTruthy();
  });

  it("шаг 3 (preselect плиты): клиент и оплата на узбекском", () => {
    render(
      <LocaleProvider locale="uz">
        <SaleForm
          stoneTypes={SALE_STONES}
          initialPick={{
            stoneTypeId: "st-1",
            mode: "SLAB",
            unitId: "s-1",
            title: "Оникс Белый — Плита №1",
            subtitle: "280×160×2 см",
          }}
        />
      </LocaleProvider>,
    );
    expect(screen.getByText("3. Mijoz va to‘lov")).toBeTruthy();
    expect(screen.getByPlaceholderText("Mijoz ismi yoki telefoni")).toBeTruthy();
    expect(screen.getByText("+ Yangi mijoz")).toBeTruthy();
  });

  it("без провайдера — русский (прежний вид)", () => {
    render(<SaleForm stoneTypes={SALE_STONES} />);
    expect(screen.queryByText("Tosh turi")).toBeNull();
  });
});

describe("ReturnSaleForm — uz", () => {
  it("кнопка раскрытия и поля без кириллицы (кроме данных)", () => {
    const { container } = render(
      <LocaleProvider locale="uz">
        <ReturnSaleForm
          saleId="sale-1"
          title="Оникс Белый"
          soldSlabs={3}
          soldAreaM2={12}
          remSlabs={3}
          remAreaM2={12}
          priceCents={150000}
          returnedCents={0}
          currency="UZS"
        />
      </LocaleProvider>,
    );
    const text = (container.textContent ?? "").replace("Оникс Белый", "");
    expect(text).not.toMatch(CYR);
  });
});

const BRON_STONES: StoneGroup[] = [
  {
    id: "st-1",
    name: "Оникс Белый",
    rockType: "оникс",
    slabs: [{ value: "SLAB:s-1", label: "Плита №1" }],
    pieces: [],
    batches: [],
  },
];

describe("ReserveForm (/bron) — uz", () => {
  it("подписи формы и кнопка на узбекском", () => {
    render(
      <LocaleProvider locale="uz">
        <ReserveForm stones={BRON_STONES} defaultDays={7} />
      </LocaleProvider>,
    );
    expect(screen.getByText("Muddat, kun")).toBeTruthy();
    expect(screen.getByPlaceholderText("Mijoz ismi yoki telefoni")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bron qilish" })).toBeTruthy();
  });
});

describe("SellSampleForm (/obraztsy) — uz", () => {
  it("заголовок, поля и кнопка на узбекском", () => {
    render(
      <LocaleProvider locale="uz">
        <SellSampleForm sampleId="samp-1" />
      </LocaleProvider>,
    );
    expect(screen.getByText("Sotuvni rasmiylashtirish")).toBeTruthy();
    expect(screen.getByText("Valyuta")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sotish" })).toBeTruthy();
  });
});

describe("lib-сообщения с locale=uz", () => {
  it("validateSellSampleFields: ошибки на узбекском, ru по умолчанию", () => {
    const uz = validateSellSampleFields({ price: "", currency: "", paymentMethod: "" }, "uz");
    const ru = validateSellSampleFields({ price: "", currency: "", paymentMethod: "" });
    expect(uz.ok).toBe(false);
    expect(ru.ok).toBe(false);
    if (!uz.ok && !ru.ok) {
      for (const msg of Object.values(uz.errors)) expect(msg).not.toMatch(CYR);
      expect(Object.values(ru.errors).some((m) => CYR.test(m))).toBe(true);
    }
  });

  it("canReserveVolume: нехватка — узбекский текст", () => {
    const r = canReserveVolume(
      { slabsFree: 2, areaFreeM2: null, reservedSlabs: 0, reservedAreaM2: 0 },
      5,
      null,
      "uz",
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).not.toMatch(CYR);
      expect(r.reason).toContain("plita");
    }
  });

  it("resolveReturnQty / formatReturnQty: узбекский", () => {
    const r = resolveReturnQty({
      soldSlabs: 3,
      soldAreaM2: null,
      returnedSlabs: 3,
      returnedAreaM2: 0,
      reqSlabs: null,
      reqAreaM2: null,
      locale: "uz",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).not.toMatch(CYR);
    expect(formatReturnQty(2, 8, "uz")).not.toMatch(CYR);
  });

  it("checkSampleVolumeAgainstFree: «Namuna uchun …»", () => {
    const r = checkSampleVolumeAgainstFree({
      freeSlabs: 1,
      freeAreaM2: null,
      holdSlabs: 0,
      holdAreaM2: 0,
      qtySlabs: 4,
      qtyAreaM2: null,
      locale: "uz",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/^Namuna uchun partiyada buncha yo‘q/);
  });
});
