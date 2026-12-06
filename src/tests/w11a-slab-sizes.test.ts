// W11-A — «Размер у каждой плиты свой» внутри одного узора: пара/серия плит
// одного блока, размеры отличаются на пару см (280×160 и 278×158).
// Без БД: хелперы, валидатор приёмки, разбор формы приёмки и правки.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({ applyBatchEdit: vi.fn() }));

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({ canManageWarehouse: true, canEditBatchQuantity: true }),
  currentActorId: async () => "u-owner",
}));
vi.mock("@/lib/batch-edit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/batch-edit")>();
  return { ...actual, applyBatchEdit: M.applyBatchEdit };
});
vi.mock("@/lib/warehouse-grid", () => ({ findUnknownLocations: async () => [] }));
vi.mock("@/lib/photo-blob", () => ({ putPhotoBlob: vi.fn() }));
vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: vi.fn() }));
vi.mock("@/lib/traits-hook", () => ({ scheduleTraitsRefresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

import {
  autoAreaFromRowsText,
  decodeSlabSizesField,
  encodeSlabSizesField,
  formatPatternGabarit,
  growSlabRows,
  MAX_SLAB_SIZE_ROWS,
  normalizeSlabSizes,
  patternAutoAreaM2,
  sameSlabSizes,
  slabSizesAreaM2,
  slabSizesFromJson,
  slabSizesText,
  visibleSlabRows,
} from "@/lib/slab-sizes";
import { roundArea2 } from "@/lib/dimensions";
import { validateIntake, type IntakeInput } from "@/lib/validators/intake";
import { patternLine } from "@/app/priemka/BatchList";
import { submitBatchEdit } from "@/app/priemka/edit-actions";
import priemka from "@/i18n/priemka";

const PAIR = [
  { lengthMm: 280, widthMm: 160 },
  { lengthMm: 278, widthMm: 158 },
];

describe("W11-A — хелперы размеров плит", () => {
  it("площадь = сумма плит: 4,48 + 4,3924 = 8,8724 → 8,87 (roundArea2)", () => {
    expect(slabSizesAreaM2(PAIR)).toBeCloseTo(8.8724, 6);
    expect(roundArea2(slabSizesAreaM2(PAIR))).toBe(8.87);
    expect(
      autoAreaFromRowsText([
        { lengthMm: "280", widthMm: "160" },
        { lengthMm: "278", widthMm: "158" },
      ]),
    ).toBe("8,87");
    // Незаполненная или дробная строка — расчёта нет (как computeAreaM2).
    expect(autoAreaFromRowsText([{ lengthMm: "280", widthMm: "" }])).toBe("");
    expect(autoAreaFromRowsText([{ lengthMm: "280,5", widthMm: "160" }])).toBe("");
  });

  it("patternAutoAreaM2: свои размеры → сумма; иначе плит × L × W", () => {
    expect(patternAutoAreaM2(280, 160, 2, PAIR)).toBeCloseTo(8.8724, 6);
    expect(patternAutoAreaM2(280, 160, 2, null)).toBeCloseTo(8.96, 6);
    expect(patternAutoAreaM2(null, 160, 2, null)).toBeNull();
  });

  it("одинаковые размеры не хранятся (null); разные — как ввели", () => {
    expect(normalizeSlabSizes([PAIR[0], PAIR[0]])).toBeNull();
    expect(normalizeSlabSizes(PAIR)).toEqual(PAIR);
    expect(normalizeSlabSizes(null)).toBeNull();
    expect(sameSlabSizes([PAIR[0], PAIR[0]], null)).toBe(true);
    expect(sameSlabSizes(PAIR, [...PAIR].reverse())).toBe(false);
  });

  it("показ: «280×160, 278×158 см», одинаковые склеены «2 × 280×160»", () => {
    expect(slabSizesText(PAIR)).toBe("280×160, 278×158");
    expect(slabSizesText([PAIR[0], PAIR[1], PAIR[0]])).toBe("2 × 280×160, 278×158");
    expect(formatPatternGabarit(280, 160, null, PAIR)).toBe("280×160, 278×158 см");
    expect(formatPatternGabarit(280, 160, 2, PAIR)).toBe(
      "280×160, 278×158 см · толщина 2 см",
    );
    expect(formatPatternGabarit(280, 160, 1.8, PAIR, "uz")).toBe(
      "280×160, 278×158 sm · qalinlik 1,8 sm",
    );
    // Один размер — как раньше (formatGabarit).
    expect(formatPatternGabarit(280, 160, 2, null)).toBe("280×160×2 см");
    expect(formatPatternGabarit(280, 160, 2, [PAIR[0], PAIR[0]])).toBe("280×160×2 см");
  });

  it("строка узора в списке партий показывает оба размера", () => {
    expect(
      patternLine({
        id: "p",
        description: "книжка",
        thicknessMm: 2,
        lengthMm: 280,
        widthMm: 160,
        slabSizes: PAIR,
        slabsCount: 2,
        areaM2: 8.87,
      }),
    ).toBe("книжка · 280×160, 278×158 см · толщина 2 см · 2 пл. · 8,9 м²");
  });

  it("Json из БД: битая запись → null", () => {
    expect(slabSizesFromJson(PAIR)).toEqual(PAIR);
    expect(slabSizesFromJson(null)).toBeNull();
    expect(slabSizesFromJson([{ lengthMm: 280 }])).toBeNull();
    expect(slabSizesFromJson("280x160")).toBeNull();
  });

  it("строки формы: растут копией последней, лишние прячутся, не теряются", () => {
    const one = [{ lengthMm: "280", widthMm: "160" }];
    const three = growSlabRows(one, 3);
    expect(three).toEqual([one[0], one[0], one[0]]);
    // Плит стало меньше — строки не удаляются, только не видны.
    expect(growSlabRows(three, 1)).toHaveLength(3);
    expect(visibleSlabRows(three, "1")).toHaveLength(1);
    expect(visibleSlabRows(three, "")).toHaveLength(3);
    expect(growSlabRows(one, 10_000)).toHaveLength(MAX_SLAB_SIZE_ROWS);
  });

  it("скрытое поле: пусто — один размер, JSON — строки, мусор — []", () => {
    const rows = [
      { lengthMm: "280", widthMm: "160" },
      { lengthMm: "278", widthMm: "158" },
    ];
    expect(decodeSlabSizesField(encodeSlabSizesField(rows))).toEqual(rows);
    expect(encodeSlabSizesField(null)).toBe("");
    expect(decodeSlabSizesField("")).toBeUndefined();
    expect(decodeSlabSizesField(undefined)).toBeUndefined();
    expect(decodeSlabSizesField("{oops")).toEqual([]);
  });
});

function intake(overrides: Partial<IntakeInput["patterns"][number]> = {}): IntakeInput {
  return {
    stoneTypeId: "st_1",
    newStoneType: false,
    newName: "",
    newRockType: "",
    newColor: "",
    newDescription: "",
    newBasePrice: "",
    slabsTotal: "",
    areaTotalM2: "",
    lengthMm: "",
    widthMm: "",
    thicknessMm: "",
    supplierNote: "",
    arrivedAt: "2026-12-06",
    patternsEnabled: true,
    patterns: [
      {
        description: "книжка",
        thicknessMm: "2",
        lengthMm: "280",
        widthMm: "160",
        slabs: "2",
        areaM2: "",
        areaManual: false,
        slabSizes: [
          { lengthMm: "280", widthMm: "160" },
          { lengthMm: "278", widthMm: "158" },
        ],
        ...overrides,
      },
    ],
    locations: [{ block: "A", landmark: "", slabsHere: "", areaHereM2: "", pattern: "" }],
  };
}

describe("W11-A — валидатор приёмки", () => {
  it("2 плиты 280×160 / 278×158 → один узор, 2 плиты, 8,87 м², размеры сохранены", () => {
    const r = validateIntake(intake());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.patterns).toHaveLength(1);
    const p = r.data.patterns[0];
    expect(p.slabs).toBe(2);
    expect(p.areaM2).toBe(8.87);
    expect(p.areaManual).toBe(false);
    expect(p.lengthMm).toBe(280); // первая плита
    expect(p.widthMm).toBe(160);
    expect(p.slabSizes).toEqual(PAIR);
    expect(r.data.slabsTotal).toBe(2);
    expect(r.data.areaTotalM2).toBe(8.87);
    // Единственная локация «весь приход» — вся площадь узора.
    expect(r.data.locations[0].areaHereM2).toBe(8.87);
  });

  it("размер узора = первая плита, даже если в полях L×W другое", () => {
    const r = validateIntake(intake({ lengthMm: "999", widthMm: "" }));
    expect(r.ok).toBe(true);
    if (r.ok) expect([r.data.patterns[0].lengthMm, r.data.patterns[0].widthMm]).toEqual([280, 160]);
  });

  it("ручные м² остаются ручными", () => {
    const r = validateIntake(intake({ areaM2: "8,5", areaManual: true }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.patterns[0].areaM2).toBe(8.5);
  });

  it("все строки одинаковые → slabSizes null (обычный узор)", () => {
    const r = validateIntake(
      intake({
        slabSizes: [
          { lengthMm: "280", widthMm: "160" },
          { lengthMm: "280", widthMm: "160" },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.patterns[0].slabSizes ?? null).toBeNull();
      expect(r.data.patterns[0].areaM2).toBe(8.96);
    }
  });

  it("каждая строка обязательна — ошибка у своей строки, все сразу", () => {
    const r = validateIntake(
      intake({
        slabSizes: [
          { lengthMm: "", widthMm: "160" },
          { lengthMm: "278", widthMm: "15,8" },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const v = priemka.ru.val;
    expect(r.errors["pattern-0-size-0-length"]).toBe(v.patLength);
    expect(r.errors["pattern-0-size-1-width"]).toBe(v.patWidth);
    expect(r.errors["pattern-0-size-0-width"]).toBeUndefined();
    // Ошибка размера — без производной ошибки площади.
    expect(r.errors["pattern-0-area"]).toBeUndefined();
  });

  it("строк не столько, сколько плит → ошибка (RU и UZ)", () => {
    const r = validateIntake(intake({ slabs: "3" }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors["pattern-0-sizes"]).toBe(priemka.ru.val.patSizesCount(3));
    }
    const u = validateIntake(intake({ slabs: "3" }), "uz");
    expect(u.ok).toBe(false);
    if (!u.ok) expect(u.errors["pattern-0-sizes"]).toBe(priemka.uz.val.patSizesCount(3));
  });

  it("больше MAX плит со своим размером → понятная ошибка", () => {
    const rows = Array.from({ length: MAX_SLAB_SIZE_ROWS + 1 }, () => ({
      lengthMm: "280",
      widthMm: "160",
    }));
    const r = validateIntake(intake({ slabs: String(rows.length), slabSizes: rows }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors["pattern-0-sizes"]).toBe(priemka.ru.val.slabSizesMax(MAX_SLAB_SIZE_ROWS));
    }
  });

  it("без slabSizes — всё как раньше (один размер обязателен)", () => {
    const r = validateIntake(intake({ slabSizes: undefined, lengthMm: "" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors["pattern-0-length"]).toBe(priemka.ru.val.patLength);
  });
});

function form(fields: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const one of Array.isArray(v) ? v : [v]) fd.append(k, one);
  }
  return fd;
}

const editBase = {
  batchId: "b1",
  expectedSlabsTotal: "2",
  expectedAreaTotalM2: "8.96",
  expectedSlabsSoldDirect: "0",
  expectedAreaSoldDirectM2: "0",
  expectedLengthMm: "",
  expectedWidthMm: "",
  expectedThicknessMm: "",
  expectedSupplierNote: "",
  expectedArrivedAt: "2026-12-06",
  slabsTotal: "2",
  areaTotalM2: "8,96",
  lengthMm: "",
  widthMm: "",
  thicknessMm: "",
  arrivedAt: "2026-12-06",
  supplierNote: "",
  patId: ["p1"],
  patDesc: ["книжка"],
  patThickness: ["2"],
  patLength: ["280"],
  patWidth: ["160"],
  patSlabs: ["2"],
  patArea: [""],
  patAreaManual: ["0"],
  locBlock: "A",
  locLandmark: "",
  locSlabs: "",
  locArea: "",
  locId: "",
  locPattern: "",
};

describe("W11-A — правка партии: разбор размеров плит", () => {
  beforeEach(() => {
    M.applyBatchEdit.mockReset();
    M.applyBatchEdit.mockResolvedValue({ batchId: "b1", changes: [{}] });
  });

  it("размеры плит уходят в домен: первая плита = размер, м² = сумма", async () => {
    await expect(
      submitBatchEdit(
        { errors: {} },
        form({
          ...editBase,
          patSizes: [
            encodeSlabSizesField([
              { lengthMm: "280", widthMm: "160" },
              { lengthMm: "278", widthMm: "158" },
            ]),
          ],
        }),
      ),
    ).rejects.toMatchObject({ url: expect.stringContaining("edited=1") });
    const input = M.applyBatchEdit.mock.calls[0][0];
    expect(input.patterns[0]).toMatchObject({
      id: "p1",
      lengthMm: 280,
      widthMm: 160,
      slabsCount: 2,
      areaM2: 8.87,
      areaManual: false,
      slabSizes: PAIR,
    });
  });

  it("один размер (пустое поле) → slabSizes null; поля нет (старая вкладка) → не трогаем", async () => {
    await submitBatchEdit({ errors: {} }, form({ ...editBase, patSizes: [""] })).catch(() => {});
    expect(M.applyBatchEdit.mock.calls[0][0].patterns[0].slabSizes).toBeNull();
    M.applyBatchEdit.mockClear();
    await submitBatchEdit({ errors: {} }, form({ ...editBase })).catch(() => {});
    expect(M.applyBatchEdit.mock.calls[0][0].patterns[0].slabSizes).toBeUndefined();
  });

  it("пустая строка размера → ошибка у строки, без «укажите площадь», домен не зовём", async () => {
    const r = await submitBatchEdit(
      { errors: {} },
      form({
        ...editBase,
        patSizes: [
          encodeSlabSizesField([
            { lengthMm: "280", widthMm: "160" },
            { lengthMm: "", widthMm: "158" },
          ]),
        ],
      }),
    );
    expect(r.errors["pat-0-size-1-len"]).toBe(priemka.ru.val.patLength);
    expect(r.errors["pat-0-area"]).toBeUndefined();
    expect(M.applyBatchEdit).not.toHaveBeenCalled();
  });

  it("строк меньше, чем плит → ошибка у числа плит", async () => {
    const r = await submitBatchEdit(
      { errors: {} },
      form({
        ...editBase,
        patSlabs: ["3"],
        patSizes: [
          encodeSlabSizesField([
            { lengthMm: "280", widthMm: "160" },
            { lengthMm: "278", widthMm: "158" },
          ]),
        ],
      }),
    );
    expect(r.errors["pat-0-sizes"]).toBe(priemka.ru.val.patSizesCount(3));
    expect(M.applyBatchEdit).not.toHaveBeenCalled();
  });
});
