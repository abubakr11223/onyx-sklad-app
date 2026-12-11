// Тендер ТЗ T-10 (§4.8.2, §4.8.3) — отчёт по продажам. Сверху — валюта и
// период, KPI с изменением к прошлому периоду; ниже — разделы вкладками:
// обзор (график + топы), виды камня, клиенты (тип клиента, средний чек),
// менеджеры, по периодам. Сум и $ не складываются — экран в одной валюте.

import type { Metadata } from "next";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Tabs from "@/components/ui/Tabs";
import { LIST_MAIN } from "@/app/_ui-office/ios";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import type { MoneyCurrency } from "@/lib/clients";
import { GRANULARITIES, previousPeriod } from "@/lib/reports/period";
import { averageCheck, deltaPercent, grossProfit, loadSalesReport } from "@/lib/reports/sales";
import {
  REPORT_TABS,
  buildSalesDoc,
  canSeeReport,
  defaultSalesCurrency,
  parseCurrency,
  parseTab,
  reportPeriod,
  segmentLabeler,
} from "@/lib/report-export/registry";
import { gateReport, type ReportTable } from "@/lib/report-export/types";
import otchety from "@/i18n/otchety";
import DataTable from "../_components/DataTable";
import ExportButtons from "../_components/ExportButtons";
import ReportToolbar from "../_components/ReportToolbar";
import Segmented from "../_components/Segmented";
import ShareList from "../_components/ShareList";
import StatCard from "../_components/StatCard";
import TrendChart from "../_components/TrendChart";
import { centsNum, fmtInt, fmtMoney, fmtMoneyCompact, ruDate } from "../_components/format";
import { hrefWith } from "../_components/href";
import { initialSort, readParams, tableLabels, type SP } from "../_components/report-ui";
import { chartLabels, trendSeries } from "../_components/sales-view";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${otchety[await getLocale()].salesTitle} — Onyx` };
}

const PATH = "/otchety/prodazhi";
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
  const params = readParams(sp);
  const tab = parseTab("prodazhi", params.tab);
  const resolved = reportPeriod("prodazhi", params);
  const { period } = resolved;
  const prev = previousPeriod(period);
  const report = await loadSalesReport(db, {
    period,
    prev,
    canSeePurchasePrice: caps.canSeePurchasePrice,
    segmentLabel: segmentLabeler(locale),
    unknownLabel: t.unknown,
  });
  const active = CURRENCIES.filter((c) => report.totals[c].count > 0 || report.prevTotals[c].count > 0);
  const wanted = parseCurrency(params.cur);
  const cur = wanted && (active.length === 0 || active.includes(wanted)) ? wanted : defaultSalesCurrency(report);
  const doc = gateReport(buildSalesDoc(report, locale, cur), caps);
  const table = (key: string) => doc.tables.find((x) => x.key === key);

  const query = {
    tab: tab === "obzor" ? null : tab,
    cur: params.cur ? cur : null,
    p: params.p ? resolved.preset : null,
    from: resolved.preset === "custom" ? period.fromISO : null,
    to: resolved.preset === "custom" ? period.toISO : null,
    g: params.g ? period.gran : null,
  };
  const a = report.totals[cur];
  const p = report.prevTotals[cur];
  const money = (c: bigint | null) => fmtMoney(centsNum(c), cur, locale);
  const moneyShort = (c: bigint | null) => fmtMoneyCompact(centsNum(c), cur, locale);
  const prevRange = t.prevRange(`${ruDate(prev.fromISO)} — ${ruDate(prev.toISO)}`);
  const vsPrev = p.count > 0 ? undefined : t.noPrev;
  const profit = grossProfit(a);
  const profitHere = report.withProfit && cur === report.costCurrency && a.costedCount > 0;
  const sort = tab === "obzor" || tab === "periody" ? null : { key: "revenue", dir: "desc" as const };
  const labels = tableLabels(t);
  const granNav = (
    <Segmented
      label={t.granularity}
      items={GRANULARITIES.map((g) => ({ href: hrefWith(PATH, query, { g }), label: t.gran[g], active: g === period.gran }))}
    />
  );
  const top = (x: ReportTable | undefined, n: number) =>
    (x?.rows ?? [])
      .slice()
      .sort((r1, r2) => Number(r2.revenue ?? 0) - Number(r1.revenue ?? 0))
      .slice(0, n)
      .map((r) => ({
        label: String(r.label ?? ""),
        value: fmtMoney(Number(r.revenue ?? 0), cur, locale),
        meta: r.share === null ? undefined : `${String(r.share).replace(".", ",")} %`,
        share: Number(r.share ?? 0) / 100,
      }));
  const current = table(tab);

  return (
    <main className={LIST_MAIN}>
      <PageHeader
        title={t.salesTitle}
        subtitle={
          <>
            {`${ruDate(period.fromISO)} — ${ruDate(period.toISO)}`}
            <span className="text-ink-3" title={prevRange}>
              {` · ${t.vsPrevShort}: ${ruDate(prev.fromISO)} — ${ruDate(prev.toISO)}`}
            </span>
          </>
        }
        actions={
          <ExportButtons
            name="prodazhi"
            params={{ ...query, tab, cur, g: period.gran, sort: sort?.key, dir: sort?.dir }}
            labels={{ excel: t.excel, pdf: t.pdf }}
          />
        }
      />

      <ReportToolbar path={PATH} query={query} t={t} cur={cur} currencies={active.length > 1 ? active : []} period={resolved} />

      <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label={t.revenue}
          value={money(a.revenue)}
          compact={moneyShort(a.revenue)}
          delta={deltaPercent(a.revenue, p.revenue)}
          meta={vsPrev}
        />
        {report.withProfit &&
          (profitHere ? (
            <StatCard
              label={t.profit}
              value={money(profit)}
              compact={moneyShort(profit)}
              delta={deltaPercent(profit ?? 0n, grossProfit(p) ?? 0n)}
              meta={vsPrev}
              info={`${t.infoProfit(report.costCurrency)} ${t.infoCoverage(a.costedCount, a.count)}`}
              infoLabel={t.info}
            />
          ) : (
            <StatCard
              label={t.profit}
              value={t.noData}
              muted
              info={cur !== report.costCurrency ? t.infoProfitOther(report.costCurrency) : t.infoCoverage(0, a.count)}
              infoLabel={t.info}
            />
          ))}
        <StatCard
          label={t.avgCheck}
          value={money(averageCheck(a))}
          compact={moneyShort(averageCheck(a))}
          delta={deltaPercent(averageCheck(a) ?? 0n, averageCheck(p) ?? 0n)}
          meta={vsPrev}
        />
        <StatCard
          label={t.salesKpi}
          value={fmtInt(a.count, locale)}
          delta={deltaPercent(BigInt(a.count), BigInt(p.count))}
          meta={vsPrev}
        />
      </section>

      <Tabs
        className="mb-4"
        label={t.tablesLabel}
        items={REPORT_TABS.prodazhi.map((x) => ({
          href: hrefWith(PATH, { ...query, sort: null, dir: null }, { tab: x.key === "obzor" ? null : x.key }),
          label: x.key === "vidy" ? t.tabs.vidyS : t.tabs[x.key],
          active: x.key === tab,
        }))}
      />

      {tab === "obzor" ? (
        <div className="grid gap-3">
          <section className="min-w-0 rounded-card bg-marble px-4 py-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">{t.trendTitle}</h2>
              {granNav}
            </div>
            <TrendChart key={`${cur}-${period.gran}-${period.fromISO}`} series={[trendSeries(report, cur, locale)]} locale={locale} labels={chartLabels(t)} />
          </section>
          <div className="grid items-start gap-3 xl:grid-cols-2">
            <ShareList title={t.topStones} items={top(table("vidy"), 5)} more={{ href: hrefWith(PATH, query, { tab: "vidy" }), label: t.seeAll }} />
            <ShareList
              title={t.managersTitle}
              items={top(table("menedzhery"), 5)}
              more={{ href: hrefWith(PATH, query, { tab: "menedzhery" }), label: t.seeAll }}
            />
          </div>
        </div>
      ) : (
        current && (
          <section>
            {tab === "periody" && <div className="mb-3">{granNav}</div>}
            <DataTable
              key={`${tab}-${cur}-${period.gran}`}
              table={current}
              locale={locale}
              labels={labels}
              searchable={tab === "vidy" || tab === "menedzhery"}
              primary="revenue"
              initialSort={initialSort(sp, sort)}
              empty={t.empty}
              pageSize={tab === "periody" ? 31 : 15}
            />
          </section>
        )
      )}
    </main>
  );
}
