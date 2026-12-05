// Импорт из Excel — проверка строк по видам и дедупликация (чистые функции,
// без БД): камни, остатки (правила приёмки + сетка склада), клиенты.
import { describe, expect, it } from "vitest";
import importDict from "@/i18n/import";
import priemka from "@/i18n/priemka";
import type { SheetRecord } from "@/lib/import/columns";
import {
  parseClientType,
  parseDocLocale,
  stockIntakeInput,
  stoneNameKey,
  validateClientRows,
  validateStockRows,
  validateStoneRows,
  type StoneRef,
} from "@/lib/import/validate";

const t = importDict.ru.row;

function recs(rows: Record<string, string>[], firstRow = 2): SheetRecord[] {
  return rows.map((values, i) => ({ row: firstRow + i, values }));
}

describe("камни", () => {
  it("stoneNameKey: регистр, пробелы, ё", () => {
    expect(stoneNameKey("  Оникс   Медовый ")).toBe(stoneNameKey("оникс медовый"));
    expect(stoneNameKey("Зелёный")).toBe(stoneNameKey("зеленый"));
  });

  it("новые → add, существующие и повторы в файле → «уже есть», ошибки — все сразу", () => {
    const r = validateStoneRows(
      recs([
        { name: "Оникс медовый", rockType: "Оникс", color: "медовый", description: "", basePrice: "120,50" },
        { name: "  МРАМОР   Белый ", rockType: "Мрамор", color: "", description: "", basePrice: "" },
        { name: "оникс  МЕДОВЫЙ", rockType: "Оникс", color: "", description: "", basePrice: "" },
        { name: "", rockType: "", color: "", description: "", basePrice: "abc" },
        { name: "Травертин", rockType: "Травертин", color: "", description: "", basePrice: "1 200" },
      ]),
      { existingKeys: new Set([stoneNameKey("Мрамор белый")]) },
    );
    expect(r.reports.map((x) => x.status)).toEqual(["add", "exists", "exists", "error", "add"]);
    expect(r.reports[1].reason).toBe(t.stoneExists);
    expect(r.reports[2].reason).toBe(t.duplicateRow(2));
    const pv = priemka.ru.val;
    expect(r.reports[3].reason).toBe([pv.newName, pv.newRockType, pv.newBasePrice].join("; "));
    expect(r.valid).toEqual([
      { row: 2, name: "Оникс медовый", rockType: "Оникс", color: "медовый", description: null, basePrice: 120.5 },
      { row: 6, name: "Травертин", rockType: "Травертин", color: null, description: null, basePrice: 1200 },
    ]);
  });
});

describe("остатки", () => {
  const stones = new Map<string, StoneRef>([
    [stoneNameKey("Оникс медовый"), { id: "st1", name: "Оникс медовый", isArchived: false }],
    [stoneNameKey("Старый"), { id: "st2", name: "Старый", isArchived: true }],
  ]);
  const base = {
    stone: "оникс МЕДОВЫЙ",
    thickness: "2",
    slabs: "10",
    area: "",
    length: "280",
    width: "160",
    block: "A",
    landmark: "",
    note: "",
  };

  it("строка → форма приёмки: существующий вид, одна локация, сегодняшняя дата", () => {
    const input = stockIntakeInput({ row: 2, values: { ...base, area: "12,5", note: "с завода" } }, "st1");
    expect(input).toMatchObject({
      stoneTypeId: "st1",
      newStoneType: false,
      slabsTotal: "10",
      areaTotalM2: "12.5",
      areaManual: true,
      thicknessMm: "2",
      lengthMm: "280",
      widthMm: "160",
      supplierNote: "с завода",
      arrivedAt: "",
      patternsEnabled: false,
    });
    expect(input.locations).toEqual([{ block: "A", landmark: "", slabsHere: "", areaHereM2: "", pattern: "" }]);
  });

  it("годные строки: плиты без площади (площадь считается), площадь без плит, запятая", () => {
    const r = validateStockRows(
      recs([
        base,
        { ...base, slabs: "", area: "15,75" },
        { ...base, thickness: "1,8", landmark: "3" },
      ]),
      { stones, gridErrors: {} },
    );
    expect(r.reports.map((x) => x.status)).toEqual(["add", "add", "add"]);
    expect(r.reports[0].label).toBe("оникс МЕДОВЫЙ · A");
    const [a, b, c] = r.valid;
    expect(a.stoneTypeId).toBe("st1");
    expect(a.stoneName).toBe("Оникс медовый");
    expect(a.data.stoneType).toEqual({ kind: "existing", id: "st1" });
    expect(a.data.slabsTotal).toBe(10);
    expect(a.data.areaTotalM2).toBeCloseTo(10 * 2.8 * 1.6, 2);
    expect(a.data.areaManual).toBe(false);
    expect(b.data.slabsTotal).toBeNull();
    expect(b.data.areaTotalM2).toBe(15.75);
    expect(c.data.thicknessMm).toBe(1.8);
    expect(c.data.locations[0]).toMatchObject({ block: "A", landmark: "3" });
  });

  it("нет камня / камень в архиве / не указан — ошибка; дубли по содержимому не отсеиваются", () => {
    const r = validateStockRows(
      recs([
        { ...base, stone: "Неизвестный" },
        { ...base, stone: "старый" },
        { ...base, stone: "" },
        base,
        base,
      ]),
      { stones, gridErrors: {} },
    );
    expect(r.reports.map((x) => x.status)).toEqual(["error", "error", "error", "add", "add"]);
    expect(r.reports[0].reason).toContain(t.stoneNotFound("Неизвестный"));
    expect(r.reports[1].reason).toContain(t.stoneArchived("Старый"));
    expect(r.reports[2].reason).toContain(t.stoneRequired);
  });

  it("правила приёмки: нужно плиты или площадь, размер плиты, толщина, блок", () => {
    const r = validateStockRows(
      recs([
        { ...base, slabs: "", area: "" },
        { ...base, length: "" },
        { ...base, thickness: "" },
        { ...base, block: "" },
        { ...base, slabs: "-3" },
      ]),
      { stones, gridErrors: {} },
    );
    expect(r.reports.every((x) => x.status === "error")).toBe(true);
    for (const x of r.reports) expect(x.reason).toBeTruthy();
    expect(r.valid).toEqual([]);
    // Эхо раскладки по локации («м² здесь», сверка суммы) человеку не показываем.
    expect(r.reports[0].reason).not.toMatch(/здесь/);
  });

  it("сетка склада: ошибка блока/ориентира по индексу записи", () => {
    const r = validateStockRows(
      recs([base, { ...base, block: "Z9" }, { ...base, landmark: "77" }]),
      {
        stones,
        gridErrors: { "loc-1-block": "Блока Z9 нет на складе", "loc-2-landmark": "Ориентира 77 нет в блоке A" },
      },
    );
    expect(r.reports.map((x) => x.status)).toEqual(["add", "error", "error"]);
    expect(r.reports[1].reason).toBe("Блока Z9 нет на складе");
    expect(r.reports[2].reason).toBe("Ориентира 77 нет в блоке A");
  });

  it("причины на узбекском", () => {
    const r = validateStockRows(recs([{ ...base, stone: "Yo‘q" }]), { stones, gridErrors: {} }, "uz");
    expect(r.reports[0].reason).toContain(importDict.uz.row.stoneNotFound("Yo‘q"));
  });
});

