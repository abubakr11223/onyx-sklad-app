// Офлайн: какие разделы приложения сохранить заранее (public/sw.js,
// сообщение {type:"prefetch"}). Берём ссылки меню (<nav>) и разделов —
// адреса из одного сегмента (/prodazha, /klienty) и хабы (/hub/…). Карточки
// (/klienty/123) не качаем заранее — их слишком много; они сохраняются,
// когда их открывают.

/** Сколько разделов отправить за раз (столько же ограничивает SW). */
export const PREFETCH_LIMIT = 24;
/** Пауза после загрузки страницы — сначала то, что видит пользователь. */
export const PREFETCH_DELAY_MS = 2500;
export const PREFETCHED_KEY = "onyx-prefetched";

const NEVER = /^\/(api|login|logout|tg|_next)(\/|$)/;

/** Раздел приложения (а не карточка): /x или /hub/x. */
export function isSectionPath(pathname: string): boolean {
  if (NEVER.test(pathname)) return false;
  if (pathname === "/") return true;
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 1) return true;
  return parts.length === 2 && parts[0] === "hub";
}

/**
 * Адреса для сохранения заранее: сначала ссылки меню, затем разделы со
 * страницы. Только свой сайт, без загрузок, новых окон и одноразовых токенов.
 */
export function prefetchUrls(doc: Document, origin: string, limit = PREFETCH_LIMIT): string[] {
  const anchors = [
    ...Array.from(doc.querySelectorAll<HTMLAnchorElement>("nav a[href]")),
    ...Array.from(doc.querySelectorAll<HTMLAnchorElement>("a[href]")),
  ];
  const current = doc.location ? doc.location.pathname + doc.location.search : "";
  const out: string[] = [];
  const seen = new Set<string>();
  for (const a of anchors) {
    if (out.length >= limit) break;
    if (a.hasAttribute("download")) continue;
    const target = a.getAttribute("target");
    if (target && target !== "_self") continue;
    let url: URL;
    try {
      url = new URL(a.getAttribute("href") ?? "", origin);
    } catch {
      continue;
    }
    if (url.origin !== origin) continue;
    if (!isSectionPath(url.pathname)) continue;
    if (/(^|[?&])(token|t|code)=/i.test(url.search)) continue;
    const path = url.pathname + url.search;
    if (path === current || seen.has(path)) continue;
    seen.add(path);
    out.push(path);
  }
  return out;
}

/** Убрать уже отправленные в этой сессии и запомнить новые. */
export function takeNew(urls: string[], storage: Pick<Storage, "getItem" | "setItem">): string[] {
  let done: string[] = [];
  try {
    done = JSON.parse(storage.getItem(PREFETCHED_KEY) || "[]") as string[];
  } catch {
    done = [];
  }
  const fresh = urls.filter((u) => !done.includes(u));
  if (fresh.length) {
    try {
      storage.setItem(PREFETCHED_KEY, JSON.stringify([...done, ...fresh]));
    } catch {
      /* приватный режим */
    }
  }
  return fresh;
}
