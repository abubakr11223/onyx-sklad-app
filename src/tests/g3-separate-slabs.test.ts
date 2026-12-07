// G3 — «Отдельная плита» на приёмке: валидация и план записи (без БД).
import { describe, expect, it } from "vitest";
import {
  validateIntake,
  type IntakeInput,
  type ValidIntake,
} from "@/lib/validators/intake";
import {
  MAIN_PART_DESCRIPTION,
  planIntakeStorage,
  separateSlabDescription,
} from "@/lib/intake-separate";

function uniformInput(over: Partial<IntakeInput> = {}): IntakeInput {
  return {
    stoneTypeId: "st1",
    newStoneType: false,
    newName: "",
    newRockType: "",
    newColor: "",
    newDescription: "",
    newBasePrice: "",
    slabsTotal: "20",
    areaTotalM2: "",
    areaManual: false,
    lengthMm: "280",
    widthMm: "160",
    thicknessMm: "2",
    supplierNote: "",
    arrivedAt: "2026-12-07",
    locations: [{ block: "A", landmark: "3", slabsHere: "", areaHereM2: "" }],
    patternsEnabled: false,
    patterns: [],
    ...over,
  };
}

function ok(input: IntakeInput): ValidIntake {
  const r = validateIntake(input);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.data;
}

