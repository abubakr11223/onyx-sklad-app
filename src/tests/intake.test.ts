// Юнит-тесты чистого валидатора приёмки (src/lib/validators/intake.ts).
// Без БД — только валидация (dev-база общая, тесты её не трогают).

import { describe, expect, it } from "vitest";
import {
  MAX_DECIMAL_FIELD,
  MAX_INT_FIELD,
  parsePositiveDecimal,
  parsePositiveInt,
  parseQuantityField,
  patternTotals,
  soleLocationPatternSlabs,
  THICKNESS_REQUIRED_MSG,
  validateIntake,
  type IntakeInput,
} from "@/lib/validators/intake";

function baseInput(overrides: Partial<IntakeInput> = {}): IntakeInput {
  return {
    stoneTypeId: "st_1",
    newStoneType: false,
    newName: "",
    newRockType: "",
    newColor: "",
    newDescription: "",
    newBasePrice: "",
    slabsTotal: "40",
    areaTotalM2: "220",
    lengthMm: "280",
    widthMm: "160",
    thicknessMm: "2",
    supplierNote: "",
    arrivedAt: "2026-07-03",
    // ТЗ №18 §4 — «плит здесь» обязательно, раскладка сходится с итогами.
    locations: [{ block: "А", landmark: "2", slabsHere: "40", areaHereM2: "220" }],
    patternsEnabled: false,
    patterns: [],
    ...overrides,
  };
}

describe("parsePositiveDecimal", () => {
  it("парсит точку и запятую («12,5» → 12.5)", () => {
    expect(parsePositiveDecimal("12.5")).toBe(12.5);
    expect(parsePositiveDecimal("12,5")).toBe(12.5);
    expect(parsePositiveDecimal(" 220 ")).toBe(220);
  });

  it("пустое поле → null (не заполнено)", () => {
    expect(parsePositiveDecimal("")).toBeNull();
    expect(parsePositiveDecimal("   ")).toBeNull();
  });

  it("отклоняет ноль, отрицательные и мусор → undefined", () => {
    expect(parsePositiveDecimal("0")).toBeUndefined();
    expect(parsePositiveDecimal("0,0")).toBeUndefined();
    expect(parsePositiveDecimal("-5")).toBeUndefined();
    expect(parsePositiveDecimal("abc")).toBeUndefined();
    expect(parsePositiveDecimal("12,5,5")).toBeUndefined();
    expect(parsePositiveDecimal("1e3")).toBeUndefined();
  });

  it("A1: значение на границе Decimal(12,3) проходит, выше — undefined (не 500)", () => {
    expect(parsePositiveDecimal(String(MAX_DECIMAL_FIELD))).toBe(MAX_DECIMAL_FIELD);
    expect(parsePositiveDecimal("999999999.999")).toBe(999999999.999);
    // Выше предела Decimal(12,3) → ошибка валидации, а не переполнение БД.
    expect(parsePositiveDecimal("1000000000")).toBeUndefined();
    expect(parsePositiveDecimal("999999999999999")).toBeUndefined();
  });
});

describe("parsePositiveInt", () => {
  it("парсит целые", () => {
    expect(parsePositiveInt("40")).toBe(40);
    expect(parsePositiveInt(" 1 ")).toBe(1);
  });

  it("пустое поле → null", () => {
    expect(parsePositiveInt("")).toBeNull();
  });

  it("отклоняет дробные, ноль, отрицательные, мусор", () => {
    expect(parsePositiveInt("12.5")).toBeUndefined();
    expect(parsePositiveInt("12,5")).toBeUndefined();
    expect(parsePositiveInt("0")).toBeUndefined();
    expect(parsePositiveInt("-3")).toBeUndefined();
    expect(parsePositiveInt("сорок")).toBeUndefined();
  });

  it("A1: значение на границе (1 000 000) проходит, выше — undefined (не 500)", () => {
    expect(parsePositiveInt(String(MAX_INT_FIELD))).toBe(MAX_INT_FIELD);
    expect(parsePositiveInt("1000000")).toBe(1000000);
    // Выше предела — обычная ошибка поля, а не переполнение Int4 → 500.
    expect(parsePositiveInt("1000001")).toBeUndefined();
    expect(parsePositiveInt("2147483648")).toBeUndefined();
    expect(parsePositiveInt("9007199254740992")).toBeUndefined();
  });
});

