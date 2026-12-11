// Тендер ТЗ T-09 — печатная версия отчёта (PDF через «Печать → Сохранить
// как PDF»; PDF-библиотеки в проекте нет). Те же ReportDoc и гейт, что у
// Excel: /api/report/<name>?format=pdf пишет журнал и ведёт сюда.

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import { buttonClass } from "@/components/ui/Button";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { formatTashkentDateTime } from "@/lib/datetime";
import { canSeeReport, isReportName, loadReportDoc } from "@/lib/report-export/registry";
import { formatCell, gateReport, totalsRow, type ReportTable } from "@/lib/report-export/types";
import type { Locale } from "@/lib/i18n/locale";
import { readParams, type SP } from "../../_components/report-ui";
import otchety from "@/i18n/otchety";
import PrintButton from "@/app/otgruzki/[id]/PrintButton";
import AutoPrint from "./AutoPrint";
import "./report-print.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${otchety[await getLocale()].printTitle} — Onyx` };
}


export default async function ReportPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<SP>;
}) {
  const [{ name }, sp, caps, locale] = await Promise.all([params, searchParams, getCapabilities(), getLocale()]);
  if (!isReportName(name)) notFound();
  if (!canSeeReport(name, caps)) {
    return (
      <main className="p-4">
        <NoAccess />
      </main>
    );
  }
  const t = otchety[locale];
  const rp = readParams(sp);
  const doc = gateReport(await loadReportDoc(db, name, rp, caps, locale), caps);
  const q = new URLSearchParams(Object.entries(rp).filter(([, v]) => v) as [string, string][]);
  const back = `/otchety/${name}${q.size ? `?${q.toString()}` : ""}`;

  return (
    <main className="report-print-page min-h-screen bg-travertine px-4 py-4 md:px-8 md:py-6 print:min-h-0 print:bg-marble print:p-0">
      <AutoPrint />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={back} className={buttonClass("ghost", "md")}>
          {t.back}
        </Link>
        <PrintButton />
      </div>
      <header className="mb-4">
        <h1 className="text-[24px] font-bold text-ink print:text-[16pt]">{doc.title}</h1>
        <p className="text-[13px] text-ink-2">
          {doc.filters.map((f) => `${f.label}: ${f.value}`).join(" · ")} ·{" "}
          {t.generatedAt(formatTashkentDateTime(doc.generatedAt))}
        </p>
      </header>
      {doc.tables.map((table) => (
        <PrintTable key={table.key} table={table} locale={locale} total={t.total} />
      ))}
    </main>
  );
}

/** Таблица для печати: все строки, итог внизу, шапка повторяется на каждой странице. */
function PrintTable({ table, locale, total }: { table: ReportTable; locale: Locale; total: string }) {
  if (table.rows.length === 0 || table.columns.length === 0) return null;
  const foot = totalsRow(table, table.rows, total);
  const num = (i: number) => i > 0 && table.columns[i].kind !== "text" && table.columns[i].kind !== "date";
  return (
    <section className="mb-6 break-inside-auto">
      <h2 className="mb-2 text-[17px] font-semibold text-ink print:text-[12pt]">{table.title}</h2>
      <table className="w-full border-collapse text-[13px] print:text-[9pt]">
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={c.key} className={`border-b-2 border-ink/60 px-2 py-1.5 font-semibold text-ink ${num(i) ? "text-right" : "text-left"}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, ri) => (
            <tr key={ri}>
              {table.columns.map((c, i) => (
                <td key={c.key} className={`border-b border-line px-2 py-1 text-ink ${num(i) ? "tnum whitespace-nowrap text-right" : ""}`}>
                  {formatCell(r[c.key], c, locale)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr>
              {table.columns.map((c, i) => (
                <td key={c.key} className={`border-t-2 border-ink/60 px-2 py-1.5 font-semibold text-ink ${num(i) ? "tnum whitespace-nowrap text-right" : ""}`}>
                  {i === 0 ? total : foot[c.key] === null ? "" : formatCell(foot[c.key], c, locale)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </section>
  );
}
