// KPI отчёта по продажам и точки графика — общие для /otchety/prodazhi и
// дашборда «Сводки». Сум и $ — отдельными карточками.

import Kpi from "@/components/ui/Kpi";
import {
  averageCheck,
  centsToStr,
  deltaPercent,
  grossProfit,
  type SalesReport,
} from "@/lib/reports/sales";
import type { MoneyCurrency } from "@/lib/clients";
import type { Locale } from "@/lib/i18n/locale";
import type { OtchetyT } from "@/i18n/otchety";
import { bucketLabel, fmtCents, fmtDelta } from "./format";

const CURRENCIES: readonly MoneyCurrency[] = ["UZS", "USD"];

/** Точки графика одной валюты (центы → число только для геометрии). */
export function chartPoints(r: SalesReport, cur: MoneyCurrency) {
  return r.trend.map((p) => {
    const a = p.byCurrency[cur];
    const profit = r.withProfit ? grossProfit(a) : null;
    return {
      label: bucketLabel(p.key, r.period.gran),
      revenue: Number(centsToStr(a.revenue)),
      profit: profit === null ? null : Number(centsToStr(profit)),
    };
  });
}

export function SalesKpis({ r, locale, t }: { r: SalesReport; locale: Locale; t: OtchetyT }) {
  const active = CURRENCIES.filter((c) => r.totals[c].count > 0 || r.prevTotals[c].count > 0);
  if (active.length === 0) return <p className="mb-6 rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">{t.empty}</p>;
  return (
    <section className="mb-6 grid gap-3 md:grid-cols-3">
      {active.map((c) => {
        const a = r.totals[c];
        const p = r.prevTotals[c];
        const d = fmtDelta(deltaPercent(a.revenue, p.revenue));
        const profit = grossProfit(a);
        const pd = fmtDelta(deltaPercent(profit ?? 0n, grossProfit(p) ?? 0n));
        return (
          <div key={c} className="contents">
            <Kpi
              label={`${t.revenue}, ${c === "UZS" ? t.som : "$"}`}
              line={fmtCents(a.revenue, c, locale)}
              hint={`${t.salesCount(a.count)} · ${d ? t.vsPrev(d) : t.noPrev}`}
            />
            {r.withProfit && (
              <Kpi
                label={`${t.profit}, ${c === "UZS" ? t.som : "$"}`}
                line={c === r.costCurrency ? fmtCents(profit, c, locale) : null}
                hint={
                  c === r.costCurrency
                    ? `${t.costCoverage(a.costedCount, a.count)}${pd ? ` · ${t.vsPrev(pd)}` : ""}`
                    : t.profitHint(r.costCurrency)
                }
              />
            )}
            <Kpi label={`${t.avgCheck}, ${c === "UZS" ? t.som : "$"}`} line={fmtCents(averageCheck(a), c, locale)} />
          </div>
        );
      })}
    </section>
  );
}

