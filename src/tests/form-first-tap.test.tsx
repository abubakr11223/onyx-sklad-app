// @vitest-environment jsdom
//
// U1-C — «каждая кнопка срабатывает с первого тапа».
//
// 1) React 19 <form action> после ЛЮБОГО вызова экшена (и отказа тоже)
//    сбрасывает форму в DOM: управляемый <select> показывает первый пункт,
//    хотя в состоянии — выбранная партия. Менеджер видел «Плита №1», а поля
//    объёма — от партии. Формы брони и продажи образца отправляются через
//    onSubmit + startTransition (паттерн BreakForm/IntakeForm) — выбор цел.
// 2) Главная кнопка брони не бывает «молча» серой: тап без данных — сообщение
//    у первого пустого поля и фокус на нём, экшен не вызывается.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import ReserveForm, { type StoneGroup } from "@/app/bron/ReserveForm";
import SellSampleForm from "@/app/obraztsy/SellSampleForm";
import type { ReserveFormState } from "@/app/bron/actions";

const createReservation = vi.fn();
vi.mock("@/app/bron/actions", () => ({
  createReservation: (...args: unknown[]) => createReservation(...args),
}));
const sellSampleAction = vi.fn();
vi.mock("@/app/obraztsy/actions", () => ({
  sellSampleAction: (...args: unknown[]) => sellSampleAction(...args),
}));
const CLIENT = { id: "c-1", name: "Иван Петров", phone: "+998901234567", type: "B2C" as const };
vi.mock("@/app/prodazha/client-actions", () => ({
  searchClientsForSale: async () => ({ ok: true, clients: [CLIENT] }),
  createClientForSale: async () => ({ ok: true, client: CLIENT }),
}));

const STONES: StoneGroup[] = [
  {
    id: "st-1",
    name: "Оникс Белый",
    rockType: "оникс",
    slabs: [{ value: "SLAB:s-1", label: "Плита №1" }],
    pieces: [],
    batches: [
      { value: "BATCH:b-1", label: "Партия 01.07", freeSlabs: 12, freeAreaM2: 60 },
    ],
  },
  {
    id: "st-2",
    name: "Мрамор Серый",
    rockType: "мрамор",
    slabs: [{ value: "SLAB:s-2", label: "Плита №7" }],
    pieces: [],
    batches: [],
  },
];

async function pickClient() {
  fireEvent.change(screen.getByPlaceholderText(/имя или телефон клиента/i), {
    target: { value: "Иван" },
  });
  const hit = await screen.findByRole("button", { name: /Иван Петров/ }, { timeout: 2000 });
  fireEvent.click(hit);
}

const tapReserve = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /забронировать/i }));
  });
};

beforeEach(() => {
  createReservation.mockReset();
  sellSampleAction.mockReset();
});
afterEach(() => cleanup());

describe("ReserveForm — отказ сервера не меняет выбранное", () => {
  it("партия, вид камня и клиент остаются ровно теми, что выбраны", async () => {
    createReservation.mockResolvedValue({
      errors: { form: "Не хватает свободного объёма", qtySlabs: "Не хватает свободного объёма" },
      alternatives: [],
    } satisfies ReserveFormState);

    render(<ReserveForm stones={STONES} defaultDays={7} />);
    fireEvent.change(screen.getByLabelText(/вид камня/i), { target: { value: "st-1" } });
    fireEvent.change(screen.getByLabelText(/что бронируем/i), { target: { value: "BATCH:b-1" } });
    await pickClient();
    fireEvent.change(screen.getByLabelText(/сколько плит/i), { target: { value: "40" } });

    await tapReserve();
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Не хватает свободного объёма"),
    );

    const stone = screen.getByLabelText(/вид камня/i) as HTMLSelectElement;
    const target = screen.getByLabelText(/что бронируем/i) as HTMLSelectElement;
    // DOM (что видит менеджер) = состояние, а не первый пункт списка.
    expect(stone.value).toBe("st-1");
    expect(target.value).toBe("BATCH:b-1");
    expect(target.options[target.selectedIndex].text).toBe("Партия 01.07");
    expect(screen.getByDisplayValue("40")).toBeTruthy();
    expect(screen.getByText("Иван Петров")).toBeTruthy();

    // Повторная отправка уходит с той же партией, а не с «Плита №1».
    await tapReserve();
    await waitFor(() => expect(createReservation).toHaveBeenCalledTimes(2));
    const fd = createReservation.mock.calls[1][1] as FormData;
    expect(fd.get("target")).toBe("BATCH:b-1");
    expect(fd.get("qtySlabs")).toBe("40");
  });
});

