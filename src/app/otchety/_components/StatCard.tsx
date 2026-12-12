// KPI-карточка отчёта: подпись (+ ⓘ), крупная цифра (на телефоне длинная —
// сокращённо), чип изменения к прошлому периоду (▲ +12 % / ▼ −5 %) и
// короткая мета-строка. Без абзацев.

import type { ReactNode } from "react";
import { fitFontStyle } from "@/components/ui/fit";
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
  // Телефон — сокращённая цифра; очень длинная полная — сокращённо и на широком.
  const phone = compact ?? value;
  const wide = compact && value.length > 13 ? compact : value;
  return (
    <div className="min-w-0 rounded-card bg-marble px-4 py-3.5">
      <p className="flex items-start gap-1 text-[13px] font-medium leading-snug text-ink-2">
        <span className="min-w-0 break-words">{label}</span>
        {info && <InfoTip text={info} label={infoLabel} />}
      </p>
      {/* Цифра читается целиком: кегль — от ширины карточки и длины строки (fit.ts). */}
      <div className="@container mt-1" title={value}>
        {phone !== value && (
          <p className={`tnum break-words font-semibold tracking-tight md:hidden ${tone}`} style={fitFontStyle(phone, 24)}>
            {phone}
          </p>
        )}
        <p
          className={`tnum break-words font-semibold tracking-tight ${phone !== value ? "hidden md:block" : ""} ${tone}`}
          style={fitFontStyle(wide, 26)}
        >
          {wide}
        </p>
      </div>
      {(delta != null || meta) && (
        <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-snug text-ink-2">
          {delta != null && <DeltaChip pct={delta} />}
          {meta && <span className="min-w-0 break-words">{meta}</span>}
        </p>
      )}
    </div>
  );
}
