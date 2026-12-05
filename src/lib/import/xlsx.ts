// Импорт из Excel — чтение .xlsx и сборка шаблонов (exceljs, только сервер).
// SheetJS (`xlsx`) не берём: у npm-сборки известные уязвимости.

import ExcelJS from "exceljs";
import importDict from "@/i18n/import";
import {
  IMPORT_COLUMNS,
  REQUIRED_COLUMNS,
  type ImportKind,
} from "@/lib/import/columns";

export interface SheetRows {
  /** Тексты строки заголовка (первая непустая строка листа). */
  headers: string[];
  /** Строки данных после заголовка; полностью пустые отброшены. */
  rows: { row: number; cells: string[] }[];
}

/**
 * Дата ячейки → «ГГГГ-ММ-ДД» (Excel хранит даты как дату, не текст).
 * exceljs переводит серийный номер Excel в Date как полночь UTC, поэтому
 * берём дату по UTC (toISOString), а не по поясу сервера: в поясе с минусом
 * getDate() дал бы предыдущий день (05.12 → 04.12).
 */
function isoDate(d: Date): string {
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

/** Число ячейки → текст без хвостов float («24.690000000000001» → «24.69»). */
function numberText(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(6)));
}

/** Любое значение ячейки exceljs → обрезанный текст. */
export function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return numberText(v);
  if (typeof v === "string") return v.replace(/ /g, " ").trim();
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof Date) return isoDate(v);
  if (typeof v === "object") {
    if ("richText" in v && Array.isArray(v.richText)) {
      return v.richText.map((t) => t.text).join("").replace(/ /g, " ").trim();
    }
    if ("formula" in v || "sharedFormula" in v) {
      const r = (v as ExcelJS.CellFormulaValue).result;
      if (r === undefined || (typeof r === "object" && r !== null && !(r instanceof Date))) {
        return "";
      }
      return cellText(r as ExcelJS.CellValue);
    }
    if ("text" in v && typeof (v as ExcelJS.CellHyperlinkValue).text === "string") {
      return (v as ExcelJS.CellHyperlinkValue).text.trim();
    }
    // CellErrorValue (#N/A …) и прочее — пусто.
    return "";
  }
  return "";
}

/**
 * Первый лист книги → заголовок + строки. Бросает, если файл не .xlsx
 * (вызывающий превращает это в «Не удалось прочитать файл»).
 */
export async function readSheetRows(bytes: Uint8Array): Promise<SheetRows> {
  const wb = new ExcelJS.Workbook();
  // exceljs типизирован под Buffer — Buffer.from без копии (тот же ArrayBuffer).
  await wb.xlsx.load(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) as unknown as ExcelJS.Buffer,
  );
  const ws = wb.worksheets[0];
  if (!ws) return { headers: [], rows: [] };

  let headers: string[] | null = null;
  const rows: { row: number; cells: string[] }[] = [];
  ws.eachRow({ includeEmpty: false }, (r, rowNumber) => {
    // row.values — 1-based массив (индекс 0 пустой).
    const raw = Array.isArray(r.values) ? r.values.slice(1) : [];
    const cells = raw.map((v) => cellText(v as ExcelJS.CellValue));
    if (cells.every((c) => c === "")) return;
    if (headers === null) {
      headers = cells;
      return;
    }
    rows.push({ row: rowNumber, cells });
  });
  return { headers: headers ?? [], rows };
}

// ───────────────────────────── Шаблоны ─────────────────────────────

/** Пример заполнения (данные — как в БД, не переводятся). */
const EXAMPLES: { [K in ImportKind]: (string | number)[][] } = {
  stones: [
    ["Травертин Classic", "травертин", "бежевый", "Светлый, мягкий рисунок", 95],
    ["Оникс Медовый", "оникс", "медовый", "", ""],
  ],
  stock: [
    ["Травертин Classic", 2, 12, "", 280, 160, "A1", "1", "поставщик Ахмад", "15.10.2026"],
    ["Оникс Медовый", 1.8, "", 24.5, 300, 180, "B2", "", "", ""],
  ],
  clients: [
    ["Алиев Тимур", "+998 90 123-45-67", "Частный", "RU", ""],
    ["ООО «Строй Сервис»", "+998 71 200-10-10", "Компания", "UZ", "прораб Рустам"],
  ],
};

/**
 * Колонки, где Excel не должен превращать текст в число (телефон, ориентир,
 * блок) или в дату по своей локали (дата прихода: «05.12.2026» в Excel с
 * американской локалью стал бы 12 мая). Дату разбираем сами.
 */
const TEXT_COLUMNS: Record<ImportKind, readonly string[]> = {
  stones: ["name", "rockType", "color", "description"],
  stock: ["stone", "block", "landmark", "note", "arrivedAt"],
  clients: ["name", "phone", "type", "locale", "note"],
};

const TEMPLATE_FILE: Record<ImportKind, string> = {
  stones: "onyx-kamni.xlsx",
  stock: "onyx-ostatki.xlsx",
  clients: "onyx-klienty.xlsx",
};

export function templateFileName(kind: ImportKind): string {
  return TEMPLATE_FILE[kind];
}

function headerRow(ws: ExcelJS.Worksheet, kind: ImportKind, titles: string[]): void {
  const row = ws.addRow(titles);
  const required = REQUIRED_COLUMNS[kind] as readonly string[];
  IMPORT_COLUMNS[kind].forEach((key, i) => {
    const cell = row.getCell(i + 1);
    cell.font = { bold: required.includes(key) };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDE8E0" } };
  });
}

/**
 * Шаблон .xlsx: лист данных с одной строкой заголовка + лист «Пример»
 * (две заполненные строки и короткие правила). Шаблон всегда на русском:
 * его заполняет персонал на русском (решение владельца), и в узбекском
 * интерфейсе скачивается тот же файл.
 */
export async function buildTemplate(kind: ImportKind): Promise<Uint8Array> {
  const t = importDict.ru;
  const keys = IMPORT_COLUMNS[kind] as readonly string[];
  const cols = t.columns[kind] as Record<string, string>;
  const titles = keys.map((k) => cols[k]);
  const textCols = TEXT_COLUMNS[kind];

  const wb = new ExcelJS.Workbook();
  wb.creator = "Onyx";

  const data = wb.addWorksheet(t.kinds[kind], {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  headerRow(data, kind, titles);
  keys.forEach((key, i) => {
    const col = data.getColumn(i + 1);
    col.width = Math.max(14, titles[i].length + 4);
    if (textCols.includes(key)) col.numFmt = "@";
  });

  const ex = wb.addWorksheet(t.exampleSheet);
  headerRow(ex, kind, titles);
  for (const r of EXAMPLES[kind]) ex.addRow(r);
  keys.forEach((key, i) => {
    ex.getColumn(i + 1).width = Math.max(14, titles[i].length + 4);
    if (textCols.includes(key)) ex.getColumn(i + 1).numFmt = "@";
  });
  ex.addRow([]);
  ex.addRow([t.notesTitle]).getCell(1).font = { bold: true };
  ex.addRow([t.notes.common]);
  if (kind !== "clients") ex.addRow([t.notes.numbers]);
  ex.addRow([t.notes[kind]]);
  if (kind === "stock") ex.addRow([t.notes.arrivedAt]);

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
