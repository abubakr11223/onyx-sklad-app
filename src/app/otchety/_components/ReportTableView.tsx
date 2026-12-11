// Таблица отчёта (ReportTable из src/lib/report-export) — ТА ЖЕ структура,
// что уходит в Excel и на печать, поэтому цифры экрана и файла совпадают.
// ≥1280px и на печати — .onyx-table; на телефоне — строки ListRow.

import { ListRow, ListSection } from "@/components/ui/List";
import { formatCell, type ReportTable } from "@/lib/report-export/types";
import type { Locale } from "@/lib/i18n/locale";
import type { OtchetyT } from "@/i18n/otchety";

export default function ReportTableView({
  table,
  locale,
  t,
  limit,
  emptyText,
  id,
}: {
  table: ReportTable;
  locale: Locale;
  t: OtchetyT;
  /** Сколько строк показать на экране (всё — в Excel). */
  limit?: number;
  emptyText?: string;
  id?: string;
}) {
  const rows = limit ? table.rows.slice(0, limit) : table.rows;
  const cut = limit && table.rows.length > limit ? t.showFirst(limit, table.rows.length) : null;
  const [first, ...rest] = table.columns;
  const footer = [table.note, cut].filter(Boolean).join(" ");
  const isNum = (k: string) => k !== "text" && k !== "date";

  if (table.rows.length === 0) {
    return (
      <ListSection id={id} title={table.title} footer={table.note}>
        <ListRow title={<span className="text-ink-2">{emptyText ?? t.empty}</span>} />
      </ListSection>
    );
  }

  return (
    <section id={id} className="mb-6 break-inside-avoid-page">
      {/* Телефон / планшет: строки. */}
      <ListSection title={table.title} footer={footer || undefined} className="mb-0 xl:hidden print:hidden" as="div">
        {rows.map((r, i) => (
          <ListRow
            key={i}
            title={formatCell(r[first.key] ?? null, first.kind, locale)}
            subtitle={
              <span className="tnum">
                {rest
                  .filter((c) => r[c.key] !== null && r[c.key] !== undefined && r[c.key] !== "")
                  .map((c) => `${c.label}: ${formatCell(r[c.key] ?? null, c.kind, locale)}`)
                  .join(" · ")}
              </span>
            }
          />
        ))}
        {table.footer && (
          <ListRow
            title={<span className="font-semibold">{formatCell(table.footer[first.key] ?? null, first.kind, locale)}</span>}
            subtitle={
              <span className="tnum">
                {rest
                  .filter((c) => table.footer![c.key] !== null && table.footer![c.key] !== undefined && table.footer![c.key] !== "")
                  .map((c) => `${c.label}: ${formatCell(table.footer![c.key] ?? null, c.kind, locale)}`)
                  .join(" · ")}
              </span>
            }
          />
        )}
      </ListSection>

      {/* Десктоп и печать: таблица. */}
      <div className="hidden xl:block print:block">
        <h2 className="px-4 pb-2 text-[17px] font-semibold text-ink-2">{table.title}</h2>
        <div className="onyx-table-wrap">
          <table className="onyx-table text-[15px]">
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th key={c.key} className={`py-2.5 px-3 ${isNum(c.kind) ? "text-right" : ""}`}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {table.columns.map((c) => (
                    <td key={c.key} className={`py-2.5 px-3 ${isNum(c.kind) ? "tnum text-right whitespace-nowrap" : ""}`}>
                      {formatCell(r[c.key] ?? null, c.kind, locale)}
                    </td>
                  ))}
                </tr>
              ))}
              {table.footer && (
                <tr className="font-semibold">
                  {table.columns.map((c) => (
                    <td key={c.key} className={`py-2.5 px-3 ${isNum(c.kind) ? "tnum text-right whitespace-nowrap" : ""}`}>
                      {table.footer![c.key] === null || table.footer![c.key] === undefined
                        ? ""
                        : formatCell(table.footer![c.key] ?? null, c.kind, locale)}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {footer && <p className="px-4 pt-2 text-[13px] text-ink-2">{footer}</p>}
      </div>
    </section>
  );
}
