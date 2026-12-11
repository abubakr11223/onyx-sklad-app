// Тендер ТЗ T-09 — общий слой экспорта отчётов: отчёт = {таблицы (колонки +
// строки), фильтры}. Из него строятся и Excel (xlsx.ts), и таблицы на экране
// (DataTable), и печатная страница для PDF (/otchety/pechat/[name]).
// Чистый модуль: без БД и next.

import type { Capabilities } from "@/lib/permissions";
import type { MoneyCurrency } from "@/lib/clients";
import { MONEY_MINUS, formatMoneyNumber } from "@/lib/money";

export type ColumnKind = "text" | "int" | "number" | "area" | "money" | "date";

export type ReportColumn = {
  key: string;
  label: string;
  kind: ColumnKind;
  /** Валюта денежной колонки (одна валюта на колонку, сум и $ не смешиваются). */
  currency?: MoneyCurrency;
  /** Колонка с закупочной ценой/себестоимостью/прибылью — только canSeePurchasePrice. */
  purchase?: boolean;
  /** Строка «Итого» суммирует колонку. */
  total?: boolean;
};

export type CellValue = string | number | null;
export type ReportRow = Record<string, CellValue>;

export type ReportTable = {
  /** Ключ раздела (вкладка страницы и ?section= экспорта). */
  key: string;
  title: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** Вся таблица — про закупку/прибыль. */
  purchase?: boolean;
};

export type ReportDoc = {
  name: string;
  title: string;
  filters: { label: string; value: string }[];
  tables: ReportTable[];
  generatedAt: Date;
  /** Период отчёта (для имени файла). */
  range?: { fromISO: string; toISO: string };
};

/**
 * Убрать всё закупочное, если у пользователя нет права. Второй рубеж после
 * загрузчиков (они уже обнуляют себестоимость): колонка не попадёт в файл,
 * даже если её забыли обнулить выше.
 */
export function gateReport(doc: ReportDoc, caps: Pick<Capabilities, "canSeePurchasePrice">): ReportDoc {
  if (caps.canSeePurchasePrice) return doc;
  const tables = doc.tables
    .filter((t) => !t.purchase)
    .map((t) => {
      const keep = t.columns.filter((c) => !c.purchase);
      const keys = new Set(keep.map((c) => c.key));
      const pick = (r: ReportRow) => Object.fromEntries(Object.entries(r).filter(([k]) => keys.has(k)));
      return { ...t, columns: keep, rows: t.rows.map(pick) };
    });
  return { ...doc, tables };
}

/** Строка «Итого»: суммы колонок с total, первая колонка — подпись. */
export function totalsRow(table: Pick<ReportTable, "columns">, rows: readonly ReportRow[], label: string): ReportRow | null {
  if (!table.columns.some((c) => c.total) || rows.length === 0) return null;
  const out: ReportRow = {};
  table.columns.forEach((c, i) => {
    if (i === 0) out[c.key] = label;
    else if (c.total) {
      const s = rows.reduce((n, r) => n + (typeof r[c.key] === "number" ? (r[c.key] as number) : 0), 0);
      out[c.key] = Math.round(s * 1000) / 1000;
    } else out[c.key] = null;
  });
  return out;
}

export type SortDir = "asc" | "desc";

/** Сортировка строк по колонке: числа — числами, текст — по-русски; null — в конце. */
export function sortRows(rows: readonly ReportRow[], key: string, dir: SortDir): ReportRow[] {
  const k = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    if (x === null || x === undefined || x === "") return y === null || y === undefined || y === "" ? 0 : 1;
    if (y === null || y === undefined || y === "") return -1;
    if (typeof x === "number" && typeof y === "number") return (x - y) * k;
    return String(x).localeCompare(String(y), "ru", { numeric: true }) * k;
  });
}

/** Оставить разделы (таблицы) по ключам; пустой список — весь отчёт. */
export function selectTables(doc: ReportDoc, keys: readonly string[]): ReportDoc {
  if (keys.length === 0) return doc;
  return { ...doc, tables: doc.tables.filter((t) => keys.includes(t.key)) };
}

/** Применить сортировку ?sort=&dir= к таблице, если такая колонка есть. */
export function applySort(doc: ReportDoc, sort: string | null | undefined, dir: string | null | undefined): ReportDoc {
  if (!sort) return doc;
  const d: SortDir = dir === "asc" ? "asc" : "desc";
  return {
    ...doc,
    tables: doc.tables.map((t) => (t.columns.some((c) => c.key === sort) ? { ...t, rows: sortRows(t.rows, sort, d) } : t)),
  };
}

const LOC = { ru: "ru-RU", uz: "uz-Latn-UZ" } as const;

/**
 * Число ячейки → текст (таблица на экране, печать / PDF). Деньги — по единому
 * правилу приложения (src/lib/money.ts): сум — без копеек; $ — без центов у
 * целой суммы, иначе ровно 2 знака («1 234,56», не «1 235»); минус — «−».
 * Валюта — в шапке колонки, поэтому здесь только число. Площадь — одна
 * десятая. Числовые ячейки Excel этим не форматируются — они остаются числами.
 */
export function formatCell(v: CellValue | undefined, col: Pick<ReportColumn, "kind" | "currency">, locale: "ru" | "uz" = "ru"): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") return v;
  if (col.kind === "money" && col.currency) {
    const body = formatMoneyNumber(v, col.currency);
    // «−0» не показываем: минус только когда после округления осталась сумма.
    const zero = col.currency === "USD" ? Math.round(Math.abs(v) * 100) === 0 : Math.round(Math.abs(v)) === 0;
    return v < 0 && !zero ? `${MONEY_MINUS}${body}` : body;
  }
  const digits = col.kind === "area" || col.kind === "number" ? 1 : 0;
  return new Intl.NumberFormat(LOC[locale], {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(v);
}

/** Безопасное имя файла: латиница/цифры/дефис. */
export function exportFileName(name: string, fromISO: string | null, toISO: string | null, ext: string): string {
  const safe = name.replace(/[^a-z0-9-]/gi, "") || "report";
  const range = fromISO && toISO ? `_${fromISO}_${toISO}` : "";
  return `onyx-${safe}${range}.${ext}`;
}
