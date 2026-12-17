// Правка 31 (a, c) — фильтры и поиски без полной перезагрузки страницы.
//
// Обычная GET-форма (<form method="get">: чипы-фильтры, поиск) при отправке
// перезагружала ВСЮ страницу: левое меню прыгало наверх, экран мигал. Теперь
// общий перехват (src/components/SoftNavigation.tsx) превращает такую отправку
// в переход Next.js без перезагрузки и без прокрутки наверх. Ссылка остаётся
// та же, что дал бы браузер, — её можно скопировать и отправить.
//
// Здесь — чистые решения (тестируются без браузера).

/** Форма с этим атрибутом отправляется как раньше (обычной загрузкой). */
export const NATIVE_SUBMIT_ATTR = "data-native-submit";
/** Форма действия в списке: после ответа прокрутка остаётся на месте. */
export const KEEP_SCROLL_ATTR = "data-keep-scroll";
/** Форма поиска со своей логикой на клиенте: живой поиск её не трогает. */
export const OWN_SEARCH_ATTR = "data-own-search";
/** Событие на window: GET-форма ушла переходом без перезагрузки (detail — форма). */
export const SOFT_SUBMIT_EVENT = "onyx:soft-submit";
/** Пауза живого поиска после последней буквы. */
export const LIVE_SEARCH_DELAY_MS = 400;

type FormLike = Pick<HTMLFormElement, "getAttribute" | "hasAttribute"> & {
  method: string;
  action: string;
  target: string;
};

type SubmitterLike = {
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  formAction?: string;
  formMethod?: string;
  formTarget?: string;
} | null;

/**
 * Адрес, на который ушла бы GET-форма, — если её можно открыть переходом
 * Next.js (свой сайт, обычное окно). null — пусть браузер отправит сам.
 */
export function softGetHref(
  form: FormLike,
  submitter: SubmitterLike,
  entries: Iterable<[string, FormDataEntryValue]>,
  origin: string,
): string | null {
  if (form.hasAttribute(NATIVE_SUBMIT_ATTR)) return null;
  const method = (
    submitter?.hasAttribute("formmethod") ? submitter.formMethod ?? "" : form.method ?? ""
  ).toLowerCase();
  if (method !== "get") return null;
  const target = submitter?.hasAttribute("formtarget") ? submitter.formTarget ?? "" : form.target ?? "";
  if (target && target !== "_self") return null;
  const rawAction = submitter?.hasAttribute("formaction") ? submitter.formAction ?? "" : form.action ?? "";
  if (/^\s*javascript:/i.test(rawAction)) return null;
  let url: URL;
  try {
    url = new URL(rawAction || "/", origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const params = new URLSearchParams();
  for (const [name, value] of entries) {
    // Файл в GET-форме браузер отправляет именем файла — у нас таких нет;
    // на всякий случай отдаём такую форму браузеру.
    if (typeof value !== "string") return null;
    params.append(name, value);
  }
  const qs = params.toString();
  return url.pathname + (qs ? `?${qs}` : "") + url.hash;
}

/** Поле, по которому идёт живой поиск: текст/поиск в форме role="search". */
export function isLiveSearchField(el: {
  tagName: string;
  type?: string;
  form?: { getAttribute(name: string): string | null; method?: string } | null;
}): boolean {
  if (el.tagName !== "INPUT") return false;
  const type = (el.type ?? "text").toLowerCase();
  if (type !== "search" && type !== "text") return false;
  const form = el.form;
  if (!form) return false;
  if ((form.method ?? "").toLowerCase() !== "get") return false;
  // Свой поиск на клиенте (лист поиска ⌘K) — не трогаем.
  if (form.getAttribute(OWN_SEARCH_ATTR) !== null) return false;
  return form.getAttribute("role") === "search" || form.getAttribute("data-live-search") !== null;
}

/** Только путь+запрос без хвоста «#…»: сравнение «тот же адрес». */
export function samePlace(a: string, b: string): boolean {
  return a.split("#")[0] === b.split("#")[0];
}

/** Параметр ошибки в адресе (err, error, locErr…): после него прокрутку не держим. */
export function hasErrorParam(search: string): boolean {
  const sp = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  for (const [name, value] of sp) {
    if (!value) continue;
    if (name === "err" || name === "error" || /^[a-z][A-Za-z0-9]*Err$/.test(name)) return true;
  }
  return false;
}
