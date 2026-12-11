// Общее для страниц отчётов: разбор searchParams и подписи таблиц.

import type { OtchetyT } from "@/i18n/otchety";
import type { DataTableLabels } from "./DataTable";
import type { SortDir } from "@/lib/report-export/types";

export type SP = Record<string, string | string[] | undefined>;

export const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

/** Параметры отчёта из URL (то же, что читает /api/report/<name>). */
export function readParams(sp: SP) {
  return {
    p: first(sp.p),
    from: first(sp.from),
    to: first(sp.to),
    g: first(sp.g),
    cur: first(sp.cur),
    tab: first(sp.tab),
    sort: first(sp.sort),
    dir: first(sp.dir),
  };
}

export function initialSort(sp: SP, fallback: { key: string; dir: SortDir } | null = null): { key: string; dir: SortDir } | null {
  const key = first(sp.sort);
  if (!key) return fallback;
  return { key, dir: first(sp.dir) === "asc" ? "asc" : "desc" };
}

export function tableLabels(t: OtchetyT): DataTableLabels {
  return {
    total: t.total,
    search: t.search,
    showMore: t.showMore,
    shownOf: t.shownOf("{n}", "{all}"),
    nothingFound: t.nothingFound,
    sortBy: t.sortBy,
    sortAsc: t.sortAsc,
    sortDesc: t.sortDesc,
  };
}
