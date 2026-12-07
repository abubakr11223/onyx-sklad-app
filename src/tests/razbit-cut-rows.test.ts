// «Разбить» — ИИ-обрез заполняет обычные строки кусков (app/razbit/cut-rows).
import { describe, expect, it } from "vitest";
import {
  EMPTY_CUT,
  cutForOutline,
  deriveCut,
  emptyPiece,
  keepForMode,
  keptRefs,
  syncCutRows,
  toggleKeep,
  withDefaultKeep,
  type CutState,
  type RowsState,
} from "@/app/razbit/cut-rows";

// Буква Г в долях кадра на квадратном снимке: стороны 100,40,60,60,40,100 при
// мерке «сторона 1 = 100 см».
const L = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 0.4 },
  { x: 0.4, y: 0.4 },
  { x: 0.4, y: 1 },
  { x: 0, y: 1 },
];
const DEFAULTS = { thickness: "2", block: "A", landmark: "3" };
const oneRow = (): RowsState => ({ rowIds: [0], rows: { 0: emptyPiece() }, nextId: 1 });

function measured(cut: CutState, side: number, cm: string): CutState {
  const sides = [...cut.sides];
  sides[side] = cm;
  return { ...cut, sides };
}

describe("обрез: мерка и стороны «≈»", () => {
  it("мерка по умолчанию — самая длинная сторона", () => {
    const cut = cutForOutline(L, 1);
    expect(cut.sideIdx).toBe(0);
    expect(cut.sides).toEqual(["", "", "", "", "", ""]);
    expect(cutForOutline(null, 1)).toEqual(EMPTY_CUT);
  });

  it("одна сторона → остальные посчитаны и помечены «≈»; поправленная — нет", () => {
    let cut = measured(cutForOutline(L, 1), 0, "100");
    let d = deriveCut(L, 1, cut);
    expect(d.sidesCm).toEqual([100, 40, 60, 60, 40, 100]);
    expect(d.auto).toEqual([false, true, true, true, true, true]);
    cut = measured(cut, 5, "110");
    d = deriveCut(L, 1, cut);
    expect(d.auto[5]).toBe(false);
    expect(d.sidesCm![5]).toBe(110);
    // МНК по двум меркам: масштаб между 100 и 110.
    expect(d.k).toBeGreaterThan(100);
    expect(d.k).toBeLessThan(110);
  });

  it("без мерки масштаба нет — кусков не предлагаем", () => {
    const d = deriveCut(L, 1, cutForOutline(L, 1));
    expect(d.k).toBeNull();
    expect(d.plan.pieces).toEqual([]);
    expect(keptRefs(cutForOutline(L, 1), d)).toEqual([]);
  });
});

describe("обрез → строки кусков (те же поля формы)", () => {
  it("плита: по умолчанию все куски; первая пустая строка занята, не добавлена лишняя", () => {
    const cut0 = measured(cutForOutline(L, 1), 0, "100");
    const cut = withDefaultKeep(cut0, deriveCut(L, 1, cut0), "slab");
    const d = deriveCut(L, 1, cut);
    expect(cut.keep).toEqual([true, true]);
    const st = syncCutRows(oneRow(), keptRefs(cut, d), d, DEFAULTS);
    expect(st.rowIds).toEqual([0, 1]);
    expect(st.rows[0]).toMatchObject({
      kind: "OFFCUT",
      isRect: true,
      len: "98",
      width: "38",
      area: "0,372",
      thickness: "2",
      block: "A",
      landmark: "3",
      cut: 0,
    });
    expect(st.rows[1]).toMatchObject({ len: "58", width: "38", cut: 1 });
  });

  it("из партии: только самый большой кусок (одна плита — один кусок)", () => {
    const cut0 = measured(cutForOutline(L, 1), 0, "100");
    let cut = withDefaultKeep(cut0, deriveCut(L, 1, cut0), "direct");
    expect(cut.keep).toEqual([true, false]);
    // Отметили второй — первый снялся.
    cut = toggleKeep(cut, 1, true, "direct");
    expect(cut.keep).toEqual([false, true]);
    // Плита → партия: остаётся первая отметка.
    const slabCut = { ...cut, keep: [true, true] };
    expect(keepForMode(slabCut, "direct").keep).toEqual([true, false]);
    expect(keepForMode(slabCut, "slab").keep).toEqual([true, true]);
  });

  it("«целиком» и куски исключают друг друга; целиком — контур и площадь", () => {
    const cut0 = measured(cutForOutline(L, 1), 0, "100");
    let cut = withDefaultKeep(cut0, deriveCut(L, 1, cut0), "slab");
    cut = toggleKeep(cut, "whole", true, "slab");
    expect(cut.keep).toEqual([false, false]);
    const d = deriveCut(L, 1, cut);
    expect(keptRefs(cut, d)).toEqual(["whole"]);
    const st = syncCutRows(oneRow(), keptRefs(cut, d), d, DEFAULTS);
    expect(st.rows[0]).toMatchObject({
      kind: "BROKEN",
      isRect: false,
      len: "100",
      width: "100",
      area: "0,640",
      cut: "whole",
    });
    cut = toggleKeep(cut, 1, true, "slab");
    expect(cut.whole).toBe(false);
  });

  it("снятая отметка убирает строку; последнюю — очищает; ручная строка не трогается", () => {
    const cut0 = measured(cutForOutline(L, 1), 0, "100");
    const cut = withDefaultKeep(cut0, deriveCut(L, 1, cut0), "slab");
    const d = deriveCut(L, 1, cut);
    const manual = { ...emptyPiece(), len: "50", width: "20", block: "B" };
    let st = syncCutRows(
      { rowIds: [0], rows: { 0: manual }, nextId: 1 },
      keptRefs(cut, d),
      d,
      DEFAULTS,
    );
    expect(st.rowIds).toEqual([0, 1, 2]);
    expect(st.rows[0]).toEqual(manual);
    // Ручная строка заполнена — куски встают новыми строками, место — по умолчанию.
    expect(st.rows[1]).toMatchObject({ block: "A", cut: 0 });
    st = syncCutRows(st, [], d, DEFAULTS);
    expect(st.rowIds).toEqual([0]);

    const only = syncCutRows(oneRow(), [0], d, DEFAULTS);
    const cleared = syncCutRows(only, [], d, DEFAULTS);
    expect(cleared.rowIds).toEqual([0]);
    expect(cleared.rows[0]).toMatchObject({ len: "", width: "", block: "A" });
    expect(cleared.rows[0].cut).toBeUndefined();
  });

  it("новая мерка пересчитывает строку, пока её не поправили руками", () => {
    const cut0 = measured(cutForOutline(L, 1), 0, "100");
    const cut = withDefaultKeep(cut0, deriveCut(L, 1, cut0), "direct");
    const d = deriveCut(L, 1, cut);
    const st = syncCutRows(oneRow(), keptRefs(cut, d), d, DEFAULTS);
    const cut2 = measured(cut, 0, "200");
    const d2 = deriveCut(L, 1, cut2);
    expect(syncCutRows(st, keptRefs(cut2, d2), d2, DEFAULTS).rows[0].len).toBe("198");
    const edited: RowsState = {
      ...st,
      rows: { 0: { ...st.rows[0], len: "90", cutEdited: true } },
    };
    expect(syncCutRows(edited, keptRefs(cut2, d2), d2, DEFAULTS).rows[0].len).toBe("90");
  });
});
