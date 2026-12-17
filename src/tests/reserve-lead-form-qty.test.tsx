// @vitest-environment jsdom
//
// Правка №32 — бронь по заявке партнёра: плиты ⇄ м², м² → плиты всегда вверх.

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/app/zayavki/bron/actions", () => ({
  reserveLeadAction: vi.fn(async () => ({ error: null, occupied: false })),
}));

import ReserveLeadForm, { type ReserveLeadTexts } from "@/app/zayavki/bron/[id]/ReserveLeadForm";

const T: ReserveLeadTexts = {
  unit: "Что бронируем",
  free: "Свободно",
  client: "Клиент",
  days: "Срок",
  daysPh: "3",
  qtySlabs: "Плит",
  qtyArea: "м²",
  submit: "Поставить бронь",
};

const OPTIONS = [
  { value: "BATCH:b-1", label: "Партия 1", free: "20 пл.", freeSlabs: 20, unitAreaM2: 3.09 },
  { value: "BATCH:b-2", label: "Партия 2", free: "20 пл.", freeSlabs: 20, unitAreaM2: 5 },
];

function renderForm(initial: { qtySlabs: string; qtyAreaM2: string }) {
  return render(
    <ReserveLeadForm
      leadId="l-1"
      unitTarget={null}
      options={OPTIONS}
      initial={{ target: "BATCH:b-1", customerName: "Иван", ...initial }}
      t={T}
    />,
  );
}

const slabs = () => screen.getByLabelText("Плит") as HTMLInputElement;
const area = () => screen.getByLabelText("м²") as HTMLInputElement;

afterEach(cleanup);

describe("ReserveLeadForm — плиты ⇄ м²", () => {
  it("заявка только в м² → плиты сразу, вверх (51 м² / 3,09 → 17)", () => {
    renderForm({ qtySlabs: "", qtyAreaM2: "51" });
    expect(slabs().value).toBe("17");
    expect(area().value).toBe("51");
  });

  it("ввод м² пересчитывает плиты вверх, ввод плит — м²", () => {
    renderForm({ qtySlabs: "", qtyAreaM2: "" });
    fireEvent.change(area(), { target: { value: "10" } });
    expect(slabs().value).toBe("4");
    fireEvent.change(slabs(), { target: { value: "5" } });
    expect(area().value).toBe("15,45");
    // м², посчитанные по плитам, на сервер не уходят (сервер считает сам).
    expect(area().getAttribute("name")).toBeNull();
  });

  it("смена партии — вычисленное поле по её плите", () => {
    renderForm({ qtySlabs: "", qtyAreaM2: "" });
    fireEvent.change(area(), { target: { value: "51" } });
    expect(slabs().value).toBe("17");
    fireEvent.click(screen.getByRole("radio", { name: /Партия 2/ }));
    expect(slabs().value).toBe("11");
    expect(area().getAttribute("name")).toBe("qtyAreaM2");
  });

  it("заявка с плитами и м² — значения не трогаем", () => {
    renderForm({ qtySlabs: "3", qtyAreaM2: "10" });
    expect(slabs().value).toBe("3");
    expect(area().value).toBe("10");
  });
});
