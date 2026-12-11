// KPI-карточка отчёта: подпись (+ ⓘ), крупная цифра (на телефоне длинная —
// сокращённо), чип изменения к прошлому периоду (▲ +12 % / ▼ −5 %) и
// короткая мета-строка. Без абзацев.

import type { ReactNode } from "react";
import InfoTip from "./InfoTip";

export function DeltaChip({ pct, invert = false }: { pct: number | null; invert?: boolean }) {
  if (pct === null || !Number.isFinite(pct)) return null;
  const up = pct > 0;
  const flat = Math.abs(pct) < 0.05;
  const good = flat ? null : up !== invert;
  const tone = good === null ? "bg-neutral-bg text-neutral" : good ? "bg-malachite-bg text-malachite" : "bg-carnelian-bg text-carnelian";
  const abs = Math.abs(pct);
  const txt = abs >= 1000 ? `${Math.round(abs / 100) / 10}k` : abs.toLocaleString("ru-RU", { maximumFractionDigits: abs >= 100 ? 0 : 1 });
  return (
    <span className={`tnum inline-flex items-center gap-0.5 rounded-badge px-1.5 py-0.5 text-[13px] font-semibold ${tone}`}>
      <span aria-hidden="true">{flat ? "•" : up ? "▲" : "▼"}</span>
      {flat ? "0" : `${up ? "+" : "−"}${txt}`}&nbsp;%
    </span>
  );
}

export default function StatCard({
  label,
  value,
  compact,
  delta,
  meta,
  info,
  infoLabel,
  muted = false,
}: {
  label: string;
  /** Полная цифра (планшет/десктоп). */
  value: string;
  /** Сокращённая для телефона (если отличается). */
  compact?: string;
  delta?: number | null;
  meta?: ReactNode;
  info?: string;
  infoLabel?: string;
  /** Нет данных — цифра серым. */
  muted?: boolean;
}) {
  const tone = muted ? "text-ink-3" : "text-ink";
  return (
    <div className="min-w-0 rounded-card bg-marble px-4 py-3.5">
      <p className="flex items-center gap-1 text-[13px] font-medium text-ink-2">
        <span className="truncate">{label}</span>
        {info && <InfoTip text={info} label={infoLabel} />}
      </p>
      <p className={`tnum mt-1 truncate text-[24px] font-semibold leading-8 tracking-tight md:text-[26px] ${tone}`} title={value}>
        {compact && compact !== value && value.length > 13 ? (
          compact
        ) : compact && compact !== value ? (
          <>
            <span className="md:hidden">{compact}</span>
            <span className="hidden md:inline">{value}</span>
          </>
        ) : (
          value
        )}
      </p>
      {(delta != null || meta) && (
        <p className="mt-1 flex min-w-0 items-center gap-2 text-[13px] text-ink-2">
          {delta != null && <DeltaChip pct={delta} />}
          {meta && <span className="truncate">{meta}</span>}
        </p>
      )}
    </div>
  );
}
