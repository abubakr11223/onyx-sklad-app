// @vitest-environment jsdom
//
// W10-A — форма правки партии:
//  • счётчик «Разложено X из Y (остаток)» — с остатком после продажи;
//  • «м² (продано 8,96)» — с запятой;
//  • у партии с узорами нет пустого общего блока «Размер плиты»;
//  • фото больше лимита запроса — отправка остановлена, понятный текст.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import BatchEditForm, {
  type EditBatchProps,
  type EditPattern,
} from "@/app/priemka/BatchEditForm";
import { LocaleProvider } from "@/lib/i18n/client";

vi.mock("@/app/priemka/edit-actions", () => ({
  submitBatchEdit: vi.fn(async () => ({ errors: {} })),
}));

afterEach(cleanup);

const pattern = (id: string, over: Partial<EditPattern> = {}): EditPattern => ({
  id,
  description: `W10 ${id}`,
  thicknessMm: 2,
  lengthMm: 280,
  widthMm: 160,
  slabsCount: 5,
  areaM2: 22.4,
  areaManual: false,
  slabsSold: 0,
  areaSoldM2: 0,
  photoId: null,
  removeBlockedText: null,
  ...over,
});

/** Партия с узорами после продажи 2 плит (8,96 м²) из p1. */
const multi = (over: Partial<EditBatchProps> = {}): EditBatchProps => ({
  batchId: "b1",
  stoneName: "Calacatta Gold",
  batchPhotos: [],
  canEditQuantity: false,
  hasMovements: true,
  minSlabsHint: 2,
  freeSlabs: 7,
  freeArea: 35.04,
  reservedSlabs: 0,
  reservedArea: 0,
  slabsTotal: 9,
  areaTotalM2: 44,
  areaManual: false,
  slabsSoldDirect: 2,
  areaSoldDirectM2: 8.96,
  lengthMm: null,
  widthMm: null,
  thicknessMm: null,
  supplierNote: null,
  arrivedAtIso: "2026-12-01",
  patterns: [
    pattern("p1", { slabsSold: 2, areaSoldM2: 8.96, goneSlabs: 2, goneArea: 8.96 }),
    pattern("p2", { lengthMm: 300, widthMm: 180, slabsCount: 4, areaM2: 21.6 }),
  ],
  locations: [
    { id: "l1", block: "A", landmark: "1", slabsHere: 3, areaHereM2: 13.44, batchPatternId: "p1" },
    { id: "l2", block: "A", landmark: "1", slabsHere: 4, areaHereM2: 21.6, batchPatternId: "p2" },
  ],
  blocks: [{ letter: "A", landmarks: ["1"] }],
  ...over,
});

/** Однородная партия: 10 плит 280×160, продано 3. */
const uniform = (over: Partial<EditBatchProps> = {}): EditBatchProps =>
  multi({
    slabsTotal: 10,
    areaTotalM2: 44.8,
    slabsSoldDirect: 3,
    areaSoldDirectM2: 13.44,
    goneSlabs: 3,
    goneArea: 13.44,
    lengthMm: 280,
    widthMm: 160,
    thicknessMm: 2,
    patterns: [],
    locations: [
      { id: "l1", block: "A", landmark: "1", slabsHere: 7, areaHereM2: 31.36, batchPatternId: null },
    ],
    ...over,
  });