describe("G3 — валидация отдельных плит", () => {
  it("без отдельных плит — данных о них нет (как раньше)", () => {
    const d = ok(uniformInput());
    expect(d.separateSlabs).toBeUndefined();
    expect(d.slabsTotal).toBe(20);
  });

  it("свой размер, толщина пусто = null, площадь = длина × ширина (2 знака)", () => {
    const d = ok(
      uniformInput({
        separateSlabs: [
          { lengthMm: "305", widthMm: "187", thicknessMm: "", priceNote: " от $900 " },
          { lengthMm: "290", widthMm: "170", thicknessMm: "3", priceNote: "" },
        ],
      }),
    );
    // Партия (остальная часть) — как ввели; отдельные плиты — отдельно.
    expect(d.slabsTotal).toBe(20);
    expect(d.areaTotalM2).toBe(89.6);
    expect(d.separateSlabs).toEqual([
      { lengthMm: 305, widthMm: 187, thicknessMm: null, areaM2: 5.7, priceNote: "от $900" },
      { lengthMm: 290, widthMm: 170, thicknessMm: 3, areaM2: 4.93, priceNote: null },
    ]);
  });

  it("пустой размер, кривая толщина, длинная заметка — ошибки по полям", () => {
    const r = validateIntake(
      uniformInput({
        separateSlabs: [
          { lengthMm: "", widthMm: "abc", thicknessMm: "2,x", priceNote: "x".repeat(121) },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual([
      "sep-0-length",
      "sep-0-priceNote",
      "sep-0-thickness",
      "sep-0-width",
    ]);
  });

  it("однородная партия задана только площадью → нужно число плит", () => {
    const r = validateIntake(
      uniformInput({
        slabsTotal: "",
        areaTotalM2: "50",
        areaManual: true,
        separateSlabs: [{ lengthMm: "300", widthMm: "180", thicknessMm: "" }],
      }),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.slabsTotal).toBe("Укажите число плит партии");
  });

  it("раскладка мест сверяется только с остальной частью партии", () => {
    // 2 места: 12 + 8 = 20 (остальная часть), отдельные плиты не раскладываются.
    const d = ok(
      uniformInput({
        locations: [
          { block: "A", landmark: "1", slabsHere: "12", areaHereM2: "" },
          { block: "B", landmark: "", slabsHere: "8", areaHereM2: "" },
        ],
        separateSlabs: [{ lengthMm: "300", widthMm: "180", thicknessMm: "" }],
      }),
    );
    expect(d.locations.map((l) => l.slabsHere)).toEqual([12, 8]);
  });

  it("UZ — тексты ошибок на узбекском", () => {
    const r = validateIntake(
      uniformInput({ separateSlabs: [{ lengthMm: "", widthMm: "180", thicknessMm: "" }] }),
      "uz",
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors["sep-0-length"]).toMatch(/sm/);
  });
});

describe("G3 — planIntakeStorage", () => {
  it("без отдельных плит план = данные валидатора (поведение прежнее)", () => {
    const d = ok(uniformInput());
    const plan = planIntakeStorage(d);
    expect(plan.patterns).toBe(d.patterns);
    expect(plan.locations).toBe(d.locations);
    expect(plan.slabsTotal).toBe(20);
    expect(plan.lengthMm).toBe(280);
    expect(plan.separate).toEqual([]);
    expect(plan.userPatternCount).toBe(0);
  });

  it("однородная 20 + 2 отдельные → «Основная часть» + 2 узора на 1 плиту, итог 22", () => {
    const d = ok(
      uniformInput({
        separateSlabs: [
          { lengthMm: "305", widthMm: "187", thicknessMm: "", priceNote: "от $900" },
          { lengthMm: "290", widthMm: "170", thicknessMm: "3" },
        ],
      }),
    );
    const plan = planIntakeStorage(d);
    expect(plan.slabsTotal).toBe(22);
    expect(plan.areaTotalM2).toBe(100.23); // 89,6 + 5,7 + 4,93 — без двойного счёта
    expect(plan.lengthMm).toBeNull();
    expect(plan.thicknessMm).toBeNull();
    expect(plan.patterns.map((p) => [p.description, p.slabs, p.areaM2, p.thicknessMm])).toEqual([
      [MAIN_PART_DESCRIPTION, 20, 89.6, 2],
      [separateSlabDescription(1), 1, 5.7, 2], // толщина пусто → толщина партии
      [separateSlabDescription(2), 1, 4.93, 3],
    ]);
    expect(plan.patterns[1]).toMatchObject({ lengthMm: 305, widthMm: 187, areaManual: false });
    // Места однородной партии — места «Основной части».
    expect(plan.locations.map((l) => l.patternIdx)).toEqual([0]);
    expect(plan.locations[0].slabsHere).toBe(20);
    expect(plan.separate).toEqual([
      { patternIdx: 1, areaM2: 5.7, priceNote: "от $900" },
      { patternIdx: 2, areaM2: 4.93, priceNote: null },
    ]);
    // Фото узоров / фотозапросы — только по введённым узорам (их нет).
    expect(plan.userPatternCount).toBe(0);
  });

  it("партия с узорами: узоры как ввели, отдельная плита — в конец", () => {
    const d = ok(
      uniformInput({
        slabsTotal: "",
        lengthMm: "",
        widthMm: "",
        thicknessMm: "",
        patternsEnabled: true,
        patterns: [
          { description: "светлый", thicknessMm: "2", lengthMm: "280", widthMm: "160", slabs: "10", areaM2: "" },
          { description: "тёмный", thicknessMm: "", lengthMm: "270", widthMm: "150", slabs: "8", areaM2: "" },
        ],
        locations: [
          { block: "A", landmark: "1", slabsHere: "", areaHereM2: "", pattern: "0" },
          { block: "B", landmark: "", slabsHere: "", areaHereM2: "", pattern: "1" },
        ],
        separateSlabs: [{ lengthMm: "300", widthMm: "200", thicknessMm: "" }],
      }),
    );
    const plan = planIntakeStorage(d);
    expect(plan.slabsTotal).toBe(19);
    expect(plan.areaTotalM2).toBe(Math.round((44.8 + 32.4 + 6) * 1000) / 1000);
    expect(plan.patterns.map((p) => p.description)).toEqual([
      "светлый",
      "тёмный",
      separateSlabDescription(1),
    ]);
    // Узоров с толщиной партии нет → толщина отдельной плиты не указана.
    expect(plan.patterns[2].thicknessMm).toBeNull();
    expect(plan.locations.map((l) => l.patternIdx)).toEqual([0, 1]);
    expect(plan.separate).toEqual([{ patternIdx: 2, areaM2: 6, priceNote: null }]);
    expect(plan.userPatternCount).toBe(2);
  });
});
