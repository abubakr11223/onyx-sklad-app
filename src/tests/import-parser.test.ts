// Импорт из Excel — разбор файла: заголовки (RU/UZ, регистр, «*», порядок),
// числа с запятой/точкой, пустые строки, ошибки файла, шаблон.
import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import importDict from "@/i18n/import";
import {
  IMPORT_KINDS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  MAX_IMPORT_ROWS_BY_KIND,
  IMPORT_COLUMNS,
  columnTitle,
  matchHeaders,
  normalizeHeader,
  normalizeNumberCell,
  type ImportKind,
} from "@/lib/import/columns";
import { buildTemplate, cellText, readSheetRows, templateFileName } from "@/lib/import/xlsx";
import { parseImportFile } from "@/lib/import/run";

async function xlsx(rows: (string | number | null)[][], sheet = "Лист1"): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  rows.forEach((r, i) => {
    // null-строка = полностью пустая строка Excel
    if (r.length > 0) ws.getRow(i + 1).values = r.map((c) => (c === null ? undefined : c)) as ExcelJS.CellValue[];
  });
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const RU_CLIENT_HEADERS = ["Имя или компания *", "Телефон *", "Тип", "Язык документов", "Примечание"];

describe("normalizeNumberCell — запятая и точка", () => {
  it.each([
    ["12,5", "12.5"],
    ["12.5", "12.5"],
    ["1 234,5", "1234.5"],
    ["1 234,75", "1234.75"],
    ["  3 ", "3"],
    ["", ""],
    ["abc", "abc"],
  ])("%j → %j", (raw, want) => {
    expect(normalizeNumberCell(raw)).toBe(want);
  });
});

describe("заголовки", () => {
  it("normalizeHeader: регистр, «*», единицы после запятой, ё", () => {
    expect(normalizeHeader("  ТОЛЩИНА, см * ")).toBe("толщина");
    expect(normalizeHeader("Телефон*")).toBe("телефон");
    expect(normalizeHeader("Mo’ljal")).toBe(normalizeHeader("Mo‘ljal"));
  });

  it("русские заголовки шаблона находятся в любом порядке и регистре", () => {
    const m = matchHeaders("clients", ["примечание", "ТЕЛЕФОН", "имя или компания", "тип", "язык документов"]);
    expect(m.missing).toEqual([]);
    expect(m.index).toMatchObject({ note: 0, phone: 1, name: 2, type: 3, locale: 4 });
  });

  it("узбекские заголовки тоже принимаются", () => {
    for (const kind of IMPORT_KINDS) {
      const uzHeaders = Object.values(importDict.uz.columns[kind] as Record<string, string>);
      const m = matchHeaders(kind, uzHeaders);
      expect(m.missing, kind).toEqual([]);
      expect(Object.keys(m.index).length).toBe(uzHeaders.length);
    }
  });

  it("нет обязательной колонки → missing", () => {
    const m = matchHeaders("stock", ["Вид камня", "Толщина, см", "Плит, шт"]);
    expect(m.missing).toEqual(expect.arrayContaining(["length", "width", "block"]));
    expect(m.missing).not.toContain("stone");
  });
});

describe("cellText", () => {
  it("числа, даты, rich text, формулы, ошибки", () => {
    expect(cellText(12.5)).toBe("12.5");
    expect(cellText(0.1 + 0.2)).toBe("0.3");
    expect(cellText(null)).toBe("");
    expect(cellText(true)).toBe("1");
    expect(cellText(new Date(Date.UTC(2026, 11, 5)))).toBe("2026-12-05");
    expect(cellText({ richText: [{ text: "Оникс " }, { text: "белый" }] })).toBe("Оникс белый");
    expect(cellText({ formula: "A1*2", result: 4 } as ExcelJS.CellValue)).toBe("4");
    expect(cellText({ text: "сайт", hyperlink: "https://x" })).toBe("сайт");
    expect(cellText({ error: "#N/A" } as ExcelJS.CellValue)).toBe("");
  });
});

