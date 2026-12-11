// U1-B — «Поиск по описанию» / «Найти по фото» на /poisk (чистые помощники).
//
// Разбор фразы или фото делает ai-search.ts и отдаёт параметры каталога
// (rock, color, tone, pat, vein, tcolor, l, w, t, q + ai=<фраза> или
// aiPhoto=1/0). Сотрудник остаётся на /poisk: страница видит ai/aiPhoto и
// показывает найденные виды у себя, а не уводит в /katalog.

type SP = Record<string, string | string[] | undefined>;

/** Сколько видов показываем в ответе (дальше — «уточните запрос»). */
export const DESCRIBE_RESULTS_LIMIT = 30;

/** Параметры, которые описывают поиск по описанию/фото (и только они). */
export const DESCRIBE_PARAM_KEYS = [
  "ai",
  "aiPhoto",
  "aiFail",
  "q",
  "rock",
  "color",
  "tcolor",
  "tone",
  "pat",
  "vein",
  "l",
  "w",
  "t",
] as const;

function one(sp: SP, k: string): string {
  const v = sp[k];
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
}

/** Куда вернуть сотрудника после разбора запроса — всегда /poisk. */
export function poiskDescribeHref(params: URLSearchParams): string {
  const p = new URLSearchParams();
  for (const k of DESCRIBE_PARAM_KEYS) {
    const v = params.get(k);
    if (v) p.set(k, v);
  }
  const s = p.toString();
  return `/poisk${s ? `?${s}` : ""}#results`;
}

/** Обычный поиск /poisk (название / размер): форма → адрес результата. */
export function poiskSearchHref(fd: { get(name: string): unknown }): string {
  const p = new URLSearchParams();
  // Тендер ТЗ T-03 — tag / app (чипы) переживают новый поиск.
  for (const k of ["q", "l", "w", "tag", "app"] as const) {
    const v = String(fd.get(k) ?? "").trim().slice(0, 120);
    if (v) p.set(k, v);
  }
  // Тендер T-20 — форма заказа («стороны|углы», poisk-shape.ts).
  const fs = String(fd.get("fs") ?? "").trim();
  if (fs && fs.length <= 400) p.set("fs", fs);
  const s = p.toString();
  return `/poisk${s ? `?${s}` : ""}`;
}

/** На /poisk открыт ответ поиска по описанию или по фото. */
export function isDescribeMode(sp: SP): boolean {
  return one(sp, "ai") !== "" || one(sp, "aiPhoto") !== "";
}

/** Та же выдача без одного фильтра (чип «✕»). ai/aiPhoto чипов не имеют и остаются. */
export function describeHrefWithout(sp: SP, drop: readonly string[]): string {
  const p = new URLSearchParams();
  for (const k of DESCRIBE_PARAM_KEYS) {
    if (drop.includes(k)) continue;
    const v = one(sp, k);
    if (v) p.set(k, v);
  }
  return `/poisk?${p.toString()}#results`;
}
