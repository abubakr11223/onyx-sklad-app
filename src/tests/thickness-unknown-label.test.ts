// ТЗ №22 B4 — узор без толщины: в строках выбора и поиска «толщина не указана».
import { describe, expect, it } from "vitest";
import { formatSourceLine } from "@/lib/pattern-stock";
import { formatSizeHitLine } from "@/lib/poisk-search";

describe("ТЗ №22 B4 — «толщина не указана»", () => {
  it("строка источника (продажа/бронь): узор без толщины помечен", () => {
    const line = formatSourceLine({
      description: "Узор 1",
      lengthMm: 280,
      widthMm: 160,
      thicknessMm: null,
      slabsFree: 3,
      areaFreeM2: 13.44,
    });
    expect(line).toContain("280×160 см · толщина не указана");
  });

  it("однородная партия без описания — без пометки; узор с толщиной — без пометки", () => {
    const base = { lengthMm: 280, widthMm: 160, slabsFree: 1, areaFreeM2: 1 };
    expect(formatSourceLine({ ...base, thicknessMm: null })).not.toContain("толщина");
    expect(formatSourceLine({ ...base, description: "a", thicknessMm: 2 })).not.toContain("не указана");
  });

  it("поиск по размеру: узор без толщины помечен", () => {
    const line = formatSizeHitLine({
      key: "p1",
      batchId: "b1",
      patternId: "p1",
      stoneTypeId: "st1",
      stoneName: "Травертин",
      description: "Узор 2",
      lengthMm: 250,
      widthMm: 150,
      thicknessMm: null,
      free: { slabs: 2, areaM2: 7.5 },
      locationText: "Блок A1",
    } as Parameters<typeof formatSizeHitLine>[0]);
    expect(line).toContain("250×150 см · толщина не указана");
  });
});
