// Панель фильтров отчёта: валюта (сум | $) и период (пресеты; даты — только
// у «Свой период»). Всё применяется сразу — ссылками, без кнопки «Показать».

import type { MoneyCurrency } from "@/lib/clients";
import { PERIOD_PRESETS, type PeriodPreset, type ReportPeriod } from "@/lib/reports/period";
import type { OtchetyT } from "@/i18n/otchety";
import Segmented from "./Segmented";
import CustomRange from "./CustomRange";
import { hrefWith, type QueryState } from "./href";

export default function ReportToolbar({
  path,
  query,
  t,
  cur,
  currencies,
  period,
}: {
  path: string;
  query: QueryState;
  t: OtchetyT;
  cur: MoneyCurrency;
  /** Валюты, в которых есть данные; одна — переключатель не нужен. */
  currencies: readonly MoneyCurrency[];
  /** Нет — раздел «на сегодня», период не выбирается. */
  period?: { preset: PeriodPreset; period: ReportPeriod } | null;
}) {
  const showCur = currencies.length > 1;
  if (!showCur && !period) return null;
  return (
    <div className="mb-4 flex flex-col gap-2 print:hidden">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {showCur && (
          <Segmented
            label={t.currencyLabel}
            items={currencies.map((c) => ({
              href: hrefWith(path, query, { cur: c }),
              label: t.curShort[c] ?? c,
              active: c === cur,
            }))}
          />
        )}
        {period && (
          <Segmented
            label={t.presetsLabel}
            className="min-w-0 shrink"
            items={PERIOD_PRESETS.map((p) => ({
              href:
                p === "custom"
                  ? hrefWith(path, query, { p, from: period.period.fromISO, to: period.period.toISO, g: null })
                  : hrefWith(path, query, { p, from: null, to: null, g: null }),
              label: t.presets[p],
              active: p === period.preset,
            }))}
          />
        )}
      </div>
      {period?.preset === "custom" && (
        <CustomRange
          key={`${period.period.fromISO}_${period.period.toISO}`}
          path={path}
          query={query}
          from={period.period.fromISO}
          to={period.period.toISO}
          labels={{ from: t.dateFrom, to: t.dateTo }}
        />
      )}
    </div>
  );
}
