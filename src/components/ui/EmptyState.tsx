// Onyx UI — пустое состояние в духе iOS (ContentUnavailableView): текст по
// центру — заголовок 17px полужирный + одна-две строки пояснения ink-2 +
// действие, если есть. Без иллюстраций. Тексты пустых состояний передаёт
// страница — дословно.

import type { ReactNode } from "react";
import { merge } from "./ios";

export default function EmptyState({
  title,
  children,
  action,
  className = "",
  bare = false,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** Без блока — когда область уже внутри карточки/таблицы. */
  bare?: boolean;
}) {
  return (
    <div
      className={merge(
        "flex flex-col items-center px-4 py-8 text-center",
        bare ? "" : "rounded-card bg-marble",
        className,
      )}
    >
      <p className="text-[17px] font-semibold text-ink">{title}</p>
      {children && <div className="mt-1 max-w-md text-[15px] text-ink-2">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
