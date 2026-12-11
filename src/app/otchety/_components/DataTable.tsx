"use client";

// Таблица отчёта для сотен строк: поиск по названию, сортировка по клику на
// заголовок, первые N строк + «Показать ещё», строка «Итого» по найденному.
// Десктоп (≥1280): таблица с липкой шапкой, первой колонкой и итогом.
// Телефон/планшет: строки-карточки (название + главная цифра, ниже —
// остальные значения мелко), сортировка — выпадающим списком.
// Сортировка пишется в URL (?sort=&dir=) — Excel/PDF выгружают в том же порядке.

import { useMemo, useState } from "react";
import { formatCell, sortRows, totalsRow, type ReportColumn, type ReportRow, type ReportTable, type SortDir } from "@/lib/report-export/types";
import type { Locale } from "@/lib/i18n/locale";

export type DataTableLabels = {
  total: string;
  search: string;
  showMore: string;
  /** «{n} из {all}». */
  shownOf: string;
  nothingFound: string;
  sortBy: string;
  sortAsc: string;
  sortDesc: string;
};

const isNumeric = (c: ReportColumn) => c.kind !== "text" && c.kind !== "date";

function writeSortToUrl(key: string, dir: SortDir) {
  const url = new URL(window.location.href);
  url.searchParams.set("sort", key);
  url.searchParams.set("dir", dir);
  window.history.replaceState(window.history.state, "", url);
}

