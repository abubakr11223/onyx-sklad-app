// Ссылки фильтров отчёта: текущие параметры + изменение (null — убрать).
// Чистый модуль (сервер и клиент).

export type QueryState = Record<string, string | null | undefined>;

export function hrefWith(path: string, current: QueryState, patch: QueryState = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...current, ...patch })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
