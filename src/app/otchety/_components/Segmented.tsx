// Небольшой сегмент-переключатель ссылками (валюта «сум | $», пресеты
// периода, разбивка). Длинный ряд прокручивается вбок. Server-friendly.

import Link from "next/link";

export type SegmentItem = { href: string; label: string; active: boolean };

export default function Segmented({ items, label, className = "" }: { items: SegmentItem[]; label: string; className?: string }) {
  return (
    <nav
      aria-label={label}
      className={`flex max-w-full shrink-0 gap-0.5 overflow-x-auto rounded-[0.75rem] bg-ink/[0.06] p-0.5 [scrollbar-width:none] ${className}`}
    >
      {items.map((it) => (
        <Link
          key={it.href + it.label}
          href={it.href}
          scroll={false}
          aria-current={it.active ? "true" : undefined}
          className={[
            "flex min-h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-[0.625rem] px-3 text-[14px] font-medium desk:min-h-8",
            "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40",
            it.active
              ? "bg-marble font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_1px_rgba(0,0,0,0.04)]"
              : "text-ink-2 hover:text-ink active:opacity-60",
          ].join(" ")}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}