export default function DataTable({
  table,
  locale,
  labels,
  searchable = false,
  pageSize = 15,
  initialSort,
  primary,
  empty,
  showTotals = true,
}: {
  table: ReportTable;
  locale: Locale;
  labels: DataTableLabels;
  searchable?: boolean;
  pageSize?: number;
  initialSort?: { key: string; dir: SortDir } | null;
  /** Колонка — главная цифра строки на телефоне (по умолчанию первая денежная/числовая). */
  primary?: string;
  empty?: string;
  showTotals?: boolean;
}) {
  const cols = table.columns;
  const first = cols[0];
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: SortDir } | null>(
    initialSort && cols.some((c) => c.key === initialSort.key) ? initialSort : null,
  );
  const [limit, setLimit] = useState(pageSize);

  const textKeys = useMemo(() => cols.filter((c) => c.kind === "text").map((c) => c.key), [cols]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("ru");
    const base = needle
      ? table.rows.filter((r) => textKeys.some((k) => String(r[k] ?? "").toLocaleLowerCase("ru").includes(needle)))
      : table.rows;
    return sort ? sortRows(base, sort.key, sort.dir) : base;
  }, [table.rows, textKeys, q, sort]);
  const totals = showTotals ? totalsRow(table, filtered, labels.total) : null;
  const visible = filtered.slice(0, limit);

  const primaryCol =
    cols.find((c) => c.key === primary) ?? cols.find((c) => c.kind === "money") ?? cols.slice(1).find(isNumeric) ?? cols[1];
  const rest = cols.filter((c) => c !== first && c !== primaryCol);

  const applySort = (key: string, dir: SortDir) => {
    setSort({ key, dir });
    writeSortToUrl(key, dir);
  };
  const toggleSort = (c: ReportColumn) => {
    const dir: SortDir = sort?.key === c.key ? (sort.dir === "desc" ? "asc" : "desc") : isNumeric(c) ? "desc" : "asc";
    applySort(c.key, dir);
  };
  const cell = (r: ReportRow, c: ReportColumn) => formatCell(r[c.key], c, locale);

  if (table.rows.length === 0) {
    return <p className="rounded-card bg-marble px-4 py-6 text-center text-[15px] text-ink-2">{empty}</p>;
  }

  const showSearch = searchable && table.rows.length > 8;

  return (
    <div>
      {(showSearch || cols.length > 1) && (
        <div className="mb-3 flex items-center gap-2">
          {showSearch && (
            <label className="relative min-w-0 flex-1 xl:max-w-sm">
              <span className="sr-only">{labels.search}</span>
              <svg
                viewBox="0 0 16 16"
                width={16}
                height={16}
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.6}
              >
                <circle cx="7" cy="7" r="4.8" />
                <path d="m10.6 10.6 3.4 3.4" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setLimit(pageSize);
                }}
                placeholder={labels.search}
                className="h-11 w-full rounded-field bg-marble pl-9 pr-3 text-[16px] text-ink placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-honey/40 desk:h-9 desk:text-[14px]"
              />
            </label>
          )}
          <label className={`flex shrink-0 items-center xl:hidden ${showSearch ? "" : "ml-auto"}`}>
            <span className="sr-only">{labels.sortBy}</span>
            <select
              value={sort ? `${sort.key}:${sort.dir}` : ""}
              onChange={(e) => {
                const [key, dir] = e.target.value.split(":");
                if (key) applySort(key, dir === "asc" ? "asc" : "desc");
              }}
              className="h-11 max-w-[11rem] truncate rounded-field bg-marble px-3 text-[15px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-honey/40"
            >
              <option value="">{labels.sortBy}</option>
              {cols.map((c) => (
                <option key={c.key} value={`${c.key}:${isNumeric(c) ? "desc" : "asc"}`}>
                  {c.label} {isNumeric(c) ? "↓" : "↑"}
                </option>
              ))}
              {cols.map((c) => (
                <option key={`${c.key}-r`} value={`${c.key}:${isNumeric(c) ? "asc" : "desc"}`}>
                  {c.label} {isNumeric(c) ? "↑" : "↓"}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="rounded-card bg-marble px-4 py-6 text-center text-[15px] text-ink-2">{labels.nothingFound}</p>
      ) : (
        <>
          {/* Телефон / планшет: строки-карточки. */}
          <ul className="divide-y divide-line overflow-hidden rounded-card bg-marble xl:hidden">
            {visible.map((r, i) => (
              <li key={i} className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-[15px] font-medium text-ink" title={String(r[first.key] ?? "")}>
                    {cell(r, first)}
                  </span>
                  {primaryCol && (
                    <span className="tnum shrink-0 text-[15px] font-semibold text-ink">
                      {primaryCol.kind === "money" && primaryCol.currency === "USD" && r[primaryCol.key] != null ? "$" : ""}
                      {cell(r, primaryCol)}
                      {unitOf(primaryCol, locale) && !(primaryCol.kind === "money" && primaryCol.currency === "USD") && (
                        <span className="ml-1 text-[13px] font-normal text-ink-3">{unitOf(primaryCol, locale)}</span>
                      )}
                    </span>
                  )}
                </div>
                {rest.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-ink-2">
                    {rest.map((c) => (
                      <span key={c.key} className="tnum whitespace-nowrap">
                        <span className="text-ink-3">{shortLabel(c)}</span> {cell(r, c)}
                        {c.kind === "area" && r[c.key] !== null && r[c.key] !== undefined ? ` ${areaUnit(locale)}` : ""}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            ))}
            {totals && (
              <li className="bg-ink/[0.03] px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[15px] font-semibold text-ink">{labels.total}</span>
                  {primaryCol && totals[primaryCol.key] !== null && (
                    <span className="tnum text-[15px] font-semibold text-ink">{cell(totals, primaryCol)}</span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-ink-2">
                  {rest
                    .filter((c) => c.total)
                    .map((c) => (
                      <span key={c.key} className="tnum whitespace-nowrap">
                        <span className="text-ink-3">{shortLabel(c)}</span> {cell(totals, c)}
                        {c.kind === "area" ? ` ${areaUnit(locale)}` : ""}
                      </span>
                    ))}
                </div>
              </li>
            )}
          </ul>

          {/* Десктоп: таблица, липкие шапка / первая колонка / итог. */}
          <div className="hidden max-h-[70vh] overflow-auto rounded-card bg-marble xl:block">
            <table className="w-full border-separate border-spacing-0 text-[14px]">
              <thead>
                <tr>
                  {cols.map((c, i) => {
                    const active = sort?.key === c.key;
                    return (
                      <th
                        key={c.key}
                        scope="col"
                        aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
                        className={`sticky top-0 z-10 border-b border-line bg-marble p-0 font-medium text-ink-2 ${
                          i === 0 ? "left-0 z-20 text-left" : "text-right"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(c)}
                          className={`flex w-full items-center gap-1 px-2.5 py-2.5 leading-tight hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-honey/40 ${
                            i === 0 ? "justify-start whitespace-nowrap pl-4" : "justify-end text-right"
                          } ${active ? "text-ink" : ""}`}
                        >
                          {c.label}
                          <span aria-hidden="true" className={`w-3 text-[11px] ${active ? "text-honey-ink" : "text-transparent"}`}>
                            {active && sort!.dir === "asc" ? "▲" : "▼"}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visible.map((r, ri) => (
                  <tr key={ri} className="group">
                    {cols.map((c, i) => (
                      <td
                        key={c.key}
                        className={`border-b border-line px-2.5 py-2.5 group-hover:bg-row-hover ${
                          i === 0
                            ? "sticky left-0 max-w-[16rem] truncate bg-marble pl-4 font-medium text-ink"
                            : "tnum whitespace-nowrap text-right text-ink"
                        }`}
                        title={i === 0 ? String(r[c.key] ?? "") : undefined}
                      >
                        {cell(r, c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {totals && (
                <tfoot>
                  <tr>
                    {cols.map((c, i) => (
                      <td
                        key={c.key}
                        className={`sticky bottom-0 border-t border-line-strong bg-marble px-2.5 py-2.5 font-semibold text-ink ${
                          i === 0 ? "left-0 z-20 pl-4" : "tnum whitespace-nowrap text-right"
                        }`}
                      >
                        {i === 0 ? labels.total : totals[c.key] === null ? "" : cell(totals, c)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {filtered.length > visible.length && (
            <button
              type="button"
              onClick={() => setLimit((n) => n + Math.max(pageSize, 20))}
              className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-card bg-marble text-[15px] font-medium text-honey-ink active:opacity-60 desk:min-h-9 desk:text-[14px]"
            >
              {labels.showMore}
              <span className="tnum font-normal text-ink-3">
                {labels.shownOf.replace("{n}", String(visible.length)).replace("{all}", String(filtered.length))}
              </span>
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** «Выручка, сум» → «Выручка», «Остаток, м²» → «Остаток» (единица — у числа). */
function shortLabel(c: ReportColumn): string {
  if (c.kind === "money") return c.label.replace(/,\s*(сум|so‘m|\$)$/u, "");
  if (c.kind === "area") return c.label.replace(/,\s*[мm]²$/u, "").replace(/^[мm]²$/u, "");
  return c.label;
}

const areaUnit = (locale: Locale) => (locale === "uz" ? "m²" : "м²");

/** Единица главной цифры строки на телефоне. */
function unitOf(c: ReportColumn, locale: Locale): string {
  if (c.kind === "money") return c.currency === "USD" ? "$" : locale === "uz" ? "so‘m" : "сум";
  if (c.kind === "area") return areaUnit(locale);
  return c.label.length <= 10 ? c.label.toLocaleLowerCase("ru") : "";
}
