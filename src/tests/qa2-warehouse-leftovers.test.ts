// QA-2 (склад) — чистая логика: карта склада считает плиты на их местах,
// «место не указано» вместо «?», предел площади кусков при бое, порядок тегов.
import { describe, expect, it } from "vitest";
import { mergeMapRows, mapCellParam } from "@/lib/warehouse-map";
import {
  formatLocation,
  isUnknownBlock,
  isUnknownLocationSnapshot,
  localizeLocationSnapshot,
  UNKNOWN_BLOCK,
} from "@/lib/locations";
import { checkPiecesAreaAgainstSlab, slabSourceAreaM2, PIECES_AREA_TOLERANCE } from "@/lib/breaking";
import { planSlabTracking } from "@/lib/slab-tracking";
import { sortByNameCI } from "@/lib/tag-sort";

describe("mergeMapRows — карта склада", () => {
  const mass = (over: Partial<Parameters<typeof mergeMapRows>[0][number]> = {}) => ({
    block: "A",
    landmark: "1",
    batchId: "b1",
    batchPatternId: null,
    tracked: false,
    slabsHere: 10 as number | null,
    areaHereM2: 44.8 as number | null,
    ...over,
  });
  const slabs = (over: Partial<Parameters<typeof mergeMapRows>[1][number]> = {}) => ({
    block: "A",
    landmark: "1",
    batchId: "b1",
    batchPatternId: null,
    count: 3,
    areaSum: 13.44,
    ...over,
  });

  it("поштучная партия: место с нулём получает плиты и м² с их собственных мест", () => {
    const rows = mergeMapRows(
      [mass({ tracked: true, slabsHere: 0, areaHereM2: 0 })],
      [slabs({ count: 498, areaSum: 2689.2 })],
    );
    expect(rows).toEqual([
      { block: "A", landmark: "1", batchId: "b1", batchPatternId: null, slabsHere: 498, areaHereM2: 2689.2 },
    ]);
  });

  it("поштучная партия с местом без количества (null) — тоже считается по плитам", () => {
    const rows = mergeMapRows(
      [mass({ tracked: true, slabsHere: null, areaHereM2: null })],
      [slabs({ count: 45, areaSum: 201.6 })],
    );
    expect(rows[0]).toMatchObject({ slabsHere: 45, areaHereM2: 201.6 });
  });

  it("плиты лежат в другом месте: там появляется строка, пустая строка партии скрыта", () => {
    const rows = mergeMapRows(
      [mass({ tracked: true, slabsHere: 0, areaHereM2: 0, block: "B", landmark: "" })],
      [slabs({ block: "A", landmark: "2", count: 7, areaSum: 31.36 }), slabs({ block: "C", landmark: "", count: 5, areaSum: 27 })],
    );
    expect(rows).toEqual([
      { block: "A", landmark: "2", batchId: "b1", batchPatternId: null, slabsHere: 7, areaHereM2: 31.36 },
      { block: "C", landmark: "", batchId: "b1", batchPatternId: null, slabsHere: 5, areaHereM2: 27 },
    ]);
  });

  it("обычная партия: выделенные плиты прибавляются к массе того же места", () => {
    const rows = mergeMapRows([mass()], [slabs({ count: 2, areaSum: 8.96 })]);
    expect(rows[0]).toMatchObject({ slabsHere: 12, areaHereM2: 53.76 });
  });

  it("обычная партия с неизвестным числом плит на месте — масса не трогается, плиты отдельной строкой", () => {
    const rows = mergeMapRows([mass({ slabsHere: null, areaHereM2: null })], [slabs({ count: 2, areaSum: 8.96 })]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ slabsHere: null, areaHereM2: null });
    expect(rows[1]).toMatchObject({ slabsHere: 2, areaHereM2: 8.96 });
  });

  it("узоры: плиты идут в строку своего узора, без неё — во «весь приход»", () => {
    const rows = mergeMapRows(
      [mass({ tracked: true, slabsHere: 0, areaHereM2: 0, batchPatternId: "p1" }), mass({ tracked: true, slabsHere: 0, areaHereM2: 0 })],
      [slabs({ batchPatternId: "p1", count: 7, areaSum: 31.36 }), slabs({ batchPatternId: "p2", count: 5, areaSum: 27 })],
    );
    expect(rows).toEqual([
      { block: "A", landmark: "1", batchId: "b1", batchPatternId: "p1", slabsHere: 7, areaHereM2: 31.36 },
      { block: "A", landmark: "1", batchId: "b1", batchPatternId: null, slabsHere: 5, areaHereM2: 27 },
    ]);
  });

  it("плиты без площади дают количество, м² не выдумываются; обычная пустая строка остаётся", () => {
    const rows = mergeMapRows([mass({ slabsHere: 0, areaHereM2: 0, batchId: "b2" })], [slabs({ areaSum: 0 })]);
    expect(rows).toEqual([
      { block: "A", landmark: "1", batchId: "b2", batchPatternId: null, slabsHere: 0, areaHereM2: 0 },
      { block: "A", landmark: "1", batchId: "b1", batchPatternId: null, slabsHere: 3, areaHereM2: null },
    ]);
  });

  it("ключ ячейки в адресе", () => {
    expect(mapCellParam("A1", " 3 ")).toBe("A1~3");
    expect(mapCellParam("B", "")).toBe("B~");
  });
});