describe("parseQuantityField (BUG-02 — 0 == пусто только для приёмки)", () => {
  it("пусто/пробелы → null", () => {
    expect(parseQuantityField("", "int")).toBeNull();
    expect(parseQuantityField("   ", "decimal")).toBeNull();
  });

  it("ноль в любой записи → null (не заполнено)", () => {
    expect(parseQuantityField("0", "int")).toBeNull();
    expect(parseQuantityField("00", "int")).toBeNull();
    expect(parseQuantityField("0", "decimal")).toBeNull();
    expect(parseQuantityField("0,0", "decimal")).toBeNull();
    expect(parseQuantityField("0.0", "decimal")).toBeNull();
    expect(parseQuantityField(" 0 ", "int")).toBeNull();
  });

  it("положительное число проходит (int/decimal)", () => {
    expect(parseQuantityField("40", "int")).toBe(40);
    expect(parseQuantityField("220", "decimal")).toBe(220);
    expect(parseQuantityField("12,5", "decimal")).toBe(12.5);
  });

  // Крайний случай (обнаружен ревью): дробь < 1 НЕ должна проглатываться как ноль.
  it("дробь меньше 1 не превращается в null (0,5 / 0.5 / .5)", () => {
    expect(parseQuantityField("0,5", "decimal")).toBe(0.5);
    expect(parseQuantityField("0.5", "decimal")).toBe(0.5);
    expect(parseQuantityField("0,05", "decimal")).toBe(0.05);
  });

  it("отрицательное, текст, дробь в целом, переполнение → undefined", () => {
    expect(parseQuantityField("-5", "decimal")).toBeUndefined();
    expect(parseQuantityField("-3", "int")).toBeUndefined();
    expect(parseQuantityField("abc", "decimal")).toBeUndefined();
    expect(parseQuantityField("12,5", "int")).toBeUndefined();
    expect(parseQuantityField("1000001", "int")).toBeUndefined();
    // Переполнение и по десятичному полю тоже → undefined (не null, не число).
    expect(parseQuantityField(String(MAX_DECIMAL_FIELD + 1), "decimal")).toBeUndefined();
  });
});