describe("readSheetRows / parseImportFile", () => {
  it("пустые строки пропускаются, номера строк — как в Excel, ячейки обрезаны", async () => {
    const bytes = await xlsx([
      [],
      RU_CLIENT_HEADERS,
      ["  Каримов   Азиз ", "+998 90 100-00-01", "", "", ""],
      [],
      [null, null, null],
      ["ООО «Мрамор»", "+998 90 100-00-02", "Компания", "UZ", "  объект "],
    ]);
    const sheet = await readSheetRows(bytes);
    expect(sheet.headers.slice(0, 2)).toEqual(["Имя или компания *", "Телефон *"]);
    expect(sheet.rows.map((r) => r.row)).toEqual([3, 6]);

    const parsed = await parseImportFile("clients", bytes);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.records).toHaveLength(2);
    expect(parsed.records[0]).toEqual({
      row: 3,
      values: { name: "Каримов Азиз", phone: "+998 90 100-00-01", type: "", locale: "", note: "" },
    });
    expect(parsed.records[1].values.note).toBe("объект");
  });

  it("строка, заполненная только в чужой колонке, считается пустой", async () => {
    const bytes = await xlsx([
      [...RU_CLIENT_HEADERS, "Мои заметки"],
      ["", "", "", "", "", "что-то своё"],
      ["Азиз", "+998 90 100-00-01"],
    ]);
    const parsed = await parseImportFile("clients", bytes);
    expect(parsed.ok && parsed.records.map((r) => r.row)).toEqual([3]);
  });

  it("числа из Excel (числовые ячейки) и текст с запятой читаются одинаково", async () => {
    const bytes = await xlsx([
      ["Вид камня *", "Толщина, см *", "Плит, шт", "Площадь, м²", "Длина плиты, см *", "Ширина плиты, см *", "Блок *"],
      ["Оникс", 2, 10, 12.5, 280, 160, "A"],
      ["Оникс", "2", "10", "12,5", "280", "160", "A"],
    ]);
    const parsed = await parseImportFile("stock", bytes);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const [a, b] = parsed.records;
    expect(normalizeNumberCell(a.values.area)).toBe("12.5");
    expect(normalizeNumberCell(b.values.area)).toBe("12.5");
    expect(a.values.thickness).toBe("2");
  });

  it("ошибки файла: пустой, не xlsx, слишком большой, нет колонок, только заголовок, > 10 000 строк", async () => {
    const e = importDict.ru.fileErr;
    expect(await parseImportFile("clients", new Uint8Array())).toEqual({ ok: false, error: e.noFile });
    expect(await parseImportFile("clients", new Uint8Array(MAX_IMPORT_BYTES + 1))).toEqual({
      ok: false,
      error: e.tooBig,
    });
    expect(await parseImportFile("clients", new TextEncoder().encode("name;phone\n"))).toEqual({
      ok: false,
      error: e.unreadable,
    });

    const noPhone = await parseImportFile("clients", await xlsx([["Имя или компания", "Примечание"], ["А", ""]]));
    expect(noPhone).toEqual({ ok: false, error: e.missingColumns("«Телефон»") });

    expect(await parseImportFile("clients", await xlsx([RU_CLIENT_HEADERS]))).toEqual({
      ok: false,
      error: e.empty,
    });

    const many: (string | number)[][] = [RU_CLIENT_HEADERS];
    for (let i = 0; i <= MAX_IMPORT_ROWS; i++) many.push([`К${i}`, `+99890${String(i).padStart(7, "0")}`]);
    const tooMany = await parseImportFile("clients", await xlsx(many));
    expect(tooMany).toEqual({ ok: false, error: e.tooManyRows(MAX_IMPORT_ROWS + 1, MAX_IMPORT_ROWS) });
  }, 30_000);

  it("остатки: не больше 2 000 строк за раз", async () => {
    const max = MAX_IMPORT_ROWS_BY_KIND.stock;
    expect(max).toBe(2_000);
    const headers = IMPORT_COLUMNS.stock.map((k) => columnTitle("stock", k));
    const rows: (string | number)[][] = [headers];
    for (let i = 0; i <= max; i++) rows.push(headers.map((_, j) => (j === 0 ? `Камень ${i}` : "1")));
    const r = await parseImportFile("stock", await xlsx(rows));
    expect(r).toEqual({ ok: false, error: importDict.ru.fileErr.tooManyRows(max + 1, max) });
  }, 30_000);

  it("ошибки файла на узбекском", async () => {
    const r = await parseImportFile("clients", new Uint8Array(), "uz");
    expect(r).toEqual({ ok: false, error: importDict.uz.fileErr.noFile });
  });
});

describe("шаблон", () => {
  it.each(IMPORT_KINDS)("%s: русский заголовок + лист «Пример», заголовки распознаются", async (kind) => {
    const bytes = await buildTemplate(kind as ImportKind);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toContain("Пример");

    const sheet = await readSheetRows(bytes);
    expect(sheet.headers).toEqual(Object.values(importDict.ru.columns[kind] as Record<string, string>));
    expect(matchHeaders(kind as ImportKind, sheet.headers).missing).toEqual([]);
    // Лист данных пуст — пустой шаблон не импортирует ничего.
    expect(sheet.rows).toEqual([]);
    expect(templateFileName(kind as ImportKind)).toMatch(/^onyx-[a-z]+\.xlsx$/);
  });

  it("примеры из шаблона проходят разбор (лист «Пример» — те же колонки)", async () => {
    const bytes = await buildTemplate("clients");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    const ex = wb.getWorksheet("Пример")!;
    const header = (ex.getRow(1).values as ExcelJS.CellValue[]).slice(1).map(cellText);
    expect(matchHeaders("clients", header).missing).toEqual([]);
  });
});

