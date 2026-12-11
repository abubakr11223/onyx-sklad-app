// Тендер ТЗ T-10 (§4.9) — дашборд владельца в «Сводке»: «Требует внимания»
// (просроченные долги, брони на 24 ч, просроченные задачи менеджеров —
// каждая строка ведёт туда, где с ней работают), склад сейчас и выручка /
// прибыль за 12 месяцев (одна валюта на графике, переключатель сум | $).
// Цифры — те же загрузчики, что у /otchety (одна формула).

import Link from "next/link";
import Badge from "@/components/ui/Badge";
import { ListRow, ListSection } from "@/components/ui/List";
import { db } from "@/lib/db";
import type { Capabilities } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/locale";
import type { MoneyCurrency } from "@/lib/clients";
import { formatDebtMoney } from "@/lib/debts-ui";
import { formatTashkentDate, formatTashkentDateTime } from "@/lib/datetime";
import { loadCriticalEvents, type CriticalEvents } from "@/lib/reports/critical";
import { loadStockReport } from "@/lib/reports/warehouse";
import { loadCostCurrency, loadSalesReport } from "@/lib/reports/sales";
import { parseReportPeriod, previousPeriod } from "@/lib/reports/period";
import { defaultSalesCurrency, segmentLabeler } from "@/lib/report-export/registry";
import otchety, { type OtchetyT } from "@/i18n/otchety";
import TrendChart from "@/app/otchety/_components/TrendChart";
import StatCard from "@/app/otchety/_components/StatCard";
import { chartLabels, trendSeries } from "@/app/otchety/_components/sales-view";
import { fmtArea, fmtInt, fmtMoney, fmtMoneyCompact } from "@/app/otchety/_components/format";

const CURRENCIES: readonly MoneyCurrency[] = ["UZS", "USD"];

const Clip = ({ children }: { children: string }) => (
  <span className="block truncate" title={children}>
    {children}
  </span>
);

function CriticalBlock({ ev, t, locale }: { ev: CriticalEvents; t: OtchetyT; locale: Locale }) {
  const none = ev.overdueDebts.count === 0 && ev.expiringReservations.count === 0 && ev.overdueTasks.count === 0;
  if (none) {
    return (
      <ListSection title={t.criticalTitle}>
        <ListRow title={<span className="text-ink-2">{t.criticalNone}</span>} />
      </ListSection>
    );
  }
  return (
    <ListSection title={t.criticalTitle}>
      {ev.overdueDebts.count > 0 && (
        <>
          <ListRow
            href="/dolzhniki?overdue=1"
            title={<span className="font-semibold">{t.overdueDebts}</span>}
            subtitle={<Clip>{ev.overdueDebts.totals.map((x) => formatDebtMoney(x.amount, x.currency, locale)).join(" · ")}</Clip>}
            after={<Badge variant="danger">{ev.overdueDebts.count}</Badge>}
          />
          {ev.overdueDebts.rows.map((d) => (
            <ListRow
              key={d.id}
              dense
              href={d.clientId ? `/dolzhniki/klient/${d.clientId}` : `/dolzhniki?overdue=1&q=${encodeURIComponent(d.name)}`}
              title={<Clip>{d.name}</Clip>}
              subtitle={t.dueOn(formatTashkentDate(d.dueDate))}
              after={<span className="tnum whitespace-nowrap text-[15px] text-carnelian">{formatDebtMoney(d.left, d.currency, locale)}</span>}
            />
          ))}
        </>
      )}
      {ev.expiringReservations.count > 0 && (
        <>
          <ListRow
            href="/bron?expiring=1"
            title={<span className="font-semibold">{t.expiringReservations}</span>}
            after={<Badge variant="warning">{ev.expiringReservations.count}</Badge>}
          />
          {ev.expiringReservations.rows.map((r) => (
            <ListRow
              key={r.id}
              dense
              href="/bron?expiring=1"
              title={<Clip>{r.customerName}</Clip>}
              subtitle={<Clip>{`${r.managerName} · ${t.until(formatTashkentDateTime(r.expiresAt))}`}</Clip>}
            />
          ))}
        </>
      )}
      {ev.overdueTasks.count > 0 && (
        <>
          <ListRow
            href="/zadachi?tab=overdue"
            title={<span className="font-semibold">{t.overdueTasks}</span>}
            after={<Badge variant="danger">{ev.overdueTasks.count}</Badge>}
          />
          {ev.overdueTasks.rows.map((x) => (
            <ListRow
              key={x.id}
              dense
              href={`/zadachi/${x.id}`}
              title={<Clip>{x.title}</Clip>}
              subtitle={<Clip>{`${x.assigneeName} · ${t.dueOn(formatTashkentDateTime(x.dueAt))}`}</Clip>}
            />
          ))}
        </>
      )}
    </ListSection>
  );
}

