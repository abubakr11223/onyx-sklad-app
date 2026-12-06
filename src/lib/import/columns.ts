// Импорт из Excel — колонки шаблонов и сопоставление заголовков. Чистый модуль
// (без БД и exceljs): unit-тестируется отдельно.
//
// Заголовок ищется по тексту, а не по позиции: колонки можно переставить,
// лишние — игнорируются. Сравнение без регистра, без «*», без единицы после
// запятой («Толщина, см *» = «толщина»); принимается и русский, и узбекский
// текст заголовка (src/i18n/import.ts → columns).

import importDict from "@/i18n/import";

export type ImportKind = "stones" | "stock" | "clients";
export const IMPORT_KINDS: readonly ImportKind[] = ["stones", "stock", "clients"];

export function isImportKind(v: unknown): v is ImportKind {
  return typeof v === "string" && (IMPORT_KINDS as readonly string[]).includes(v);
}

/** Колонки каждого вида импорта в порядке шаблона. */
export const IMPORT_COLUMNS = {
  stones: ["name", "rockType", "color", "description", "basePrice"],
  stock: [
    "stone", "thickness", "slabs", "area", "length", "width", "block", "landmark", "note", "arrivedAt",
  ],
  clients: ["name", "phone", "type", "locale", "note"],
} as const satisfies Record<ImportKind, readonly string[]>;

export type ImportColumnKey<K extends ImportKind> = (typeof IMPORT_COLUMNS)[K][number];

/** Обязательные колонки: без них файл не проверяется вовсе. */
export const REQUIRED_COLUMNS: { [K in ImportKind]: readonly ImportColumnKey<K>[] } = {
  stones: ["name", "rockType"],
  stock: ["stone", "thickness", "length", "width", "block"],
  clients: ["name", "phone"],
};

/**
 * Пределы файла. 4 МБ — тело запроса к функции Vercel не больше 4,5 МБ.
 * Строк: каталог и клиенты пишутся быстро — до 10 000; остатки идут через
 * приёмку (~6 запросов на партию) — до 2 000, чтобы запись укладывалась
 * в лимит времени функции.
 */
export const MAX_IMPORT_BYTES = 4 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 10_000;
export const MAX_IMPORT_ROWS_BY_KIND: Record<ImportKind, number> = {
  stones: MAX_IMPORT_ROWS,
  clients: MAX_IMPORT_ROWS,
  stock: 2_000,
};

/**
 * Ключ сравнения заголовка: без регистра, ё = е, без «*», без единицы после
 * запятой и скобок, апострофы узбекского — к одному виду, пробелы схлопнуты.
 */
export function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[‘’'`ʻʼ]/g, "'")
    .replace(/\*/g, "")
    .replace(/\(.*?\)/g, "")
    .split(",")[0]
    .replace(/\s+/g, " ")
    .trim();
}

/** Принимаемые заголовки колонки (ru + uz), уже нормализованные. */
function acceptedHeaders(kind: ImportKind, key: string): string[] {
  const out = new Set<string>();
  for (const loc of ["ru", "uz"] as const) {
    const cols = importDict[loc].columns[kind] as Record<string, string>;
    if (cols[key]) out.add(normalizeHeader(cols[key]));
  }
  return [...out];
}

export interface HeaderMatch {
  /** Ключ колонки → индекс (0-based) в строке заголовка. */
  index: Record<string, number>;
  /** Обязательные колонки, которых нет в файле. */
  missing: string[];
}

/** Сопоставляет строку заголовка с колонками вида импорта. */
export function matchHeaders(kind: ImportKind, headers: readonly string[]): HeaderMatch {
  const norm = headers.map((h) => normalizeHeader(h ?? ""));
  const index: Record<string, number> = {};
  for (const key of IMPORT_COLUMNS[kind]) {
    const accepted = acceptedHeaders(kind, key);
    const at = norm.findIndex((h) => h !== "" && accepted.includes(h));
    if (at >= 0) index[key] = at;
  }
  const missing = (REQUIRED_COLUMNS[kind] as readonly string[]).filter(
    (k) => index[k] === undefined,
  );
  return { index, missing };
}

/** Заголовок колонки из шаблона (ru, без «*») — для сообщений об ошибке. */
export function columnTitle(kind: ImportKind, key: string): string {
  const cols = importDict.ru.columns[kind] as Record<string, string>;
  return (cols[key] ?? key).replace(/\s*\*\s*$/, "");
}

/**
 * Числовая ячейка: «1 234,5» → «1234.5». Пробелы (в т.ч. неразрывные) —
 * разделители разрядов; запятая — десятичная. Остальное отдаёт валидатору
 * как есть (он и скажет «не число»).
 */
export function normalizeNumberCell(raw: string): string {
  const s = raw.replace(/[\s  ]+/g, "");
  return /^\d+(,\d+)?$/.test(s) ? s.replace(",", ".") : s;
}

export interface SheetRecord {
  /** Номер строки в Excel (1-based, как видит человек). */
  row: number;
  values: Record<string, string>;
}

/** Строки листа → записи по ключам колонок. Полностью пустые строки уже отброшены. */
export function toRecords(
  match: HeaderMatch,
  rows: readonly { row: number; cells: readonly string[] }[],
): SheetRecord[] {
  return rows.map((r) => {
    const values: Record<string, string> = {};
    for (const [key, i] of Object.entries(match.index)) {
      values[key] = (r.cells[i] ?? "").replace(/[ \t\u00a0]+/g, " ").trim();
    }
    return { row: r.row, values };
  });
}