describe("место не указано — без «?» на экране", () => {
  it("formatLocation: неизвестный блок словами (ru / uz)", () => {
    expect(formatLocation(UNKNOWN_BLOCK, "")).toBe("локация не указана");
    expect(formatLocation("?", "?")).toBe("локация не указана");
    expect(formatLocation("", "")).toBe("локация не указана");
    expect(formatLocation("?", "", "uz")).toBe("joy ko‘rsatilmagan");
    expect(formatLocation("A1", "5")).toBe("Блок A1 · ориентир 5");
    expect(formatLocation("A1", "?")).toBe("Блок A1");
    expect(isUnknownBlock(" ? ")).toBe(true);
    expect(isUnknownBlock("A")).toBe(false);
  });

  it("старый снимок адреса отгрузки «Блок ? · ориентир ?» читается словами", () => {
    expect(isUnknownLocationSnapshot("Блок ? · ориентир ?")).toBe(true);
    expect(isUnknownLocationSnapshot("Блок A1 · ориентир 3")).toBe(false);
    expect(localizeLocationSnapshot("Блок ? · ориентир ?", "ru")).toBe("локация не указана");
    expect(localizeLocationSnapshot("Блок ?", "uz")).toBe("joy ko‘rsatilmagan");
    expect(localizeLocationSnapshot("Блок A1 · ориентир 3", "ru")).toBe("Блок A1 · ориентир 3");
  });

  it("перевод в поштучный учёт партии без локации: плиты с UNKNOWN_BLOCK, адрес — словами", () => {
    const plan = planSlabTracking({
      batch: {
        slabsTotal: 3,
        areaTotalM2: 13.44,
        slabsAdjusted: 0,
        areaAdjustedM2: 0,
        slabsSoldDirect: 0,
        areaSoldDirectM2: 0,
        lengthMm: 280,
        widthMm: 160,
        thicknessMm: 2,
      },
      patterns: [],
      slabs: [],
      directPieces: [],
      locations: [],
    });
    expect(plan.slabs).toHaveLength(3);
    for (const s of plan.slabs) {
      expect(s.block).toBe(UNKNOWN_BLOCK);
      expect(formatLocation(s.block, s.landmark)).toBe("локация не указана");
    }
  });
});

