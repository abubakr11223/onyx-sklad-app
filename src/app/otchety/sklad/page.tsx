// Тендер ТЗ T-08 (§4.8.1) — отчёт по складу: стоимость остатков на сегодня
// (закупка — только canSeePurchasePrice; базовая; ориентир продажи сум/$),
// структура по видам / блокам / статусам, оборачиваемость за период,
// неликвид (дольше deadStockDays), бой и остатки за период.

import type { Metadata } from "next";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Kpi from "@/components/ui/Kpi";
import { LIST_MAIN } from "@/app/_ui-office/ios";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { loadWarehouseReport } from "@/lib/reports/warehouse";
import { buildWarehouseDoc, canSeeReport, warehousePeriod } from "@/lib/report-export/registry";
import { gateReport } from "@/lib/report-export/types";
import otchety from "@/i18n/otchety";
import ExportButtons from "../_components/ExportButtons";
import PeriodForm from "../_components/PeriodForm";
import ReportTableView from "../_components/ReportTableView";
import { fmtArea, fmtMoney } from "../_components/format";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${otchety[await getLocale()].warehouseTitle} — Onyx` };
}

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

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
  const params = { from: first(sp.from), to: first(sp.to) };
  const period = warehousePeriod(params);
  const now = new Date();
  const report = await loadWarehouseReport(db, { period, canSeePurchasePrice: caps.canSeePurchasePrice, now });
  const doc = gateReport(buildWarehouseDoc(report, period, locale, now), caps);
  const total = report.stock.total;
  const cur = report.catalogCurrency;
  // Порядок таблиц — buildWarehouseDoc (закупочных таблиц целиком тут нет,
  // gateReport убирает только колонки).
  const [byStone, byBlock, byStatus, turnover, dead, broken] = doc.tables;

  const hints = [
    total.hintUzs > 0 ? fmtMoney(total.hintUzs, "UZS", locale) : null,
    total.hintUsd > 0 ? fmtMoney(total.hintUsd, "USD", locale) : null,
  ].filter(Boolean);

  return (
    <main className={LIST_MAIN}>
      <PageHeader
        title={t.warehouseTitle}
        subtitle={t.stockValue}
        actions={<ExportButtons name="sklad" params={{ from: period.fromISO, to: period.toISO }} t={t} />}
      />

      <section className="mb-2 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Kpi label={t.stockArea} line={fmtArea(total.areaM2, locale)} hint={`${t.slabs(String(Math.round(total.slabs)))} · ${t.pieces(total.pieces)}`} />
        {report.withPurchase && (
          <Kpi
            label={t.valuePurchase}
            line={fmtMoney(total.purchase, cur, locale)}
            hint={total.areaNoPurchase > 0.0005 ? t.areaNoPrice(fmtArea(total.areaNoPurchase, locale)) : undefined}
          />
        )}
        <Kpi
          label={t.valueBase}
          line={fmtMoney(total.base, cur, locale)}
          hint={total.areaNoBase > 0.0005 ? t.areaNoPrice(fmtArea(total.areaNoBase, locale)) : undefined}
        />
        <Kpi label={t.valueHint} line={hints.length ? hints.join("  ·  ") : null} />
      </section>
      <p className="mb-6 px-4 text-[13px] text-ink-2">{t.pricesPerM2}</p>

      <ReportTableView table={byStone} locale={locale} t={t} limit={30} id="vidy" />
      <ReportTableView table={byBlock} locale={locale} t={t} limit={60} id="bloki" />
      <ReportTableView table={byStatus} locale={locale} t={t} id="status" />
      <ReportTableView table={dead} locale={locale} t={t} limit={30} emptyText={t.deadEmpty} id="nelikvid" />

      <h2 className="mb-3 mt-8 px-4 text-[22px] font-bold text-ink">{t.periodFilter}</h2>
      <PeriodForm period={period} t={t} basePath="/otchety/sklad" />
      <ReportTableView table={turnover} locale={locale} t={t} limit={30} id="oborot" />
      <ReportTableView table={broken} locale={locale} t={t} limit={30} id="boy" />
    </main>
  );
}
