// Тендер T-03 / T-21 — списки справочников («Теги», «Поставщики», архив
// видов) на сотни и тысячи строк: поиск по названию + «Показать ещё».
// «Показать ещё» = тот же запрос с большим limit (take limit+1 — есть ли ещё).

export const LIST_PAGE = 50;
export const LIST_MAX = 2000;
export const LIST_QUERY_MAX = 80;

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/** ?limit= → кратное странице число в [LIST_PAGE, LIST_MAX]. */
export function parseListLimit(raw: string | string[] | undefined, page = LIST_PAGE): number {
  const n = Number.parseInt(one(raw), 10);
  if (!Number.isFinite(n) || n <= page) return page;
  return Math.min(LIST_MAX, Math.ceil(n / page) * page);
}

/** ?q= → строка поиска (обрезанная, схлопнутые пробелы, до 80 символов). */
export function parseListQuery(raw: string | string[] | undefined): string {
  return one(raw).trim().replace(/\s+/g, " ").slice(0, LIST_QUERY_MAX);
}

/** Строки страницы из take(limit+1): обрезать и сказать, есть ли ещё. */
export function pageRows<T>(rows: T[], limit: number): { rows: T[]; hasMore: boolean } {
  return rows.length > limit ? { rows: rows.slice(0, limit), hasMore: true } : { rows, hasMore: false };
}
