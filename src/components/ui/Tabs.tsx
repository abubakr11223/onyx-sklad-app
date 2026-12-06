// Onyx UI — вкладки-ссылки в виде Konsta Segmented (iOS): серый трек,
// активная вкладка — белая «таблетка» с тенью; число рядом с подписью
// («К отгрузке 12»). Много вкладок — трек прокручивается вбок (не ломает
// ширину экрана).
//
// Вкладки = ссылки: фильтр остаётся в URL (как было). Server-friendly.

import Link from "next/link";
import { merge } from "./ios";

export type TabItem = {
  href: string;
  label: string;
  active: boolean;
  /** Необязательное число рядом с подписью. */
  count?: number | null;
};

export default function Tabs({
  items,
  className = "",
  label = "Вкладки",
  underline = true,
}: {
  items: TabItem[];
  className?: string;
  label?: string;
  /**
   * Прежний API (общая линия под вкладками). В iOS-виде линии нет —
   * трек сегментов сам отделяет вкладки; проп оставлен для совместимости.
   */
  underline?: boolean;
}) {
  void underline;
  return (
    <nav
      aria-label={label}
      className={merge(
        "flex max-w-full gap-0.5 overflow-x-auto rounded-[0.75rem] bg-ink/[0.06] p-0.5 [scrollbar-width:none]",
        className,
      )}
    >
      {items.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={[
            "flex min-h-11 flex-auto shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[0.625rem] px-3 text-[15px] font-medium transition-[background-color,box-shadow] duration-200 desk:min-h-8 desk:text-sm",
            "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40",
            t.active
              ? "bg-marble font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_1px_rgba(0,0,0,0.04)]"
              : "text-ink active:opacity-60",
          ].join(" ")}
        >
          {t.label}
          {t.count != null && <span className="tnum font-normal text-ink-2">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
