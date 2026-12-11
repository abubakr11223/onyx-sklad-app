// Тендер ТЗ T-10 — линия выручки и прибыли по периодам. Inline SVG, одна
// валюта на график (сум и $ не смешиваются), одна ось от нуля. Подсказка —
// <title> у точек (наведение / долгое нажатие); те же цифры есть таблицей.
// Цвета: выручка — мёд, прибыль — ink (темнеет/светлеет вместе с темой).

import type { MoneyCurrency } from "@/lib/clients";
import type { Locale } from "@/lib/i18n/locale";
import { chartScales, labelIndexes, linePath } from "@/lib/reports/chart";
import type { OtchetyT } from "@/i18n/otchety";
import { fmtMoney } from "./format";

export type TrendChartPoint = { label: string; revenue: number; profit: number | null };

const BOX = { width: 420, height: 200, left: 52, right: 10, top: 10, bottom: 26 };

export default function TrendChart({
  points,
  currency,
  locale,
  t,
}: {
  points: TrendChartPoint[];
  currency: MoneyCurrency;
  locale: Locale;
  t: OtchetyT;
}) {
  const revenue = points.map((p) => p.revenue);
  const hasProfit = points.some((p) => p.profit !== null);
  const profit = points.map((p) => p.profit);
  const s = chartScales(points.length, hasProfit ? [{ values: revenue }, { values: profit }] : [{ values: revenue }], BOX);
  const compact = new Intl.NumberFormat(locale === "uz" ? "uz-Latn-UZ" : "ru-RU", {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const curLabel = currency === "UZS" ? t.som : "$";
  return (
    <figure className="m-0">
      <figcaption className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
        <span className="font-semibold text-ink">{curLabel}</span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-0.5 w-4 rounded-full bg-honey" />
          {t.trendRevenue}
        </span>
        {hasProfit && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-0.5 w-4 rounded-full bg-ink" />
            {t.trendProfit}
          </span>
        )}
      </figcaption>
      <svg
        viewBox={`0 0 ${BOX.width} ${BOX.height}`}
        role="img"
        aria-label={t.chartAria(curLabel)}
        className="h-auto w-full max-w-[560px] overflow-visible"
      >
        {s.ticks.map((v) => (
          <g key={v}>
            <line
              x1={BOX.left}
              x2={BOX.width - BOX.right}
              y1={s.y(v)}
              y2={s.y(v)}
              className={v === 0 ? "stroke-ink-3" : "stroke-line"}
              strokeWidth={1}
            />
            <text x={BOX.left - 8} y={s.y(v) + 4} textAnchor="end" className="fill-ink-2 text-[14px] tnum">
              {compact.format(v)}
            </text>
          </g>
        ))}
        {labelIndexes(points.length, 4).map((i) => (
          <text
            key={i}
            x={s.x(i)}
            y={BOX.height - 8}
            textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}
            className="fill-ink-2 text-[14px] tnum"
          >
            {points[i].label}
          </text>
        ))}
        <path d={linePath(revenue, s.x, s.y)} fill="none" className="stroke-honey" strokeWidth={2} strokeLinejoin="round" />
        {hasProfit && (
          <path d={linePath(profit, s.x, s.y)} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" />
        )}
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={s.x(i)} cy={s.y(p.revenue)} r={3.5} className="fill-honey stroke-marble" strokeWidth={2} />
            {p.profit !== null && (
              <circle cx={s.x(i)} cy={s.y(p.profit)} r={3.5} className="fill-ink stroke-marble" strokeWidth={2} />
            )}
            {/* Невидимая широкая зона наведения на всю высоту — подсказка по точке. */}
            <rect
              x={s.x(i) - 10}
              y={BOX.top}
              width={20}
              height={BOX.height - BOX.top - BOX.bottom}
              fill="transparent"
            >
              <title>
                {`${p.label}\n${t.trendRevenue}: ${fmtMoney(p.revenue, currency, locale)}${
                  p.profit !== null ? `\n${t.trendProfit}: ${fmtMoney(p.profit, currency, locale)}` : ""
                }`}
              </title>
            </rect>
          </g>
        ))}
      </svg>
    </figure>
  );
}