describe("остатки: «Дата прихода»", () => {
  const STOCK_REQUIRED = ["Вид камня *", "Толщина, см *", "Длина плиты, см *", "Ширина плиты, см *", "Блок *"];

  /** Книга с колонкой даты: значение ячейки как есть (Date, число с форматом, текст). */
  async function dateBook(cells: { value: ExcelJS.CellValue; numFmt?: string }[]): Promise<Uint8Array> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Остатки");
    ws.addRow([...STOCK_REQUIRED, "Дата прихода"]);
    cells.forEach((c, i) => {
      const row = ws.getRow(i + 2);
      row.values = ["Оникс", 2, 280, 160, "A"];
      const cell = row.getCell(6);
      cell.value = c.value;
      if (c.numFmt) cell.numFmt = c.numFmt;
      row.commit();
    });
    return new Uint8Array(await wb.xlsx.writeBuffer());
  }

  it("колонка необязательна: заголовок «Дата прихода» и узбекский «Kelgan sana»", () => {
    expect(importDict.ru.columns.stock.arrivedAt).toBe("Дата прихода");
    expect(importDict.uz.columns.stock.arrivedAt).toBe("Kelgan sana");
    expect(matchHeaders("stock", [...STOCK_REQUIRED, "Kelgan sana"]).index.arrivedAt).toBe(5);
    expect(matchHeaders("stock", [...STOCK_REQUIRED, "дата ПРИХОДА"]).index.arrivedAt).toBe(5);
    const without = matchHeaders("stock", STOCK_REQUIRED);
    expect(without.missing).toEqual([]);
    expect(without.index.arrivedAt).toBeUndefined();
  });

  it("настоящая дата-ячейка Excel → ГГГГ-ММ-ДД в любом поясе сервера (05.12.2026 не становится 04.12)", async () => {
    const bytes = await dateBook([
      // Как exceljs/Excel хранят дату: полночь UTC.
      { value: new Date(Date.UTC(2026, 11, 5)) },
      // Серийный номер Excel (46361 = 05.12.2026) с форматом даты — так приходят файлы из Excel.
      { value: 46361, numFmt: "dd.mm.yyyy" },
      // Дата со временем поздно вечером — день тот же.
      { value: new Date(Date.UTC(2026, 11, 5, 23, 59)), numFmt: "dd.mm.yyyy hh:mm" },
      { value: new Date(Date.UTC(2026, 0, 1)), numFmt: "dd.mm.yyyy" },
    ]);
    const prevTz = process.env.TZ;
    try {
      for (const tz of ["UTC", "Asia/Tashkent", "America/Los_Angeles", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
        process.env.TZ = tz;
        const parsed = await parseImportFile("stock", bytes);
        expect(parsed.ok, tz).toBe(true);
        if (!parsed.ok) return;
        expect(parsed.records.map((r) => r.values.arrivedAt), tz).toEqual([
          "2026-12-05",
          "2026-12-05",
          "2026-12-05",
          "2026-01-01",
        ]);
      }
    } finally {
      if (prevTz === undefined) delete process.env.TZ;
      else process.env.TZ = prevTz;
    }
  });

  it("текстовая дата читается как есть (разбирает проверка строк)", async () => {
    const bytes = await dateBook([
      { value: "05.12.2026" },
      { value: "5.12.2026" },
      { value: " 2026-12-05 " },
      { value: null },
    ]);
    const parsed = await parseImportFile("stock", bytes);
    expect(parsed.ok && parsed.records.map((r) => r.values.arrivedAt)).toEqual([
      "05.12.2026",
      "5.12.2026",
      "2026-12-05",
      "",
    ]);
  });

  it("шаблон: колонка после «Примечание», текстовый формат, пример с датой и пометкой «пусто — сегодня»", async () => {
    const keys = IMPORT_COLUMNS.stock as readonly string[];
    expect(keys.indexOf("arrivedAt")).toBe(keys.indexOf("note") + 1);
    const bytes = await buildTemplate("stock");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    const col = keys.indexOf("arrivedAt") + 1;

    const data = wb.worksheets[0];
    expect(cellText(data.getRow(1).getCell(col).value)).toBe("Дата прихода");
    // Не обязательная — заголовок не жирный.
    expect(data.getRow(1).getCell(col).font?.bold).toBeFalsy();
    // Текст: Excel не переделает «05.12.2026» в дату по своей локали.
    expect(data.getColumn(col).numFmt).toBe("@");

    const ex = wb.getWorksheet("Пример")!;
    expect(cellText(ex.getRow(1).getCell(col).value)).toBe("Дата прихода");
    expect(cellText(ex.getRow(2).getCell(col).value)).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    expect(cellText(ex.getRow(3).getCell(col).value)).toBe("");
    const texts: string[] = [];
    ex.eachRow((r) => texts.push(cellText(r.getCell(1).value)));
    expect(texts).toContain(importDict.ru.notes.arrivedAt);
    expect(importDict.ru.notes.arrivedAt).toContain("пусто — сегодня");
  });
});