describe("ReserveForm — «Забронировать» никогда не серая молча", () => {
  it("кнопка активна на пустой форме", () => {
    render(<ReserveForm stones={STONES} defaultDays={7} />);
    const btn = screen.getByRole("button", { name: /забронировать/i }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
  });

  it("пустая форма → сообщение у вида камня, фокус на нём, экшен не зовётся", async () => {
    render(<ReserveForm stones={STONES} defaultDays={7} />);
    await tapReserve();
    await waitFor(() =>
      expect(document.activeElement?.id).toBe("bron-stone"),
    );
    expect(screen.getByText("Выберите вид камня")).toBeTruthy();
    expect(createReservation).not.toHaveBeenCalled();
  });

  it("партия без количества → сообщение у «Сколько плит», фокус там", async () => {
    render(<ReserveForm stones={STONES} defaultDays={7} />);
    fireEvent.change(screen.getByLabelText(/вид камня/i), { target: { value: "st-1" } });
    fireEvent.change(screen.getByLabelText(/что бронируем/i), { target: { value: "BATCH:b-1" } });
    await pickClient();
    await tapReserve();
    await waitFor(() => expect(document.activeElement?.id).toBe("bron-qty-slabs"));
    expect(screen.getByText("Укажите, сколько плит бронируете")).toBeTruthy();
    expect(createReservation).not.toHaveBeenCalled();
  });

  it("нет клиента → сообщение у поиска клиента, фокус там", async () => {
    render(<ReserveForm stones={STONES} defaultDays={7} />);
    fireEvent.change(screen.getByLabelText(/вид камня/i), { target: { value: "st-1" } });
    fireEvent.change(screen.getByLabelText(/что бронируем/i), { target: { value: "SLAB:s-1" } });
    await tapReserve();
    await waitFor(() => expect(document.activeElement?.id).toBe("bron-client-search"));
    expect(
      screen.getByText("Выберите клиента из справочника — анонимных броней не бывает"),
    ).toBeTruthy();
    expect(createReservation).not.toHaveBeenCalled();
  });
});

describe("SellSampleForm — отказ сервера не меняет валюту и способ оплаты", () => {
  it("USD + Карта остаются на экране и уходят повторно", async () => {
    sellSampleAction.mockResolvedValue({
      errors: { price: "Укажите цену" },
      conflict: null,
    });
    render(<SellSampleForm sampleId="smp-1" />);
    const cur = screen.getByLabelText(/валюта/i) as HTMLSelectElement;
    const pay = screen.getByLabelText(/оплата/i) as HTMLSelectElement;
    fireEvent.change(cur, { target: { value: "USD" } });
    fireEvent.change(pay, { target: { value: "CARD" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^продать$/i }));
    });
    await waitFor(() => expect(screen.getByText("Укажите цену")).toBeTruthy());

    expect((screen.getByLabelText(/валюта/i) as HTMLSelectElement).value).toBe("USD");
    expect((screen.getByLabelText(/оплата/i) as HTMLSelectElement).value).toBe("CARD");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^продать$/i }));
    });
    await waitFor(() => expect(sellSampleAction).toHaveBeenCalledTimes(2));
    const fd = sellSampleAction.mock.calls[1][1] as FormData;
    expect(fd.get("currency")).toBe("USD");
    expect(fd.get("paymentMethod")).toBe("CARD");
  });
});
