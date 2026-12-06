// W1-B — длинный список в учётном виде: по умолчанию одна строка-сводка с
// шевроном, полный список — по клику («3 узора · толщина 2 и 3 см · 41,5 м² ⌄»).
//
// Нативный <details>/<summary> (как «Редактировать карточку», платежи в
// «Должниках» — ТЗ №21 А7): работает в server component и без JS, клавиатура
// (Tab → Enter/Пробел) и состояние «развёрнуто/свёрнуто» для экранного диктора —
// из коробки. Сводка остаётся на месте, список раскрывается под ней — без
// прыжка вёрстки.
//
// Один элемент (count ≤ 1) — нечего сворачивать: шеврона нет, элемент виден
// сразу (сводка его бы повторила); без элемента — одна строка-сводка.
import type { ReactNode } from "react";
import { DisclosureChevron, summaryClass } from "./Icons";

export interface CollapsibleListProps {
  /** Одна строка-сводка (видна всегда). */
  summary: ReactNode;
  /** Сколько элементов в списке; ≤ 1 — без сворачивания. */
  count: number;
  /** Полный список. */
  children?: ReactNode;
  /** Классы обёртки (отступы снаружи). */
  className?: string;
  /** Открыт при загрузке (например, если в списке ошибка). */
  defaultOpen?: boolean;
}

/** Строка сводки: размер шрифта — от контейнера (14px в карточке, 13px в
 *  плотной таблице), цифры табличные. */
const summaryText = "tnum text-ink";

export default function CollapsibleList({
  summary,
  count,
  children,
  className = "",
  defaultOpen = false,
}: CollapsibleListProps) {
  if (count <= 1) {
    // Единственный элемент и есть «строка»: сводка его бы только повторила.
    // Без элемента (children не передан) — сама сводка, без шеврона.
    return (
      <div className={className} data-collapsible-list="static">
        {children != null ? children : <p className={summaryText}>{summary}</p>}
      </div>
    );
  }
  return (
    <details className={className} data-collapsible-list="" open={defaultOpen || undefined}>
      <summary
        className={`${summaryClass} ${summaryText} min-h-11 w-fit rounded-field transition-colors duration-150 hover:text-honey-ink active:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold desk:min-h-8`}
      >
        <span>{summary}</span>
        <DisclosureChevron />
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
