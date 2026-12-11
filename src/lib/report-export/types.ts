// Тендер ТЗ T-09 — общий слой экспорта отчётов: отчёт = {таблицы (колонки +
// строки), фильтры}. Из него строятся и Excel (xlsx.ts), и печатная страница
// для PDF (/otchety/pechat/[name]). Чистый модуль.

import type { Capabilities } from "@/lib/permissions";

export type ColumnKind = "text" | "int" | "number" | "area" | "money" | "date";

export type ReportColumn = {
  key: string;
  label: string;
  kind: ColumnKind;
  /** Колонка с закупочной ценой/себестоимостью/прибылью — только canSeePurchasePrice. */
  purchase?: boolean;
};

export type CellValue = string | number | null;

export type ReportTable = {
  title: string;
  columns: ReportColumn[];
  rows: Record<string, CellValue>[];
  /** Итоговая строка (необязательно). */
  footer?: Record<string, CellValue>;
  /** Вся таблица — про закупку/прибыль. */
  purchase?: boolean;
  note?: string;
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
      const pick = (r: Record<string, CellValue>) =>
        Object.fromEntries(Object.entries(r).filter(([k]) => keys.has(k)));
      return {
        ...t,
        columns: keep,
        rows: t.rows.map(pick),
        footer: t.footer ? pick(t.footer) : undefined,
      };
    });
  return { ...doc, tables };
}

/** Число ячейки → текст для печати (ru: пробел тысяч, запятая). */
export function formatCell(v: CellValue, kind: ColumnKind, locale: "ru" | "uz" = "ru"): string {
  if (v === null || v === "") return "—";
  if (typeof v === "string") return v;
  const loc = locale === "uz" ? "uz-Latn-UZ" : "ru-RU";
  const digits = kind === "int" ? 0 : kind === "area" ? 1 : kind === "money" ? 2 : 1;
  return new Intl.NumberFormat(loc, { minimumFractionDigits: kind === "money" ? 2 : 0, maximumFractionDigits: digits }).format(v);
}

/** Безопасное имя файла: латиница/цифры/дефис. */
export function exportFileName(name: string, fromISO: string | null, toISO: string | null, ext: string): string {
  const safe = name.replace(/[^a-z0-9-]/gi, "") || "report";
  const range = fromISO && toISO ? `_${fromISO}_${toISO}` : "";
  return `onyx-${safe}${range}.${ext}`;
}
