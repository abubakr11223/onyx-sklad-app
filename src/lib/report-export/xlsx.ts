// Тендер ТЗ T-09 — отчёт → .xlsx (exceljs, только сервер). Один лист на
// таблицу + лист «Фильтры». Числа пишутся числами (Excel сам суммирует),
// формат — по типу колонки. Кириллица/узбекская латиница — обычные строки.

import ExcelJS from "exceljs";
import { totalsRow, type ColumnKind, type ReportColumn, type ReportDoc } from "./types";

const NUM_FMT: Record<ColumnKind, string | undefined> = {
  text: undefined,
  int: "#,##0",
  number: "#,##0.0",
  area: "#,##0.000",
  money: "#,##0.00",
  date: undefined,
};

/** Формат числа колонки: сум — без копеек. */
function numFmt(c: ReportColumn): string | undefined {
  if (c.kind === "money" && c.currency === "UZS") return "#,##0";
  return NUM_FMT[c.kind];
}

/** Имя листа Excel: ≤31 символ, без []:*?/\ и уникальное. */
export function sheetName(title: string, used: Set<string>): string {
  const base = title.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 28) || "Sheet";
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 26)} ${i}`;
  used.add(name.toLowerCase());
  return name;
}

export async function reportToXlsx(
  doc: ReportDoc,
  labels: { filters: string; total: string },
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Onyx";
  wb.created = doc.generatedAt;
  const used = new Set<string>();

  for (const t of doc.tables) {
    const ws = wb.addWorksheet(sheetName(t.title, used));
    ws.addRow([t.title]).font = { bold: true, size: 13 };
    const header = ws.addRow(t.columns.map((c) => c.label));
    header.font = { bold: true };
    header.eachCell((cell) => {
      cell.border = { bottom: { style: "thin" } };
    });
    ws.views = [{ state: "frozen", ySplit: header.number }];
    for (const r of t.rows) ws.addRow(t.columns.map((c) => r[c.key] ?? null));
    const footer = totalsRow(t, t.rows, labels.total);
    if (footer) {
      const f = ws.addRow(t.columns.map((c) => footer[c.key] ?? null));
      f.font = { bold: true };
    }
    t.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      const fmt = numFmt(c);
      if (fmt) col.numFmt = fmt;
      const longest = Math.max(
        c.label.length,
        ...t.rows.slice(0, 200).map((r) => String(r[c.key] ?? "").length),
      );
      col.width = Math.min(48, Math.max(10, longest + 2));
    });
  }

  const fs = wb.addWorksheet(sheetName(labels.filters, used));
  fs.addRow([doc.title]).font = { bold: true, size: 13 };
  for (const f of doc.filters) fs.addRow([f.label, f.value]);
  fs.getColumn(1).width = 24;
  fs.getColumn(2).width = 40;

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}
