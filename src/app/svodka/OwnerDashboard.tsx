// Тендер ТЗ T-10 (§4.9) — дашборд владельца в «Сводке»: «Требует внимания»
// (просроченные долги, брони на 24 ч, просроченные задачи менеджеров),
// склад сейчас (стоимость остатков) и динамика выручки/прибыли за 12 месяцев.
// Цифры — те же загрузчики, что у /otchety (одна формула).

import Link from "next/link";
import Card from "@/components/ui/Card";
import Kpi from "@/components/ui/Kpi";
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
import { segmentLabeler } from "@/lib/report-export/registry";
import otchety, { type OtchetyT } from "@/i18n/otchety";
import TrendChart from "@/app/otchety/_components/TrendChart";
import { chartPoints } from "@/app/otchety/_components/SalesKpis";
import { fmtArea, fmtMoney } from "@/app/otchety/_components/format";

const CURRENCIES: readonly MoneyCurrency[] = ["UZS", "USD"];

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
            href="/dolzhniki"
            title={<span className="font-semibold">{t.overdueDebts}</span>}
            subtitle={ev.overdueDebts.totals.map((x) => formatDebtMoney(x.amount, x.currency, locale)).join(" · ")}
            after={<Badge variant="danger">{ev.overdueDebts.count}</Badge>}
          />
          {ev.overdueDebts.rows.map((d) => (
            <ListRow
              key={d.id}
              dense
              title={d.name}
              subtitle={t.dueOn(formatTashkentDate(d.dueDate))}
              after={<span className="tnum text-carnelian">{formatDebtMoney(d.left, d.currency, locale)}</span>}
            />
          ))}
        </>
      )}
      {ev.expiringReservations.count > 0 && (
        <>
          <ListRow
            href="/bron"
            title={<span className="font-semibold">{t.expiringReservations}</span>}
            after={<Badge variant="warning">{ev.expiringReservations.count}</Badge>}
          />
          {ev.expiringReservations.rows.map((r) => (
            <ListRow
              key={r.id}
              dense
              title={r.customerName}
              subtitle={`${r.managerName} · ${t.until(formatTashkentDateTime(r.expiresAt))}`}
            />
          ))}
        </>
      )}
      {ev.overdueTasks.count > 0 && (
        <>
          <ListRow
            title={<span className="font-semibold">{t.overdueTasks}</span>}
            after={<Badge variant="danger">{ev.overdueTasks.count}</Badge>}
          />
          {ev.overdueTasks.rows.map((x) => (
            <ListRow
              key={x.id}
              dense
              href={x.clientId ? `/klienty/${x.clientId}` : undefined}
              title={x.title}
              subtitle={`${x.assigneeName} · ${t.dueOn(formatTashkentDateTime(x.dueAt))}`}
            />
          ))}
        </>
      )}
    </ListSection>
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
  const hints = [
    total.hintUzs > 0 ? fmtMoney(total.hintUzs, "UZS", locale) : null,
    total.hintUsd > 0 ? fmtMoney(total.hintUsd, "USD", locale) : null,
  ].filter(Boolean);

  return (
    <>
      <CriticalBlock ev={ev} t={t} locale={locale} />

      <section className="mb-6">
        <div className="flex items-center justify-between px-4 pb-2">
          <h2 className="text-[17px] font-semibold text-ink-2">{t.dashStock}</h2>
          <Link href="/otchety/sklad" className="text-[15px] text-honey-ink">
            {t.dashStockLink}
          </Link>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <Kpi label={t.stockArea} line={fmtArea(total.areaM2, locale)} hint={t.slabs(String(Math.round(total.slabs)))} />
          {caps.canSeePurchasePrice && (
            <Kpi label={t.valuePurchase} line={fmtMoney(total.purchase, catalogCurrency, locale)} />
          )}
          <Kpi label={t.valueBase} line={fmtMoney(total.base, catalogCurrency, locale)} />
          {hints.length > 0 && <Kpi label={t.valueHint} line={hints.join("  ·  ")} />}
        </div>
      </section>

      {charted.length > 0 && (
        <section className="mb-6">
          <div className="flex items-center justify-between px-4 pb-2">
            <h2 className="text-[17px] font-semibold text-ink-2">{t.dashTrend}</h2>
            <Link href="/otchety/prodazhi" className="text-[15px] text-honey-ink">
              {t.dashSalesLink}
            </Link>
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            {charted.map((c) => (
              <Card key={c}>
                <TrendChart
                  points={chartPoints({ ...sales, withProfit: sales.withProfit && c === sales.costCurrency }, c)}
                  currency={c}
                  locale={locale}
                  t={t}
                />
              </Card>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
