// Onyx UI — шапка страницы = большой заголовок iOS (Large Title) + подпись +
// действия справа. Верхняя панель (AppNavbar) сама показывает этот же
// заголовок маленьким по центру, когда он уезжает под неё при прокрутке, и
// даёт кнопку «Назад» на внутренних страницах — дублировать их не нужно.
// Server-component-friendly.
//
//   <PageHeader title="Клиенты" subtitle="128 клиентов"
//     actions={<Link className={buttonClass("primary","md")} href="/klienty/new">Новый</Link>} />

import type { ReactNode } from "react";
import { merge } from "./ios";

export default function PageHeader({
  title,
  subtitle,
  actions,
  className = "",
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Кнопки справа (на телефоне переносятся под заголовок). */
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={merge("mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3", className)}>
      <div className="min-w-0">
        <h1 className="text-display font-bold text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
