// Тендер ТЗ T-10 (§4.8.2, §4.8.3) — отчёт по продажам: выручка и валовая
// прибыль за период с разбивкой день…год и сравнением с прошлым периодом,
// виды камня, тип клиента (средний чек по сегменту), менеджеры (сделки,
// сумма, средний чек). Сум и $ — всегда отдельно.

import type { Metadata } from "next";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Card from "@/components/ui/Card";
import { LIST_MAIN } from "@/app/_ui-office/ios";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { previousPeriod } from "@/lib/reports/period";
import { loadSalesReport } from "@/lib/reports/sales";
import { buildSalesDoc, canSeeReport, salesPeriod, segmentLabeler } from "@/lib/report-export/registry";
import { gateReport } from "@/lib/report-export/types";
import type { MoneyCurrency } from "@/lib/clients";
import otchety from "@/i18n/otchety";
import ExportButtons from "../_components/ExportButtons";
import PeriodForm from "../_components/PeriodForm";
import ReportTableView from "../_components/ReportTableView";
import TrendChart from "../_components/TrendChart";
import { ruDate } from "../_components/format";
import { SalesKpis, chartPoints } from "../_components/SalesKpis";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${otchety[await getLocale()].salesTitle} — Onyx` };
}

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
const CURRENCIES: readonly MoneyCurrency[] = ["UZS", "USD"];

export default async function ProdazhiReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [caps, locale, sp] = await Promise.all([getCapabilities(), getLocale(), searchParams]);
  if (!canSeeReport("prodazhi", caps)) {
    return (
      <main className={LIST_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const t = otchety[locale];
  const params = { from: first(sp.from), to: first(sp.to), g: first(sp.g) };
  const period = salesPeriod(params);
  const prev = previousPeriod(period);
  const report = await loadSalesReport(db, {
    period,
    prev,
    canSeePurchasePrice: caps.canSeePurchasePrice,
    segmentLabel: segmentLabeler(locale),
    unknownLabel: t.unknown,
  });
  const doc = gateReport(buildSalesDoc(report, locale), caps);
  const byTitle = (title: string) => doc.tables.find((x) => x.title === title);
  const trendTable = byTitle(t.trendTitle);
  const stones = byTitle(t.topStones);
  const segments = byTitle(t.segmentsTitle);
  const managers = byTitle(t.managersTitle);
  const charted = CURRENCIES.filter((c) => report.trend.some((p) => p.byCurrency[c].count > 0));

  return (
    <main className={LIST_MAIN}>
      <PageHeader
        title={t.salesTitle}
        subtitle={`${t.period(ruDate(period.fromISO), ruDate(period.toISO))} · ${t.vsPrev(`${ruDate(prev.fromISO)} — ${ruDate(prev.toISO)}`)}`}
        actions={
          <ExportButtons name="prodazhi" params={{ from: period.fromISO, to: period.toISO, g: period.gran }} t={t} />
        }
      />
      <PeriodForm period={period} t={t} basePath="/otchety/prodazhi" withGranularity />

      <SalesKpis r={report} locale={locale} t={t} />
      {report.withProfit && <p className="-mt-3 mb-6 px-4 text-[13px] text-ink-2">{t.profitHint(report.costCurrency)}</p>}

      {charted.length > 0 && (
        <section className="mb-6">
          <h2 className="px-4 pb-2 text-[17px] font-semibold text-ink-2">{t.trendTitle}</h2>
          <div className="grid gap-3 xl:grid-cols-2">
            {charted.map((c) => (
              <Card key={c}>
                <TrendChart
                  points={chartPoints({ ...report, withProfit: report.withProfit && c === report.costCurrency }, c)}
                  currency={c}
                  locale={locale}
                  t={t}
                />
              </Card>
            ))}
          </div>
        </section>
      )}

      {stones && <ReportTableView table={stones} locale={locale} t={t} limit={20} id="vidy" />}
      {segments && <ReportTableView table={segments} locale={locale} t={t} id="segmenty" />}
      {managers && <ReportTableView table={managers} locale={locale} t={t} id="menedzhery" />}
      {trendTable && <ReportTableView table={trendTable} locale={locale} t={t} limit={60} id="dinamika" />}
    </main>
  );
}