describe("бой: сумма площадей кусков против площади плиты", () => {
  it("допуск 5 %", () => {
    expect(PIECES_AREA_TOLERANCE).toBe(0.05);
    expect(checkPiecesAreaAgainstSlab(5.4, [{ areaM2: 2.7 }, { areaM2: 2.7 }]).exceeds).toBe(false);
    expect(checkPiecesAreaAgainstSlab(5.4, [{ areaM2: 5.67 }]).exceeds).toBe(false); // ровно +5 %
    expect(checkPiecesAreaAgainstSlab(5.4, [{ areaM2: 5.68 }]).exceeds).toBe(true);
    const typo = checkPiecesAreaAgainstSlab(5.4, [{ areaM2: 54 }]);
    expect(typo).toEqual({ exceeds: true, piecesAreaM2: 54, slabAreaM2: 5.4 });
  });

  it("куски без площади не считаются; площадь плиты неизвестна — не сверяем", () => {
    expect(checkPiecesAreaAgainstSlab(5.4, [{ areaM2: null }, { areaM2: 5 }]).exceeds).toBe(false);
    expect(checkPiecesAreaAgainstSlab(5.4, [{ areaM2: null }, { areaM2: 6 }]).exceeds).toBe(true);
    expect(checkPiecesAreaAgainstSlab(null, [{ areaM2: 100 }]).exceeds).toBe(false);
    expect(checkPiecesAreaAgainstSlab(0, [{ areaM2: 100 }]).exceeds).toBe(false);
  });

  it("площадь плиты: записанная, иначе длина × ширина (см), иначе неизвестна", () => {
    expect(slabSourceAreaM2({ areaM2: 4.5, lengthMm: 280, widthMm: 160 })).toBe(4.5);
    expect(slabSourceAreaM2({ areaM2: null, lengthMm: 280, widthMm: 160 })).toBeCloseTo(4.48, 6);
    expect(slabSourceAreaM2({ areaM2: null, lengthMm: null, widthMm: 160 })).toBeNull();
  });
});

describe("теги: порядок без учёта регистра", () => {
  it("ru: строчные не уходят в конец, числа — по значению, кириллица перед латиницей", () => {
    const names = ["Яшма", "акция", "Белый", "белый мрамор", "Лот 10", "лот 2", "Zamin", "anor"];
    expect(sortByNameCI(names.map((name) => ({ name }))).map((x) => x.name)).toEqual([
      "акция",
      "Белый",
      "белый мрамор",
      "лот 2",
      "Лот 10",
      "Яшма",
      "anor",
      "Zamin",
    ]);
  });

  it("одинаковые без регистра — стабильно, исходный массив не меняется", () => {
    const rows = [{ name: "b" }, { name: "B" }, { name: "a" }];
    const sorted = sortByNameCI(rows, "uz");
    expect(sorted.map((x) => x.name)).toEqual(["a", "B", "b"]);
    expect(rows.map((x) => x.name)).toEqual(["b", "B", "a"]);
  });
});

describe("areaForMovedSlabs — м² едут вместе с плитами", () => {
  it("доля площади источника по числу плит", async () => {
    const { areaForMovedSlabs } = await import("@/lib/locations");
    expect(areaForMovedSlabs(5, { slabsHere: 15, areaHereM2: 82.5 })).toBe(27.5);
    expect(areaForMovedSlabs(1, { slabsHere: 3, areaHereM2: 10 })).toBe(3.333);
  });
  it("все плиты — вся площадь, без потери на округлении", async () => {
    const { areaForMovedSlabs } = await import("@/lib/locations");
    expect(areaForMovedSlabs(3, { slabsHere: 3, areaHereM2: 10.001 })).toBe(10.001);
  });
  it("площадь источника неизвестна — м² не трогаем", async () => {
    const { areaForMovedSlabs } = await import("@/lib/locations");
    expect(areaForMovedSlabs(2, { slabsHere: 5, areaHereM2: null })).toBeNull();
    expect(areaForMovedSlabs(2, { slabsHere: null, areaHereM2: 9 })).toBeNull();
  });
});

describe("groupCellStones — партии одного камня в ячейке", () => {
  const row = (stoneTypeId: string, slabsHere: number | null, areaHereM2: number | null) => ({
    stoneTypeId,
    slabsHere,
    areaHereM2,
  });

  it("собирает партии одного камня в одну строку с итогом, порядок сохраняет", async () => {
    const { groupCellStones } = await import("@/lib/warehouse-map");
    const g = groupCellStones([row("a", 3, 10.5), row("b", 1, 2), row("a", 4, 12.25)]);
    expect(g.map((x) => x.stoneTypeId)).toEqual(["a", "b"]);
    expect(g[0].items).toHaveLength(2);
    expect(g[0].slabsHere).toBe(7);
    expect(g[0].areaHereM2).toBe(22.75);
    expect(g[1].items).toHaveLength(1);
  });

  it("итог с неизвестным слагаемым не показывает", async () => {
    const { groupCellStones } = await import("@/lib/warehouse-map");
    const [g] = groupCellStones([row("a", 3, null), row("a", null, 4)]);
    expect(g.slabsHere).toBeNull();
    expect(g.areaHereM2).toBeNull();
  });
});