describe("клиенты", () => {
  it("тип и язык документов: русские/узбекские варианты, пусто — частный и RU", () => {
    expect(parseClientType("")).toBe("B2C");
    expect(parseClientType("Частный")).toBe("B2C");
    expect(parseClientType("физ. лицо")).toBe("B2C");
    expect(parseClientType("Xususiy")).toBe("B2C");
    expect(parseClientType("Компания")).toBe("B2B");
    expect(parseClientType("юр.лицо")).toBe("B2B");
    expect(parseClientType("Kompaniya")).toBe("B2B");
    expect(parseClientType("VIP")).toBeNull();
    expect(parseDocLocale("")).toBe("ru");
    expect(parseDocLocale("RU")).toBe("ru");
    expect(parseDocLocale("uz")).toBe("uz");
    expect(parseDocLocale("O‘zbek")).toBe("uz");
    expect(parseDocLocale("en")).toBeNull();
  });

  it("дедупликация по нормализованному телефону: база и повтор в файле", () => {
    const r = validateClientRows(
      recs([
        { name: "Каримов Азиз", phone: "+998 90 100-00-01", type: "Частный", locale: "RU", note: "" },
        { name: "ООО «Мрамор»", phone: "+998 90 100-00-02", type: "Компания", locale: "UZ", note: "объект" },
        { name: "Повтор Азиза", phone: "998901000001", type: "", locale: "", note: "" },
        { name: "Ривьера", phone: "+998 (90) 111-22-33", type: "", locale: "", note: "" },
      ]),
      { existingPhones: new Map([["998901112233", "ООО «Ривьера Строй»"]]) },
    );
    expect(r.reports.map((x) => x.status)).toEqual(["add", "add", "exists", "exists"]);
    expect(r.reports[2].reason).toBe(t.duplicateRow(2));
    expect(r.reports[3].reason).toBe(t.clientExists("ООО «Ривьера Строй»"));
    expect(r.valid).toEqual([
      expect.objectContaining({ row: 2, name: "Каримов Азиз", type: "B2C", locale: "ru", comment: null }),
      expect.objectContaining({ row: 3, name: "ООО «Мрамор»", type: "B2B", locale: "uz", comment: "объект" }),
    ]);
  });

  it("ошибки: нет телефона, нет имени, неизвестный тип и язык", () => {
    const r = validateClientRows(
      recs([
        { name: "Без телефона", phone: "", type: "", locale: "", note: "" },
        { name: "", phone: "+998 90 100-00-09", type: "", locale: "", note: "" },
        { name: "Странный", phone: "+998 90 100-00-08", type: "VIP", locale: "EN", note: "" },
      ]),
      { existingPhones: new Map() },
    );
    expect(r.reports.map((x) => x.status)).toEqual(["error", "error", "error"]);
    expect(r.reports[2].reason).toBe([t.clientType, t.clientLocale].join("; "));
    expect(r.valid).toEqual([]);
  });
});
