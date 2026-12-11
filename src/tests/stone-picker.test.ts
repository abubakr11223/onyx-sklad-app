// Единый выбор камня — чистая логика (без БД): ранжирование совпадений,
// страницы, область видов по контексту экрана, строки единиц и «Недавние».
import { describe, expect, it } from "vitest";
import {
  PICKER_CONTEXTS,
  PICKER_PAGE_SIZE,
  formatFree,
  isPickerContext,
  normalizePickerQuery,
  pageOf,
  pickerAllowed,
  pickerQueryWhere,
  pieceUnit,
  rankStoneType,
  slabUnit,
  sortByRank,
  typeFacts,
  typeScopeWhere,
  unitSizeLine,
} from "@/lib/stone-picker";
import { parseRecentStones, withRecentStone } from "@/components/stone-picker/recents";
import type { Capabilities } from "@/lib/permissions";

const type = (id: string, name: string, rockType: string, color: string | null = null, code = `ONX-${id}`) => ({
  id,
  name,
  rockType,
  color,
  code,
});

describe("ранжирование видов", () => {
  const rows = [
    type("1", "Белый Каррара", "мрамор", "белый"),
    type("2", "Гранит Чёрный", "гранит", "чёрный"),
    type("3", "Абсолют Гранитный", "базальт"),
    type("4", "Империал", "гранит", "красный"),
    type("5", "Мигранит", "сланец"),
    type("6", "Гранит", "гранит"),
  ];

  it("название целиком → начало названия → начало слова → внутри → порода", () => {
    expect(sortByRank(rows, "гранит").map((r) => r.id)).toEqual(["6", "2", "3", "5", "4", "1"]);
  });

  it("точный код ONX вида — первым, даже если название не совпало", () => {
    const withCode = [...rows, type("7", "Оникс Мёд", "оникс", null, "ONX-7K3QD")];
    expect(sortByRank(withCode, "onx 7k3qd")[0].id).toBe("7");
    expect(rankStoneType(withCode[6], ["7k3qd"], "ONX-7K3QD")).toBe(0);
  });

  it("латиница находит кириллицу (раскладка) и «ё» = «е»", () => {
    expect(sortByRank(rows, "granit")[0].id).toBe("6");
    expect(rankStoneType(rows[1], ["черный"], null)).toBeLessThan(7);
  });

  it("цвет ниже породы; несовпавшее по тексту (код партии) — в конце", () => {
    expect(rankStoneType(rows[0], ["белый"], null)).toBe(2); // название начинается
    expect(rankStoneType(rows[3], ["красный"], null)).toBe(6);
    expect(rankStoneType(rows[3], ["zzz"], null)).toBe(7);
  });

  it("пустой запрос порядок не меняет; равный ранг — по названию", () => {
    expect(sortByRank(rows, "  ").map((r) => r.id)).toEqual(rows.map((r) => r.id));
    const same = [type("b", "Бета", "мрамор"), type("a", "Альфа", "мрамор")];
    expect(sortByRank(same, "мрамор").map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("страницы", () => {
  const rows = Array.from({ length: 65 }, (_, i) => i);
  it("по 30, nextOffset до конца списка", () => {
    expect(PICKER_PAGE_SIZE).toBe(30);
    const p1 = pageOf(rows, 0);
    expect(p1.items).toHaveLength(30);
    expect(p1.nextOffset).toBe(30);
    const p3 = pageOf(rows, 60);
    expect(p3.items).toEqual([60, 61, 62, 63, 64]);
    expect(p3.nextOffset).toBeNull();
  });
  it("мусорный offset → первая страница; за концом — пусто", () => {
    expect(pageOf(rows, Number.NaN).items[0]).toBe(0);
    expect(pageOf(rows, -5).items[0]).toBe(0);
    expect(pageOf(rows, 500)).toEqual({ items: [], nextOffset: null });
  });
});

describe("запрос", () => {
  it("нормализация: пробелы и длина", () => {
    expect(normalizePickerQuery("  белый   мрамор ")).toBe("белый мрамор");
    expect(normalizePickerQuery("x".repeat(200))).toHaveLength(80);
    expect(normalizePickerQuery(null)).toBe("");
  });
  it("пусто → без фильтра; текст → название / порода / цвет во всех раскладках", () => {
    expect(pickerQueryWhere("")).toBeNull();
    const w = pickerQueryWhere("гранит");
    const json = JSON.stringify(w);
    expect(json).toContain('"name":{"contains":"гранит"');
    expect(json).toContain('"rockType":{"contains":"гранит"');
    expect(json).toContain('"color":{"contains":"гранит"');
    expect(json).toContain("granit");
  });
  it("код ONX ищется точным совпадением по виду, партии, плите и куску", () => {
    const json = JSON.stringify(pickerQueryWhere("ONX-7K3QD"));
    expect(json).toContain('"code":"ONX-7K3QD"');
    expect(json).toContain('"slabs":{"some":{"code":"ONX-7K3QD"}}');
  });
});

describe("контексты экранов", () => {
  it("неизвестный контекст отклоняется", () => {
    expect(isPickerContext("reserve")).toBe(true);
    expect(isPickerContext("constructor")).toBe(false);
    expect(isPickerContext(null)).toBe(false);
  });

  it("права — те же capability, что у страниц", () => {
    const caps = (over: Partial<Capabilities>) => over as Capabilities;
    expect(pickerAllowed("sale", caps({ canSell: true }))).toBe(true);
    expect(pickerAllowed("sale", caps({ canSell: false, canManageWarehouse: true }))).toBe(false);
    expect(pickerAllowed("reserve", caps({ canReserve: true }))).toBe(true);
    expect(pickerAllowed("showroomSlab", caps({ canSell: true }))).toBe(false);
    expect(pickerAllowed("intake", caps({ canManageWarehouse: true }))).toBe(true);
    expect(pickerAllowed("photo", caps({ canRequestPhoto: true }))).toBe(true);
    expect(pickerAllowed("collection", caps({}))).toBe(false);
  });

  it("приёмка и подборки видят все неархивные виды", () => {
    expect(typeScopeWhere("intake")).toEqual({ isArchived: false });
    expect(typeScopeWhere("collection")).toEqual({ isArchived: false });
  });

  it("бронь: только свободное и без «проверить» (как прежний список)", () => {
    expect(typeScopeWhere("reserve")).toEqual({
      isArchived: false,
      OR: [
        { slabs: { some: { status: { in: ["AVAILABLE"] }, needsCheck: false } } },
        { pieces: { some: { status: { in: ["AVAILABLE"] }, needsCheck: false } } },
        { batches: { some: {} } },
      ],
    });
  });

  it("продажа: в наличии и под бронью, «проверить» видно; шоу-рум — без партий «проверить»", () => {
    expect(typeScopeWhere("sale").OR).toEqual([
      { slabs: { some: { status: { in: ["AVAILABLE", "RESERVED"] } } } },
      { pieces: { some: { status: { in: ["AVAILABLE", "RESERVED"] } } } },
      { batches: { some: {} } },
    ]);
    expect(typeScopeWhere("showroomBatch").OR).toEqual([{ batches: { some: { needsCheck: false } } }]);
    expect(typeScopeWhere("showroomPiece").OR).toEqual([
      { pieces: { some: { status: { in: ["AVAILABLE"] }, needsCheck: false } } },
    ]);
  });

  it("каждый контекст с единицами знает, что слать в форму", () => {
    for (const [name, rule] of Object.entries(PICKER_CONTEXTS)) {
      expect(["prefixed", "showroomBatch", "id"], name).toContain(rule.value);
    }
  });
});

describe("строки единиц", () => {
  const slab = (over: Record<string, unknown> = {}) => ({
    id: "s1",
    label: "Плита №7",
    status: "AVAILABLE",
    needsCheck: false,
    lengthMm: 280,
    widthMm: 160,
    thicknessMm: { toString: () => "1.8" },
    areaM2: { toString: () => "4.48" },
    isAreaEstimated: false,
    block: "A",
    landmark: "3",
    stoneTypeId: "st",
    stoneType: { name: "Оникс Мёд" },
    _count: { defects: 0 },
    photos: [{ id: "ph1" }],
    reservations: [],
    ...over,
  });

  it("плита: значение поля по контексту, размер·толщина·площадь, место, фото", () => {
    const u = slabUnit("reserve", slab(), "ru");
    expect(u.value).toBe("SLAB:s1");
    expect(u.subtitle).toBe("280×160×1,8 см · 4,48 м²");
    expect(u.place).toBe("Блок A · ориентир 3");
    expect(u.photoId).toBe("ph1");
    expect(u.badges).toEqual([]);
    expect(u.disabledReason).toBeNull();
    expect(slabUnit("breakSlab", slab(), "ru").value).toBe("s1");
  });

  it("плита: бронь с именем менеджера, дефекты и «проверить» — метками", () => {
    const u = slabUnit(
      "breakSlab",
      slab({ status: "RESERVED", needsCheck: true, _count: { defects: 2 }, reservations: [{ manager: { name: "Тимур" } }] }),
      "ru",
    );
    expect(u.badges.map((b) => b.label)).toEqual(["Бронь: Тимур", "Проверить", "Дефекты: 2"]);
  });

  it("оценочная площадь — со знаком ≈; без размеров — так и пишем", () => {
    expect(unitSizeLine({ lengthMm: null, widthMm: null, thicknessMm: null, areaM2: 5.3, areaEstimated: true }, "ru")).toBe("≈5,30 м²");
    expect(unitSizeLine({ lengthMm: null, widthMm: null, thicknessMm: null, areaM2: null }, "ru")).toBe("без размеров");
    expect(unitSizeLine({ lengthMm: 100, widthMm: 50, thicknessMm: null, areaM2: null }, "uz")).toBe("100×50 sm");
  });

  it("кусок: бой / остаток, габарит, «PIECE:<id>»", () => {
    const u = pieceUnit(
      "showroomPiece",
      {
        id: "p1",
        kind: "BROKEN",
        status: "AVAILABLE",
        needsCheck: false,
        boundingLengthMm: 118,
        boundingWidthMm: 64,
        thicknessMm: null,
        areaM2: { toString: () => "0.7" },
        block: "B",
        landmark: "",
        stoneTypeId: "st",
        stoneType: { name: "Оникс Мёд" },
        _count: { defects: 1 },
        photos: [],
      },
      "ru",
    );
    expect(u.value).toBe("PIECE:p1");
    expect(u.title).toBe("Бой");
    expect(u.subtitle).toBe("118×64 см · ≈0,70 м²");
    expect(u.place).toBe("Блок B");
    expect(u.badges.map((b) => b.label)).toEqual(["Дефект"]);
  });

  it("свободный остаток и факты вида", () => {
    expect(formatFree(12, 60.5, "ru")).toBe("12 пл. · 60,50 м²");
    expect(formatFree(-2, null, "ru")).toBe("0 пл.");
    expect(formatFree(null, null, "ru")).toBeNull();
    expect(typeFacts({ slabs: 21, pieces: 3, batches: 1 }, "ru")).toBe("1 партия · 21 плита · 3 куска");
    expect(typeFacts({ slabs: 5, pieces: 0, batches: 0 }, "uz")).toBe("5 plita");
    expect(typeFacts({ slabs: 0, pieces: 0, batches: 0 }, "ru")).toBe("");
  });
});

describe("«Недавние»", () => {
  const s = (id: string): { id: string; name: string; rockType: string; photoId: string | null } => ({
    id,
    name: `Камень ${id}`,
    rockType: "мрамор",
    photoId: null,
  });
  it("новый — наверх, без повторов, не больше пяти", () => {
    let list = [s("1"), s("2"), s("3"), s("4"), s("5")];
    list = withRecentStone(list, s("3"));
    expect(list.map((x) => x.id)).toEqual(["3", "1", "2", "4", "5"]);
    list = withRecentStone(list, s("6"));
    expect(list.map((x) => x.id)).toEqual(["6", "3", "1", "2", "4"]);
  });
  it("мусор в хранилище не ломает список", () => {
    expect(parseRecentStones(null)).toEqual([]);
    expect(parseRecentStones("{oops")).toEqual([]);
    expect(parseRecentStones('{"a":1}')).toEqual([]);
    expect(parseRecentStones('[{"id":"1","name":"А","rockType":7},{"id":2},null]')).toEqual([
      { id: "1", name: "А", rockType: "", photoId: null },
    ]);
  });
});
