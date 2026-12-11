// Тендер ТЗ T-08 (§4.8.1) — отчёт по складу. Сверху — KPI остатков на
// сегодня (закупка — только canSeePurchasePrice), ниже — разделы вкладками:
// обзор, по видам, по блокам, неликвид, оборачиваемость и бой (за период).
// Цифры — те же загрузчики и та же сборка таблиц, что у Excel/PDF.

import type { Metadata } from "next";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Tabs from "@/components/ui/Tabs";
import { LIST_MAIN } from "@/app/_ui-office/ios";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { todayTashkentISO } from "@/lib/datetime";
import type { MoneyCurrency } from "@/lib/clients";
import { loadWarehouseReport } from "@/lib/reports/warehouse";
import {
  PERIOD_TABS,
  REPORT_TABS,
  buildWarehouseDoc,
  canSeeReport,
  parseCurrency,
  parseTab,
  reportPeriod,
} from "@/lib/report-export/registry";
import { gateReport } from "@/lib/report-export/types";
import otchety from "@/i18n/otchety";
import DataTable from "../_components/DataTable";
import ExportButtons from "../_components/ExportButtons";
import InfoTip from "../_components/InfoTip";
import ReportToolbar from "../_components/ReportToolbar";
import ShareList from "../_components/ShareList";
import StatCard from "../_components/StatCard";
import { fmtArea, fmtInt, fmtMoney, fmtMoneyCompact, ruDate } from "../_components/format";
import { hrefWith } from "../_components/href";
import { initialSort, readParams, tableLabels, type SP } from "../_components/report-ui";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${otchety[await getLocale()].warehouseTitle} — Onyx` };
}

const PATH = "/otchety/sklad";

export default async function SkladReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [caps, locale, sp] = await Promise.all([getCapabilities(), getLocale(), searchParams]);
  if (!canSeeReport("sklad", caps)) {
    return (
      <main className={LIST_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const t = otchety[locale];
  const params = readParams(sp);
  const tab = parseTab("sklad", params.tab);
  const now = new Date();
  const resolved = reportPeriod("sklad", params, now);
  const { period } = resolved;
  const report = await loadWarehouseReport(db, { period, canSeePurchasePrice: caps.canSeePurchasePrice, now });
  const total = report.stock.total;
  const catalog = report.catalogCurrency;
  const other: MoneyCurrency = catalog === "UZS" ? "USD" : "UZS";
  const hintOf = (c: MoneyCurrency) => (c === "UZS" ? total.hintUzs : total.hintUsd);
  const currencies: MoneyCurrency[] = hintOf(other) > 0 ? [catalog, other] : [catalog];
  const wanted = parseCurrency(params.cur);
  const cur = wanted && currencies.includes(wanted) ? wanted : catalog;
  const doc = gateReport(buildWarehouseDoc(report, period, locale, cur, now), caps);
  const table = (key: string) => doc.tables.find((x) => x.key === key);
  const withPeriod = PERIOD_TABS.sklad.includes(tab);

  // Текущее состояние ссылок: раздел, валюта, период (сортировка — у таблицы).
  const query = {
    tab: tab === "obzor" ? null : tab,
    cur: params.cur ? cur : null,
    p: resolved.preset === "quarter" && !params.p ? null : resolved.preset,
    from: resolved.preset === "custom" ? period.fromISO : null,
    to: resolved.preset === "custom" ? period.toISO : null,
  };
  const money = (n: number) => fmtMoney(n, cur, locale);
  const moneyShort = (n: number) => fmtMoneyCompact(n, cur, locale);
  const sameCur = cur === catalog;
  const deadArea = report.dead.reduce((n, d) => n + d.slice.areaM2, 0);
  const hint = hintOf(cur);
  const noPrice = (a: number) => (a > 0.0005 ? `${t.infoPrices} ${t.areaNoPrice(fmtArea(a, locale))}.` : t.infoPrices);
  const labels = tableLabels(t);

  const current = table(tab === "obzor" ? "vidy" : tab);
  const valueKey = sameCur ? "base" : hint > 0 ? "hint" : "area";
  const mainKey = current?.columns.some((c) => c.key === valueKey) ? valueKey : "area";
  const sort = tab === "obzor" ? null : defaultSort(tab, mainKey);

  return (
    <main className={LIST_MAIN}>
      <PageHeader
        title={t.warehouseTitle}
        subtitle={withPeriod ? `${ruDate(period.fromISO)} — ${ruDate(period.toISO)}` : t.asOf(ruDate(todayTashkentISO(now)))}
        actions={<ExportButtons name="sklad" params={{ ...query, tab, sort: sort?.key, dir: sort?.dir }} labels={{ excel: t.excel, pdf: t.pdf }} />}
      />

      <ReportToolbar path={PATH} query={query} t={t} cur={cur} currencies={currencies} period={withPeriod ? resolved : null} />

      <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label={t.stockArea}
          value={fmtArea(total.areaM2, locale)}
          meta={`${t.slabs(fmtInt(total.slabs, locale))} · ${t.pieces(total.pieces)}`}
        />
        {sameCur && report.withPurchase && (
          <StatCard
            label={t.valuePurchase}
            value={money(total.purchase)}
            compact={moneyShort(total.purchase)}
            info={noPrice(total.areaNoPurchase)}
            infoLabel={t.info}
          />
        )}
        {sameCur && (
          <StatCard
            label={t.valueBase}
            value={money(total.base)}
            compact={moneyShort(total.base)}
            info={noPrice(total.areaNoBase)}
            infoLabel={t.info}
          />
        )}
        {hint > 0 && <StatCard label={t.valueHint} value={money(hint)} compact={moneyShort(hint)} />}
        <StatCard
          label={t.deadKpi}
          value={fmtArea(deadArea, locale)}
          meta={report.dead.length > 0 ? t.deadCount(report.dead.length) : t.deadEmpty}
          info={t.infoDead(report.deadDays)}
          infoLabel={t.info}
          muted={report.dead.length === 0}
        />
      </section>

      <Tabs
        className="mb-4"
        label={t.tablesLabel}
        items={REPORT_TABS.sklad.map((x) => ({
          href: hrefWith(PATH, { ...query, sort: null, dir: null }, { tab: x.key === "obzor" ? null : x.key }),
          label: t.tabs[x.key],
          active: x.key === tab,
        }))}
      />

      {tab === "obzor" ? (
        <div className="grid items-start gap-3 xl:grid-cols-2">
          <ShareList
            title={t.topByValue}
            more={{ href: hrefWith(PATH, query, { tab: "vidy" }), label: t.seeAll }}
            items={[...report.stock.byStone]
              .map((s) => ({ s, v: valueKey === "base" ? s.slice.base : valueKey === "hint" ? (cur === "UZS" ? s.slice.hintUzs : s.slice.hintUsd) : s.slice.areaM2 }))
              .sort((a, b) => b.v - a.v)
              .slice(0, 8)
              .map(({ s, v }, _i, arr) => ({
                label: s.label,
                value: valueKey === "area" ? fmtArea(v, locale) : money(v),
                meta: valueKey === "area" ? undefined : fmtArea(s.slice.areaM2, locale),
                share: arr[0].v > 0 ? v / arr[0].v : 0,
              }))}
          />
          <ShareList
            title={t.byStatus}
            items={report.stock.byStatus
              .filter((s) => s.slice.areaM2 > 0.0005 || s.slice.pieces > 0)
              .map((s) => ({
                label: t.status[s.key] ?? s.key,
                value: fmtArea(s.slice.areaM2, locale),
                share: total.areaM2 > 0 ? s.slice.areaM2 / total.areaM2 : 0,
              }))}
          />
        </div>
      ) : (
        current && (
          <section>
            {(tab === "nelikvid" || tab === "oborot") && (
              <h2 className="mb-3 flex items-center gap-1 px-1 text-[15px] font-semibold text-ink-2">
                {current.title}
                <InfoTip text={tab === "oborot" ? t.infoTurnover : t.infoDead(report.deadDays)} label={t.info} />
              </h2>
            )}
            <DataTable
              key={`${tab}-${cur}`}
              table={current}
              locale={locale}
              labels={labels}
              searchable
              primary={tab === "oborot" ? "sold" : tab === "boy" ? "count" : mainKey}
              initialSort={initialSort(sp, sort)}
              empty={tab === "nelikvid" ? t.deadEmpty : t.empty}
            />
          </section>
        )
      )}
    </main>
  );
}

function defaultSort(tab: string, valueKey: string) {
  if (tab === "nelikvid") return { key: "days", dir: "desc" as const };
  if (tab === "oborot") return { key: "sold", dir: "desc" as const };
  if (tab === "boy") return { key: "area", dir: "desc" as const };
  return { key: valueKey, dir: "desc" as const };
}
