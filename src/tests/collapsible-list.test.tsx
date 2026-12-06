// @vitest-environment jsdom
//
// W1-B — CollapsibleList: длинный список в учётном виде свёрнут в строку-сводку
// с шевроном; один элемент — без шеврона. И чистые строки-сводки list-summary.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import CollapsibleList from "@/components/ui/CollapsibleList";
import {
  countRu,
  formatThicknessSet,
  locationsSummaryLine,
  patternSummaryLine,
} from "@/lib/list-summary";
import { patternLine } from "@/app/priemka/BatchList";

afterEach(cleanup);

describe("CollapsibleList", () => {
  it("несколько элементов — свёрнут: сводка видна, список закрыт", () => {
    const { container } = render(
      <CollapsibleList summary="3 узора · толщина 2 и 3 см" count={3}>
        <ul>
          <li>первый</li>
          <li>второй</li>
          <li>третий</li>
        </ul>
      </CollapsibleList>,
    );
    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    expect(details!.open).toBe(false);
    const summary = container.querySelector("summary")!;
    expect(summary.textContent).toContain("3 узора · толщина 2 и 3 см");
    // Шеврон-иконка внутри <summary>, а не системный треугольник.
    expect(summary.querySelector("svg")).not.toBeNull();
    expect(summary.className).toContain("list-none");
    // Видимый фокус для клавиатуры.
    expect(summary.className).toContain("focus-visible:ring-gold");
  });

  it("клик по сводке раскрывает и снова сворачивает список", () => {
    const { container } = render(
      <CollapsibleList summary="2 места" count={2}>
        <p>Блок A1 · ориентир 1</p>
      </CollapsibleList>,
    );
    const details = container.querySelector("details")!;
    const summary = screen.getByText("2 места").closest("summary")!;
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    expect(screen.getByText("Блок A1 · ориентир 1")).toBeTruthy();
    fireEvent.click(summary);
    expect(details.open).toBe(false);
  });

  it("defaultOpen — раскрыт при загрузке", () => {
    const { container } = render(
      <CollapsibleList summary="2 узора" count={2} defaultOpen>
        <p>список</p>
      </CollapsibleList>,
    );
    expect(container.querySelector("details")!.open).toBe(true);
  });

  it("один элемент — без шеврона и <details>, элемент виден сразу", () => {
    const { container } = render(
      <CollapsibleList summary="1 узор · толщина 2 см" count={1}>
        <p>светлый · 280×160×2 см</p>
      </CollapsibleList>,
    );
    expect(container.querySelector("details")).toBeNull();
    expect(container.querySelector("summary")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.getByText("светлый · 280×160×2 см")).toBeTruthy();
    // Сводка не дублирует единственный элемент.
    expect(container.textContent).not.toContain("1 узор");
  });

  it("один элемент без children — одна строка-сводка", () => {
    const { container } = render(<CollapsibleList summary="1 узор · толщина 2 см" count={1} />);
    expect(container.querySelector("details")).toBeNull();
    expect(container.textContent).toBe("1 узор · толщина 2 см");
  });
});

describe("list-summary", () => {
  it("countRu — склонение", () => {
    expect(countRu(1, "узор", "узора", "узоров")).toBe("1 узор");
    expect(countRu(3, "узор", "узора", "узоров")).toBe("3 узора");
    expect(countRu(5, "узор", "узора", "узоров")).toBe("5 узоров");
    expect(countRu(11, "узор", "узора", "узоров")).toBe("11 узоров");
    expect(countRu(22, "место", "места", "мест")).toBe("22 места");
  });

  it("formatThicknessSet — перечень, дубли, неизвестные, много толщин", () => {
    expect(formatThicknessSet([])).toBeNull();
    expect(formatThicknessSet([2, 2])).toBe("толщина 2 см");
    expect(formatThicknessSet([3, 2, null])).toBe("толщина 2 и 3 см");
    expect(formatThicknessSet([2, 1.8, 3])).toBe("толщина 1,8; 2 и 3 см");
    expect(formatThicknessSet([null, null])).toBe("толщина не указана");
    expect(formatThicknessSet([1.8, 2, 3, 4])).toBe("4 толщины");
  });

  it("patternSummaryLine — узоры, толщины, «свободно» по сумме", () => {
    expect(
      patternSummaryLine(
        [
          { thicknessCm: 2, slabs: 6, areaM2: 26.88 },
          { thicknessCm: 3, slabs: 8, areaM2: 43.2 },
          { thicknessCm: 2, slabs: 0, areaM2: 0 },
        ],
        { qtyPrefix: "свободно" },
      ),
    ).toBe("3 узора · толщина 2 и 3 см · свободно 14 пл. · 70,1 м²");
    // Без количества (приёмка: итог партии в соседней колонке).
    expect(
      patternSummaryLine([
        { thicknessCm: 2, slabs: null, areaM2: null },
        { thicknessCm: null, slabs: null, areaM2: null },
      ]),
    ).toBe("2 узора · толщина 2 см");
  });

  it("locationsSummaryLine — места, блоки без повторов, ориентировочное кол-во", () => {
    expect(
      locationsSummaryLine([
        { block: "A1", slabs: 10, areaM2: 44.8 },
        { block: "A1", slabs: 6, areaM2: 26.9 },
        { block: "B2", slabs: null, areaM2: 15.6 },
      ]),
    ).toBe("3 места · блоки A1, B2 · ~16 пл. · ≈87,3 м²");
    expect(
      locationsSummaryLine([
        { block: "A1", slabs: null, areaM2: null },
        { block: "A1", slabs: null, areaM2: null },
      ]),
    ).toBe("2 места · блок A1");
  });

  it("patternLine (приёмка) — строка узора, толщина не указана", () => {
    expect(
      patternLine({
        id: "p1",
        description: "светлый",
        thicknessMm: 2,
        lengthMm: 280,
        widthMm: 160,
        slabsCount: 10,
        areaM2: 44.8,
      }),
    ).toBe("светлый · 280×160×2 см · 10 пл. · 44,8 м²");
    expect(
      patternLine({
        id: "p2",
        description: "тёмный",
        thicknessMm: null,
        lengthMm: null,
        widthMm: null,
        slabsCount: 4,
        areaM2: 15.6,
      }),
    ).toBe("тёмный · толщина не указана · 4 пл. · 15,6 м²");
  });
});
