// U2-C — /prodazha: две вкладки «Продажа» | «История». История — своя
// вкладка (?view=history), а не длинный список под формой. Старые ссылки с
// фильтрами истории (?from=&to=…, ?q=… из заявок, ?retOk= после возврата)
// открывают историю сами — без правок в чужих файлах.

type Params = Record<string, string | string[] | undefined>;

export type SaleView = "sell" | "history";

/** Параметры, которые имеют смысл только во вкладке «История». */
export const HISTORY_PARAMS = ["from", "to", "q", "returned", "after", "retOk", "retErr"] as const;

function first(v: string | string[] | undefined): string {
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
}

export function saleViewFromParams(sp: Params): SaleView {
  const v = first(sp.view);
  if (v === "history") return "history";
  if (v === "sell") return "sell";
  return HISTORY_PARAMS.some((k) => first(sp[k]) !== "") ? "history" : "sell";
}

/** Ссылка на историю с теми же фильтрами (и курсором, если есть). */
export function saleHistoryHref(filters: {
  from?: string;
  to?: string;
  q?: string;
  returned?: string;
  after?: string;
}): string {
  const p = new URLSearchParams({ view: "history" });
  for (const k of ["from", "to", "q", "returned", "after"] as const) {
    const v = filters[k];
    if (v) p.set(k, v);
  }
  return `/prodazha?${p.toString()}`;
}
