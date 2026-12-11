// Точки графика продаж и подписи — общие для /otchety/prodazhi и «Сводки».
// Одна валюта на ряд; прибыль — только в валюте закупки.

import { grossProfit, type SalesReport } from "@/lib/reports/sales";
import type { MoneyCurrency } from "@/lib/clients";
import type { Locale } from "@/lib/i18n/locale";
import type { OtchetyT } from "@/i18n/otchety";
import { bucketLabel, bucketTitle, centsNum } from "./format";
import type { TrendSeries } from "./TrendChart";

export function trendSeries(r: SalesReport, cur: MoneyCurrency, locale: Locale): TrendSeries {
  const withProfit = r.withProfit && cur === r.costCurrency;
  return {
    cur,
    points: r.trend.map((p) => {
      const a = p.byCurrency[cur];
      const profit = withProfit ? grossProfit(a) : null;
      return {
        label: bucketLabel(p.key, r.period.gran),
        title: bucketTitle(p.key, r.period.gran, locale),
        revenue: centsNum(a.revenue),
        profit: profit === null ? null : centsNum(profit),
      };
    }),
  };
}

export function chartLabels(t: OtchetyT) {
  return {
    revenue: t.trendRevenue,
    profit: t.trendProfit,
    aria: t.chartAria("").replace(/,\s*$/, ""),
    noData: t.chartNoData,
    curShort: t.curShort,
    currency: t.currencyLabel,
  };
}