describe("validateIntake — толщина дробная (ТЗ №12, решение владельца 2026-08-10)", () => {
  it("принимает «1,8» — плита 18 мм заводится без потери размера", () => {
    const r = validateIntake(baseInput({ thicknessMm: "1,8" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.thicknessMm).toBe(1.8);
  });

  it("принимает точку «1.8» — раскладка не должна мешать складчику", () => {
    const r = validateIntake(baseInput({ thicknessMm: "1.8" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.thicknessMm).toBe(1.8);
  });

  it("целое по-прежнему работает: «2» → 2", () => {
    const r = validateIntake(baseInput({ thicknessMm: "2" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.thicknessMm).toBe(2);
  });

  it("ТЗ №19 A3 — пусто в однородной партии → ошибка thicknessMm (обязательна)", () => {
    for (const empty of ["", "   "]) {
      const r = validateIntake(baseInput({ thicknessMm: empty }));
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.errors.thicknessMm).toBe(THICKNESS_REQUIRED_MSG);
    }
  });

  it("ноль и мусор — ошибка поля, а не тихий null", () => {
    for (const bad of ["0", "-2", "два"]) {
      const r = validateIntake(baseInput({ thicknessMm: bad }));
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.errors.thicknessMm).toBeTruthy();
    }
  });

  it("толщина узор-подгруппы тоже дробная", () => {
    const r = validateIntake(
      baseInput({
        patternsEnabled: true,
        slabsTotal: "50",
        areaTotalM2: "30",
        locations: [
          { block: "А", landmark: "2", slabsHere: "50", areaHereM2: "30" },
        ],
        patterns: [
          {
            description: "светлый",
            lengthMm: "280",
            widthMm: "160",
            thicknessMm: "1,8",
            slabs: "50",
            areaM2: "30",
          },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.patterns[0].thicknessMm).toBe(1.8);
  });
});

describe("validateIntake — вид камня", () => {
  it("принимает существующий вид", () => {
    const r = validateIntake(baseInput());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.stoneType).toEqual({ kind: "existing", id: "st_1" });
  });

  it("требует выбрать вид, если не новый и id пуст", () => {
    const r = validateIntake(baseInput({ stoneTypeId: "  " }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.stoneTypeId).toMatch(/Выберите вид/);
  });

  it("новый вид: название и порода обязательны", () => {
    const r = validateIntake(
      baseInput({ newStoneType: true, newName: "", newRockType: " " }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.newName).toBeTruthy();
      expect(r.errors.newRockType).toBeTruthy();
    }
  });

  it("новый вид: валидный проходит, цвет опционален (пусто → null)", () => {
    const r = validateIntake(
      baseInput({
        newStoneType: true,
        newName: "  Травертин Noce ",
        newRockType: "травертин",
        newColor: "",
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.stoneType).toEqual({
        kind: "new",
        name: "Травертин Noce",
        rockType: "травертин",
        color: null,
        description: null,
        basePrice: null,
      });
    }
  });

  // W6-C — опциональные «базовые свойства» (§5.1): description + basePrice.
  it("новый вид: description и basePrice опциональны и нормализуются", () => {
    const r = validateIntake(
      baseInput({
        newStoneType: true,
        newName: "Оникс Медовый",
        newRockType: "оникс",
        newColor: "жёлтый",
        newDescription: "  Тёплый рисунок  ",
        newBasePrice: "95,50",
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok && r.data.stoneType.kind === "new") {
      expect(r.data.stoneType.description).toBe("Тёплый рисунок");
      expect(r.data.stoneType.basePrice).toBe(95.5);
    }
  });

  it("новый вид: пустые description/basePrice не блокируют приёмку", () => {
    const r = validateIntake(
      baseInput({
        newStoneType: true,
        newName: "Гранит Серый",
        newRockType: "гранит",
        newDescription: "   ",
        newBasePrice: "",
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok && r.data.stoneType.kind === "new") {
      expect(r.data.stoneType.description).toBeNull();
      expect(r.data.stoneType.basePrice).toBeNull();
    }
  });

  it("новый вид: мусорная basePrice → ошибка newBasePrice, приёмка не проходит", () => {
    const r = validateIntake(
      baseInput({
        newStoneType: true,
        newName: "Мрамор",
        newRockType: "мрамор",
        newBasePrice: "abc",
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.newBasePrice).toMatch(/Цена/);
  });

  it("новый вид: basePrice выше Decimal(12,2) → ошибка (не 500)", () => {
    const r = validateIntake(
      baseInput({
        newStoneType: true,
        newName: "Мрамор",
        newRockType: "мрамор",
        newBasePrice: "10000000000", // > MAX_DECIMAL_12_2
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.newBasePrice).toBeTruthy();
  });

  it("новый вид: basePrice = 0 допустима (бесплатный прайс/заглушка)", () => {
    const r = validateIntake(
      baseInput({
        newStoneType: true,
        newName: "Демо",
        newRockType: "мрамор",
        newBasePrice: "0",
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok && r.data.stoneType.kind === "new") {
      expect(r.data.stoneType.basePrice).toBe(0);
    }
  });

  it("при newStoneType игнорирует пустой stoneTypeId", () => {
    const r = validateIntake(
      baseInput({
        stoneTypeId: "",
        newStoneType: true,
        newName: "Оникс Зелёный",
        newRockType: "оникс",
      }),
    );
    expect(r.ok).toBe(true);
  });
});

describe("validateIntake — количество (минимум одно из двух)", () => {
  it("отклоняет, когда не указано ни плит, ни площади", () => {
    const r = validateIntake(baseInput({ slabsTotal: "", areaTotalM2: "" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.quantity).toMatch(/минимум одно/);
  });

  it("достаточно только плит — ТЗ №22: площадь считается из плит × размера", () => {
    const r = validateIntake(baseInput({ slabsTotal: "12", areaTotalM2: "", locations: [{ block: "А", landmark: "2", slabsHere: "12", areaHereM2: "" }] }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.slabsTotal).toBe(12);
      expect(r.data.areaTotalM2).toBe(53.76);
      expect(r.data.areaManual).toBe(false);
    }
  });

  it("достаточно только площади, запятая как разделитель", () => {
    const r = validateIntake(baseInput({ slabsTotal: "", areaTotalM2: "60,5", locations: [{ block: "А", landmark: "2", slabsHere: "", areaHereM2: "60,5" }] }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.slabsTotal).toBeNull();
      expect(r.data.areaTotalM2).toBe(60.5);
    }
  });

  // BUG-02: 0 трактуется КАК ПУСТО для полей приёмки — не ошибка поля.
  it("плиты = 0, площадь = 220 → OK (ноль == не заполнено)", () => {
    const r = validateIntake(baseInput({ slabsTotal: "0", areaTotalM2: "220" }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.slabsTotal).toBeNull();
      expect(r.data.areaTotalM2).toBe(220);
    }
  });

  it("плиты = 40, площадь = 0 → OK (ноль == не заполнено)", () => {
    const r = validateIntake(baseInput({ slabsTotal: "40", areaTotalM2: "0" }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.slabsTotal).toBe(40);
      // ТЗ №22 — пустая площадь посчитана: 40 × 280 × 160 / 10 000.
      expect(r.data.areaTotalM2).toBe(179.2);
    }
  });

  it("оба поля = 0 → отклонён с errors.quantity (как и оба пустых)", () => {
    const r = validateIntake(baseInput({ slabsTotal: "0", areaTotalM2: "0,0" }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.quantity).toMatch(/минимум одно/);
      expect(r.errors.slabsTotal).toBeUndefined();
      expect(r.errors.areaTotalM2).toBeUndefined();
    }
  });

  it("отрицательное/текст по-прежнему ошибка поля (без падения)", () => {
    const r = validateIntake(baseInput({ slabsTotal: "-5", areaTotalM2: "abc" }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.slabsTotal).toBeTruthy();
      expect(r.errors.areaTotalM2).toBeTruthy();
      // Оба невалидны (undefined), поэтому правило «минимум одно» не срабатывает.
      expect(r.errors.quantity).toBeUndefined();
    }
  });

  it("десятичная площадь «12,5» принимается", () => {
    const r = validateIntake(baseInput({ slabsTotal: "", areaTotalM2: "12,5", locations: [{ block: "А", landmark: "2", slabsHere: "", areaHereM2: "12,5" }] }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.areaTotalM2).toBe(12.5);
  });

  // Мусор в одном поле — ошибка поля (не проглатывается), даже если второе валидно.
  it("плиты = «abc», площадь = 220 → ошибка поля плит (мусор не тонет)", () => {
    const r = validateIntake(baseInput({ slabsTotal: "abc", areaTotalM2: "220" }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.slabsTotal).toBeTruthy();
      expect(r.errors.quantity).toBeUndefined();
    }
  });

  it("отклоняет дробное число плит", () => {
    const r = validateIntake(baseInput({ slabsTotal: "12,5" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.slabsTotal).toBeTruthy();
  });
});

describe("validateIntake — дата прихода", () => {
  it("пустая дата → сегодня", () => {
    const r = validateIntake(baseInput({ arrivedAt: "" }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      const diffMs = Math.abs(Date.now() - r.data.arrivedAt.getTime());
      expect(diffMs).toBeLessThan(60_000);
    }
  });

  it("отклоняет неверный формат", () => {
    const r = validateIntake(baseInput({ arrivedAt: "03.07.2026" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.arrivedAt).toBeTruthy();
  });

  it("парсит корректную дату", () => {
    const r = validateIntake(baseInput({ arrivedAt: "2026-06-10" }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.arrivedAt.getFullYear()).toBe(2026);
      expect(r.data.arrivedAt.getMonth()).toBe(5);
      expect(r.data.arrivedAt.getDate()).toBe(10);
    }
  });
});

describe("validateIntake — локации", () => {
  it("требует минимум одну локацию", () => {
    const r = validateIntake(baseInput({ locations: [] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.locations).toMatch(/хотя бы одну/);
  });

  // ТЗ №18 (ориентир) §2 — обязателен ТОЛЬКО блок; ориентир можно не указывать.
  it("блок обязателен, ориентир — нет; ошибки адресуются по индексу", () => {
    const r = validateIntake(
      baseInput({
        locations: [
          { block: "А", landmark: "2", slabsHere: "20", areaHereM2: "110" },
          { block: " ", landmark: "", slabsHere: "20", areaHereM2: "110" },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors["loc-0-block"]).toBeUndefined();
      expect(r.errors["loc-1-block"]).toBeTruthy();
      expect(r.errors["loc-1-landmark"]).toBeUndefined();
    }
  });

  it("плит/м² здесь опциональны, но валидируются при заполнении", () => {
    const r = validateIntake(
      baseInput({
        locations: [{ block: "А", landmark: "2", slabsHere: "-1", areaHereM2: "x" }],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors["loc-0-slabsHere"]).toBeTruthy();
      expect(r.errors["loc-0-areaHereM2"]).toBeTruthy();
    }
  });

  it("несколько валидных локаций проходят, «12,5» парсится", () => {
    const r = validateIntake(
      baseInput({
        locations: [
          { block: "А", landmark: "1", slabsHere: "25", areaHereM2: "137,5" },
          { block: "Г", landmark: "3", slabsHere: "15", areaHereM2: "82,5" },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.locations).toEqual([
        // ТЗ №17 §3.1 — кир. «А» на входе → лат. «A» после нормализации.
        { block: "A", landmark: "1", slabsHere: 25, areaHereM2: 137.5, patternIdx: null },
        { block: "Г", landmark: "3", slabsHere: 15, areaHereM2: 82.5, patternIdx: null },
      ]);
    }
  });

  it("ориентир-диапазон «1–2» допустим (свободный формат)", () => {
    const r = validateIntake(
      baseInput({
        locations: [{ block: "Б", landmark: "1–2", slabsHere: "40", areaHereM2: "" }],
      }),
    );
    expect(r.ok).toBe(true);
  });

  // ── ТЗ №18 §4 — обязательность и сверка раскладки ──

  // ТЗ №18 (ориентир) §5 — требуем «плит здесь» только с ДВУХ локаций:
  // при одной оно дублирует общее количество партии (см. отдельный тест ниже).
  it("ТЗ №18: «плит здесь» пусто при ДВУХ локациях → ошибка", () => {
    const r = validateIntake(
      baseInput({
        locations: [
          { block: "А", landmark: "2", slabsHere: "20", areaHereM2: "110" },
          { block: "А", landmark: "3", slabsHere: "", areaHereM2: "" },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors["loc-1-slabsHere"]).toMatch(/сколько плит/);
  });

  it("ТЗ №18: разложено не всё → locationsSum, приёмка не завершается", () => {
    const r = validateIntake(
      baseInput({
        locations: [{ block: "А", landmark: "2", slabsHere: "10", areaHereM2: "" }],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.locationsSum).toMatch(/10 из 40/);
  });

  it("ТЗ №18: партия только площадью — м² здесь обязательно и сверяется", () => {
    const missing = validateIntake(
      baseInput({
        slabsTotal: "",
        locations: [
          { block: "А", landmark: "2", slabsHere: "", areaHereM2: "120" },
          { block: "А", landmark: "3", slabsHere: "", areaHereM2: "" },
        ],
      }),
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors["loc-1-areaHereM2"]).toBeTruthy();

    const mismatch = validateIntake(
      baseInput({
        slabsTotal: "",
        locations: [
          { block: "А", landmark: "2", slabsHere: "", areaHereM2: "100" },
          { block: "А", landmark: "3", slabsHere: "", areaHereM2: "20" },
        ],
      }),
    );
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.errors.locationsSum).toBeTruthy();

    const ok = validateIntake(
      baseInput({
        slabsTotal: "",
        locations: [{ block: "А", landmark: "2", slabsHere: "", areaHereM2: "220" }],
      }),
    );
    expect(ok.ok).toBe(true);
  });
});

describe("validateIntake — прочее", () => {
  it("пустой supplierNote → null, непустой сохраняется с trim", () => {
    const r1 = validateIntake(baseInput({ supplierNote: "  " }));
    const r2 = validateIntake(baseInput({ supplierNote: " Инвойс TR-118 " }));
    expect(r1.ok && r1.data.supplierNote).toBeNull();
    expect(r2.ok && r2.data.supplierNote).toBe("Инвойс TR-118");
  });

  it("собирает ошибки сразу по нескольким полям", () => {
    const r = validateIntake(
      baseInput({
        stoneTypeId: "",
        slabsTotal: "",
        areaTotalM2: "",
        locations: [],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(Object.keys(r.errors).sort()).toEqual(
        ["locations", "quantity", "stoneTypeId"].sort(),
      );
    }
  });
});

describe("validateIntake — узоры в партии (ТЗ №3)", () => {
  const withPatterns = (patterns: {
    description: string;
    lengthMm: "280", widthMm: "160", thicknessMm: string;
    slabs: string;
    areaM2: string;
  }[]) =>
    baseInput({
      slabsTotal: "100",
      areaTotalM2: "60",
      patternsEnabled: true,
      patterns,
      // ТЗ №18 — раскладка: один «весь приход» на всю партию (значение по умолчанию).
      locations: [
        { block: "А", landmark: "2", slabsHere: "100", areaHereM2: "60" },
      ],
    });

  it("галочка снята → узоры игнорируются, patterns=[]", () => {
    const r = validateIntake(
      baseInput({
        patternsEnabled: false,
        patterns: [{ description: "x", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "50", areaM2: "30" }],
      }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.patterns).toEqual([]);
  });

  it("суммы сходятся (плиты И м²) → ok, узоры разобраны", () => {
    const r = validateIntake(
      withPatterns([
        { description: "светлый", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "50", areaM2: "30" },
        { description: "тёмный", lengthMm: "280", widthMm: "160", thicknessMm: "3", slabs: "30", areaM2: "18" },
        { description: "серый", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "20", areaM2: "12" },
      ]),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.patterns).toHaveLength(3);
      expect(r.data.patterns[0]).toEqual({
        description: "светлый",
        lengthMm: 280,
        widthMm: 160,
        thicknessMm: 2,
        slabs: 50,
        areaM2: 30,
        areaManual: true,
      });
    }
  });

  it("ТЗ №19 A1 — количество партии = ИТОГО по узорам; введённое игнорируется", () => {
    // В «Количестве» прислано 100 / 60 (или мусор) — партия всё равно = Σ узоров.
    for (const [slabsTotal, areaTotalM2] of [
      ["100", "60"],
      ["", ""],
      ["abc", "-1"],
    ]) {
      const r = validateIntake(
        baseInput({
          slabsTotal,
          areaTotalM2,
          patternsEnabled: true,
          patterns: [
            { description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "3", areaM2: "13,44" },
            { description: "b", lengthMm: "250", widthMm: "150", thicknessMm: "3", slabs: "3", areaM2: "11.25" },
          ],
          locations: [
            { block: "A1", landmark: "", slabsHere: "", areaHereM2: "", pattern: "0" },
            { block: "A2", landmark: "", slabsHere: "", areaHereM2: "", pattern: "1" },
          ],
        }),
      );
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.data.slabsTotal).toBe(6);
      expect(r.data.areaTotalM2).toBe(24.69);
    }
  });

  it("ТЗ №19 A1 — узоры невалидны → итога нет, ошибки только у узоров (без patternsSum/quantity)", () => {
    const r = validateIntake(
      withPatterns([
        { description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "", areaM2: "30" },
      ]),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors["pattern-0-slabs"]).toBeDefined();
    expect(r.errors.patternsSum).toBeUndefined();
    expect(r.errors.patternsTotals).toBeUndefined();
    expect(r.errors.quantity).toBeUndefined();
  });

  it("ТЗ №22 B4 — толщина узора необязательна (пусто → null), кривая — ошибка", () => {
    const r = validateIntake(
      withPatterns([
        { description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "50", areaM2: "30" },
        { description: "b", lengthMm: "280", widthMm: "160", thicknessMm: "", slabs: "50", areaM2: "30" },
      ]),
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.patterns[1].thicknessMm).toBeNull();
    const bad = validateIntake(
      withPatterns([
        { description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "abc", slabs: "50", areaM2: "30" },
      ]),
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors["pattern-0-thickness"]).toBeDefined();
  });

  it("ТЗ №19 A3 — с узорами пустая толщина партии не мешает", () => {
    const r = validateIntake({
      ...withPatterns([
        { description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "100", areaM2: "60" },
      ]),
      thicknessMm: "",
    });
    expect(r.ok).toBe(true);
  });

  it("ТЗ №22 B3 — пустое описание узора → «Узор N»", () => {
    const r = validateIntake(
      withPatterns([
        { description: "b", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "50", areaM2: "30" },
        { description: "  ", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "50", areaM2: "30" },
      ]),
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.patterns[1].description).toBe("Узор 2");
  });

  it("ТЗ №22 B2 — пустые м² узора считаются из плит × размера; авто пересчитывается", () => {
    const r = validateIntake(
      baseInput({
        patternsEnabled: true,
        patterns: [
          { description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "", slabs: "30", areaM2: "" },
          { description: "b", lengthMm: "250", widthMm: "150", thicknessMm: "", slabs: "30", areaM2: "99", areaManual: false },
          { description: "c", lengthMm: "250", widthMm: "150", thicknessMm: "", slabs: "40", areaM2: "14" },
        ],
        locations: [{ block: "А", landmark: "", slabsHere: "", areaHereM2: "", pattern: "" }],
      }),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.data.patterns.map((p) => [p.areaM2, p.areaManual])).toEqual([
      [134.4, false],
      [112.5, false],
      [14, true],
    ]);
  });

  it("ТЗ №22 A — «авто» с формы пересчитывается сервером, ручная остаётся", () => {
    const auto = validateIntake(baseInput({ slabsTotal: "40", areaTotalM2: "1", areaManual: false }));
    if (!auto.ok) throw new Error(JSON.stringify(auto.errors));
    expect([auto.data.areaTotalM2, auto.data.areaManual]).toEqual([179.2, false]);
    const manual = validateIntake(baseInput({ slabsTotal: "40", areaTotalM2: "175", areaManual: true }));
    if (!manual.ok) throw new Error(JSON.stringify(manual.errors));
    expect([manual.data.areaTotalM2, manual.data.areaManual]).toEqual([175, true]);
  });

  it("галочка стоит, но узоров нет → patterns", () => {
    const r = validateIntake(
      baseInput({ slabsTotal: "100", areaTotalM2: "60", patternsEnabled: true, patterns: [] }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.patterns).toBeDefined();
  });
});

describe("ТЗ №19 A1 — patternTotals", () => {
  it("складывает плиты и м², м² округляет до 3 знаков (без float-хвоста)", () => {
    expect(
      patternTotals([
        { slabs: 3, areaM2: 13.44 },
        { slabs: 3, areaM2: 11.25 },
      ]),
    ).toEqual({ slabs: 6, areaM2: 24.69 });
    expect(patternTotals([{ slabs: 1, areaM2: 0.1 }, { slabs: 1, areaM2: 0.2 }]).areaM2).toBe(0.3);
    expect(patternTotals([])).toEqual({ slabs: 0, areaM2: 0 });
  });
});

describe("ТЗ №19 A2 — «Плит здесь» из узора", () => {
  const slabs = (k: string) => ({ "0": 3, "1": 5 })[k] ?? null;

  it("узор только в одной строке → число плит узора", () => {
    expect(soleLocationPatternSlabs(["0", "1"], 0, slabs)).toBe(3);
    expect(soleLocationPatternSlabs(["0", "1"], 1, slabs)).toBe(5);
  });

  it("узор в двух строках → null (делёж вручную)", () => {
    expect(soleLocationPatternSlabs(["0", "0", "1"], 0, slabs)).toBeNull();
    expect(soleLocationPatternSlabs(["0", "0", "1"], 2, slabs)).toBe(5);
  });

  it("«весь приход» и неизвестный/пустой узор → null", () => {
    expect(soleLocationPatternSlabs(["", "1"], 0, slabs)).toBeNull();
    expect(soleLocationPatternSlabs(["7"], 0, slabs)).toBeNull();
  });

  it("валидатор: пустое «плит здесь» у единственной строки узора = весь узор", () => {
    const r = validateIntake(
      baseInput({
        patternsEnabled: true,
        patterns: [
          { description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "3", areaM2: "13,44" },
          { description: "b", lengthMm: "250", widthMm: "150", thicknessMm: "3", slabs: "3", areaM2: "11,25" },
        ],
        locations: [
          { block: "A1", landmark: "", slabsHere: "", areaHereM2: "", pattern: "0" },
          { block: "A2", landmark: "", slabsHere: "", areaHereM2: "", pattern: "1" },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.locations.map((l) => l.slabsHere)).toEqual([3, 3]);
    expect(r.data.locations.map((l) => l.areaHereM2)).toEqual([13.44, 11.25]);
  });

  it("валидатор: узор в двух строках — пустое «плит здесь» по-прежнему ошибка", () => {
    const r = validateIntake(
      baseInput({
        patternsEnabled: true,
        patterns: [
          { description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "4", areaM2: "16" },
        ],
        locations: [
          { block: "A1", landmark: "", slabsHere: "", areaHereM2: "", pattern: "0" },
          { block: "A2", landmark: "", slabsHere: "2", areaHereM2: "", pattern: "0" },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors["loc-0-slabsHere"]).toBeDefined();
  });

  it("ручная правка сохраняется (2 + 1 при узоре 3 → ok)", () => {
    const r = validateIntake(
      baseInput({
        patternsEnabled: true,
        patterns: [
          { description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "2", slabs: "3", areaM2: "12" },
        ],
        locations: [
          { block: "A1", landmark: "", slabsHere: "2", areaHereM2: "", pattern: "0" },
          { block: "A2", landmark: "", slabsHere: "1", areaHereM2: "", pattern: "0" },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.locations.map((l) => l.slabsHere)).toEqual([2, 1]);
  });
});

describe("ТЗ №22 — ручная площадь хранится с 2 знаками", () => {
  it("партия: 175,456 → 175,46", () => {
    const r = validateIntake(
      baseInput({ slabsTotal: "", areaTotalM2: "175,456", locations: [{ block: "А", landmark: "2", slabsHere: "", areaHereM2: "" }] }),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.data.areaTotalM2).toBe(175.46);
    expect(r.data.areaManual).toBe(true);
  });

  it("узор: ручные 14,999 → 15", () => {
    const r = validateIntake(
      baseInput({
        patternsEnabled: true,
        patterns: [{ description: "a", lengthMm: "280", widthMm: "160", thicknessMm: "", slabs: "100", areaM2: "14,999" }],
        locations: [{ block: "А", landmark: "", slabsHere: "", areaHereM2: "", pattern: "" }],
      }),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.data.patterns[0].areaM2).toBe(15);
  });
});
