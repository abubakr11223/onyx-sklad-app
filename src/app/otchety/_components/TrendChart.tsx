"use client";

// Тендер ТЗ T-10 — линия выручки (и прибыли) по периодам. Одна валюта на
// график (сум и $ не смешиваются), одна ось от нуля. Ширина — по контейнеру
// (подписи в настоящих 12px на любом экране). Наведение / нажатие —
// вертикальная линия и подсказка с цифрами периода.

import { useEffect, useMemo, useRef, useState } from "react";
import type { MoneyCurrency } from "@/lib/clients";
import type { Locale } from "@/lib/i18n/locale";
import { chartScales, labelIndexes, linePath } from "@/lib/reports/chart";
import { fmtMoney } from "./format";

export type TrendChartPoint = { label: string; title: string; revenue: number; profit: number | null };
export type TrendSeries = { cur: MoneyCurrency; points: TrendChartPoint[] };

const HEIGHT = 220;
const PAD = { right: 12, top: 14, bottom: 28 };

export default function TrendChart({
  series,
  initial,
  locale,
  labels,
}: {
  series: TrendSeries[];
  initial?: MoneyCurrency;
  locale: Locale;
  labels: { revenue: string; profit: string; aria: string; noData: string; curShort: Record<string, string>; currency: string };
}) {
  const [cur, setCur] = useState<MoneyCurrency>(initial ?? series[0]?.cur ?? "UZS");
  const active = series.find((s) => s.cur === cur) ?? series[0];
  const points = useMemo(() => active?.points ?? [], [active]);
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const compact = useMemo(
    () => new Intl.NumberFormat(locale === "uz" ? "uz-Latn-UZ" : "ru-RU", { notation: "compact", maximumFractionDigits: 1 }),
    [locale],
  );
  const revenue = points.map((p) => p.revenue);
  const profit = points.map((p) => p.profit);
  const hasProfit = profit.some((v) => v !== null);
  const empty = revenue.every((v) => v === 0) && profit.every((v) => !v);

  // Ширина левой подписи оси — по самой длинной метке.
  const probe = chartScales(points.length, [{ values: revenue }, { values: profit }], {
    width,
    height: HEIGHT,
    left: 0,
    ...PAD,
  });
  const left = Math.max(...probe.ticks.map((v) => compact.format(v).length)) * 7 + 14;
  const box = { width, height: HEIGHT, left, ...PAD };
  const s = chartScales(points.length, hasProfit ? [{ values: revenue }, { values: profit }] : [{ values: revenue }], box);
  const plotW = width - left - PAD.right;
  // Подписи оси X — с равным шагом (каждая k-я), чтобы не было «дыр».
  const maxLabels = Math.max(2, Math.floor(plotW / 64));
  const step = Math.ceil(points.length / maxLabels);
  const xs = step <= 1 ? labelIndexes(points.length, points.length) : points.map((_, i) => i).filter((i) => i % step === 0);
  const n = points.length;
  const revLine = linePath(revenue, s.x, s.y);
  const area = n > 1 ? `${revLine}L${s.x(n - 1).toFixed(1)} ${s.y(0).toFixed(1)}L${s.x(0).toFixed(1)} ${s.y(0).toFixed(1)}Z` : "";

  const pick = (clientX: number, target: SVGSVGElement) => {
    const r = target.getBoundingClientRect();
    const x = clientX - r.left;
    if (n === 0) return;
    const i = n === 1 ? 0 : Math.round(((x - left) / plotW) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const hp = hover !== null ? points[hover] : null;
  const tipLeft = hover !== null ? Math.min(width - 90, Math.max(90, s.x(hover))) : 0;

  return (
    <figure className="m-0">
      <figcaption className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-[3px] w-4 rounded-full bg-honey" />
          {labels.revenue}
        </span>
        {hasProfit && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-[3px] w-4 rounded-full bg-ink" />
            {labels.profit}
          </span>
        )}
        {series.length > 1 && (
          <span role="group" aria-label={labels.currency} className="ml-auto inline-flex gap-0.5 rounded-[0.75rem] bg-ink/[0.06] p-0.5">
            {series.map((x) => (
              <button
                key={x.cur}
                type="button"
                aria-pressed={x.cur === cur}
                onClick={() => {
                  setCur(x.cur);
                  setHover(null);
                }}
                className={`min-h-9 rounded-[0.625rem] px-3 text-[14px] font-medium desk:min-h-7 ${
                  x.cur === cur ? "bg-marble font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-ink-2"
                }`}
              >
                {labels.curShort[x.cur] ?? x.cur}
              </button>
            ))}
          </span>
        )}
      </figcaption>
      <div ref={wrap} className="relative">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${labels.aria}, ${labels.curShort[cur] ?? cur}`}
          className="block touch-pan-y select-none overflow-visible"
          onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
          onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setHover(null);
          }}
        >
          {s.ticks.map((v) => (
            <g key={v}>
              <line x1={left} x2={width - PAD.right} y1={s.y(v)} y2={s.y(v)} className={v === 0 ? "stroke-line-strong" : "stroke-line"} strokeWidth={1} />
              <text x={left - 8} y={s.y(v) + 4} textAnchor="end" className="tnum fill-ink-3 text-[12px]">
                {compact.format(v)}
              </text>
            </g>
          ))}
          {xs.map((i) => (
            <text
              key={i}
              x={s.x(i)}
              y={HEIGHT - 8}
              textAnchor={n > 1 && i === 0 && s.x(i) - left < 20 ? "start" : n > 1 && i === n - 1 ? "end" : "middle"}
              className="tnum fill-ink-3 text-[12px]"
            >
              {points[i].label}
            </text>
          ))}
          {!empty && (
            <>
              {area && <path d={area} className="fill-honey/15" />}
              <path d={revLine} fill="none" className="stroke-honey" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
              {hasProfit && (
                <path d={linePath(profit, s.x, s.y)} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              )}
              {(n <= 24 || hover !== null) &&
                points.map((p, i) =>
                  n <= 24 || i === hover ? (
                    <g key={i}>
                      <circle cx={s.x(i)} cy={s.y(p.revenue)} r={i === hover ? 4.5 : 3} className="fill-honey stroke-marble" strokeWidth={2} />
                      {p.profit !== null && (
                        <circle cx={s.x(i)} cy={s.y(p.profit)} r={i === hover ? 4.5 : 3} className="fill-ink stroke-marble" strokeWidth={2} />
                      )}
                    </g>
                  ) : null,
                )}
            </>
          )}
          {hover !== null && !empty && (
            <line x1={s.x(hover)} x2={s.x(hover)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="stroke-ink-3" strokeDasharray="3 3" strokeWidth={1} />
          )}
        </svg>
        {empty && (
          <p className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-[14px] text-ink-2">{labels.noData}</p>
        )}
        {hp && !empty && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 w-max min-w-40 -translate-x-1/2 rounded-field bg-marble px-3 py-2 text-[13px] shadow-pop"
            style={{ left: tipLeft }}
          >
            <p className="font-semibold text-ink">{hp.title}</p>
            <p className="tnum mt-0.5 flex justify-between gap-4 text-ink-2">
              <span>{labels.revenue}</span>
              <span className="font-medium text-ink">{fmtMoney(hp.revenue, cur, locale)}</span>
            </p>
            {hp.profit !== null && (
              <p className="tnum flex justify-between gap-4 text-ink-2">
                <span>{labels.profit}</span>
                <span className="font-medium text-ink">{fmtMoney(hp.profit, cur, locale)}</span>
              </p>
            )}
          </div>
        )}
      </div>
    </figure>
  );
}
