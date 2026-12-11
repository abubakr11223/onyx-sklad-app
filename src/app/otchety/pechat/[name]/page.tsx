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
import { gateReport } from "@/lib/report-export/types";
import otchety from "@/i18n/otchety";
import PrintButton from "@/app/otgruzki/[id]/PrintButton";
import ReportTableView from "../../_components/ReportTableView";
import AutoPrint from "./AutoPrint";
import "./report-print.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${otchety[await getLocale()].printTitle} — Onyx` };
}

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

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
  const doc = gateReport(
    await loadReportDoc(db, name, { from: first(sp.from), to: first(sp.to), g: first(sp.g) }, caps, locale),
    caps,
  );
  const back = `/otchety/${name}?${new URLSearchParams(
    Object.entries({ from: first(sp.from), to: first(sp.to), g: first(sp.g) }).filter(([, v]) => v),
  ).toString()}`;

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
      {doc.tables.map((table, i) => (
        <ReportTableView key={i} table={table} locale={locale} t={t} />
      ))}
    </main>
  );
}