function SectionHead({ title, href, link }: { title: string; href: string; link: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 pb-2">
      <h2 className="min-w-0 text-[17px] font-semibold leading-snug text-ink-2">{title}</h2>
      <Link href={href} className="shrink-0 text-[15px] text-honey-ink">
        {link}
      </Link>
    </div>
  );
}

export default async function OwnerDashboard({ caps, locale }: { caps: Capabilities; locale: Locale }) {
  const t = otchety[locale];
  const now = new Date();
  const period = parseReportPeriod({ g: "month" }, now, "month");
  const [ev, stock, sales, catalogCurrency] = await Promise.all([
    loadCriticalEvents(db, now),
    loadStockReport(db, now),
    loadSalesReport(db, {
      period,
      prev: previousPeriod(period),
      canSeePurchasePrice: caps.canSeePurchasePrice,
      segmentLabel: segmentLabeler(locale),
      unknownLabel: t.unknown,
    }),
    loadCostCurrency(db),
  ]);
  const total = stock.total;
  const charted = CURRENCIES.filter((c) => sales.trend.some((p) => p.byCurrency[c].count > 0));
  const money = (n: number) => fmtMoney(n, catalogCurrency, locale);
  const short = (n: number) => fmtMoneyCompact(n, catalogCurrency, locale);
  const cards = 2 + (caps.canSeePurchasePrice ? 1 : 0) + (total.hintUzs > 0 ? 1 : 0);

  return (
    <>
      <CriticalBlock ev={ev} t={t} locale={locale} />

      <section className="mb-6">
        <SectionHead title={t.dashStock} href="/otchety/sklad" link={t.dashStockLink} />
        <div className={`grid grid-cols-2 gap-3 ${cards === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
          <StatCard label={t.stockArea} value={fmtArea(total.areaM2, locale)} meta={t.slabs(fmtInt(total.slabs, locale))} />
          {caps.canSeePurchasePrice && (
            <StatCard label={t.valuePurchase} value={money(total.purchase)} compact={short(total.purchase)} />
          )}
          <StatCard label={t.valueBase} value={money(total.base)} compact={short(total.base)} />
          {total.hintUzs > 0 && (
            <StatCard
              label={`${t.valueHint}, ${t.curShort.UZS}`}
              value={fmtMoney(total.hintUzs, "UZS", locale)}
              compact={fmtMoneyCompact(total.hintUzs, "UZS", locale)}
            />
          )}
        </div>
      </section>

      {charted.length > 0 && (
        <section className="mb-6">
          <SectionHead title={t.dashTrend} href="/otchety/prodazhi" link={t.dashSalesLink} />
          <div className="rounded-card bg-marble px-4 py-3.5">
            <TrendChart
              series={charted.map((c) => trendSeries(sales, c, locale))}
              initial={charted.includes(defaultSalesCurrency(sales)) ? defaultSalesCurrency(sales) : charted[0]}
              locale={locale}
              labels={chartLabels(t)}
            />
          </div>
        </section>
      )}
    </>
  );
}