describe("W10-A — счётчик раскладки с остатком", () => {
  it("однородная после продажи: «Разложено 7 из 7 плит (остаток) · 31,36 из 31,36 м²»", () => {
    const { getByText } = render(<BatchEditForm {...uniform()} />);
    const p = getByText(/Разложено 7 из 7 плит \(остаток\)/);
    expect(p.textContent).toBe("Разложено 7 из 7 плит (остаток) · 31,36 из 31,36 м²");
    expect(p.className).toContain("text-malachite");
  });

  it("поменяли «плит здесь» → счётчик расходится (янтарный)", () => {
    const { getByText, container } = render(<BatchEditForm {...uniform()} />);
    fireEvent.change(container.querySelector("#locSlabs-0")!, { target: { value: "5" } });
    const p = getByText(/Разложено 5 из 7 плит \(остаток\)/);
    expect(p.className).toContain("text-amber");
  });

  it("владелец увеличил итог до 12 → цель 12 − 3 = 9", () => {
    const { getByText, container } = render(<BatchEditForm {...uniform({ canEditQuantity: true })} />);
    fireEvent.change(container.querySelector("#slabsTotal")!, { target: { value: "12" } });
    expect(getByText(/Разложено 7 из 9 плит \(остаток\)/)).toBeTruthy();
  });

  it("узоры: остаток по каждому узору; расхождение — строкой по узору", () => {
    const { getByText, container, queryByText } = render(<BatchEditForm {...multi()} />);
    expect(getByText(/Разложено 7 из 7 плит \(остаток\)/)).toBeTruthy();
    expect(queryByText(/Узор 1 «W10 p1»/)).toBeNull();
    fireEvent.change(container.querySelector("#locSlabs-0")!, { target: { value: "5" } });
    expect(getByText("Узор 1 «W10 p1»: разложено 5 из 3 плит (остаток)")).toBeTruthy();
  });

  it("UZ: «Joylashtirildi 7 / 7 plita (qoldiq)»", () => {
    const { getByText } = render(
      <LocaleProvider locale="uz">
        <BatchEditForm {...uniform()} />
      </LocaleProvider>,
    );
    expect(getByText(/Joylashtirildi 7 \/ 7 plita \(qoldiq\)/)).toBeTruthy();
  });
});

describe("W10-A — подписи и блок размера", () => {
  it("«м² (продано 8,96)» — запятая, без хвостовых нулей у нуля", () => {
    const { getByText } = render(<BatchEditForm {...multi()} />);
    expect(getByText("м² (продано 8,96)")).toBeTruthy();
    expect(getByText("м² (продано 0)")).toBeTruthy();
  });

  it("UZ: «m² (sotilgan 8,96)»", () => {
    const { getByText } = render(
      <LocaleProvider locale="uz">
        <BatchEditForm {...multi()} />
      </LocaleProvider>,
    );
    expect(getByText("m² (sotilgan 8,96)")).toBeTruthy();
  });

  it("партия с узорами: нет блока «Размер плиты», значения уходят скрытыми полями", () => {
    const { queryByText, container } = render(
      <BatchEditForm {...multi({ lengthMm: 280, widthMm: 160 })} />,
    );
    expect(queryByText("Размер плиты")).toBeNull();
    expect(container.querySelector("#lengthMm")).toBeNull();
    const hidden = (n: string) =>
      container.querySelector<HTMLInputElement>(`input[type="hidden"][name="${n}"]`)?.value;
    expect(hidden("lengthMm")).toBe("280");
    expect(hidden("widthMm")).toBe("160");
    expect(hidden("thicknessMm")).toBe("");
  });

  it("однородная партия: блок «Размер плиты» как был", () => {
    const { getByText, container } = render(<BatchEditForm {...uniform()} />);
    expect(getByText("Размер плиты")).toBeTruthy();
    expect(container.querySelector<HTMLInputElement>("#lengthMm")!.value).toBe("280");
  });
});

describe("W10-A — фото больше лимита запроса", () => {
  it("вместе > 4 МБ → отправка остановлена, текст у фото", () => {
    const { container, getAllByText } = render(<BatchEditForm {...uniform()} />);
    const input = container.querySelector<HTMLInputElement>("#batchPhoto")!;
    const big = new File(["x"], "a.jpg", { type: "image/jpeg" });
    Object.defineProperty(big, "size", { value: 5 * 1024 * 1024 });
    Object.defineProperty(input, "files", { value: [big] as unknown as FileList });
    const form = container.querySelector("form")!;
    const ev = new Event("submit", { bubbles: true, cancelable: true });
    act(() => {
      form.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true);
    expect(
      getAllByText("Фото вместе 5,0 МБ — это слишком много. Выберите меньше снимков").length,
    ).toBeGreaterThan(0);
  });
});
