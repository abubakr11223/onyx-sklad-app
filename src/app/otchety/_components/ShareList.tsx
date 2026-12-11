// Короткий список «название — цифра» с полосой доли (обзор отчёта):
// топ видов, менеджеров, статусы. Ссылка «Все» ведёт в полный раздел.

import Link from "next/link";
import type { ReactNode } from "react";

export type ShareItem = { label: string; value: string; meta?: string; share: number };

export default function ShareList({
  title,
  items,
  more,
  info,
}: {
  title: string;
  items: ShareItem[];
  more?: { href: string; label: string } | null;
  info?: ReactNode;
}) {
  if (items.length === 0) return null;
  return (
    <section className="min-w-0 rounded-card bg-marble px-4 pb-2 pt-3.5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-1 text-[15px] font-semibold text-ink">
          {title}
          {info}
        </h2>
        {more && (
          <Link href={more.href} scroll={false} className="shrink-0 text-[15px] text-honey-ink desk:text-[14px]">
            {more.label}
          </Link>
        )}
      </div>
      <ul>
        {items.map((it, i) => (
          <li key={i} className="py-2">
            <div className="flex items-baseline justify-between gap-3 text-[15px]">
              <span className="min-w-0 truncate text-ink" title={it.label}>
                {it.label}
              </span>
              <span className="tnum shrink-0 font-medium text-ink">{it.value}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.06]">
                <span className="block h-full rounded-full bg-honey" style={{ width: `${Math.max(1, Math.min(100, it.share * 100))}%` }} />
              </span>
              <span className="tnum w-24 shrink-0 text-right text-[13px] text-ink-3">{it.meta ?? `${Math.round(it.share * 100)} %`}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
