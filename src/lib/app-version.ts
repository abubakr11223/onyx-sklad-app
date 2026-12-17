// Защита от «рассинхрона версий» (deployment skew).
//
// Приложение (iOS/Android) и вкладка браузера живут часами, а сайт за это
// время деплоится заново. Старый клиент при следующем переходе получает
// ответ новой сборки, Next.js делает полную перезагрузку прямо посреди
// перехода — WebKit её обрывает, и приложение показывает «Onyx не открылся».
//
// Решение: клиент знает id своей сборки (вшит при build), сервер отдаёт id
// текущей (/api/version). Если они разошлись:
//  • при возвращении в приложение (страница снова видима) — тихо
//    перезагружаемся, если пользователь ничего не вводит;
//  • при нажатии на внутреннюю ссылку — переходим обычной загрузкой
//    страницы (location.assign) вместо клиентского перехода Next.js.
// Повторная перезагрузка под тот же id сервера — не чаще раза за сессию
// (без петель).

/** Id сборки, вшитый в клиентский бандл (next.config.ts → env). */
export const CLIENT_BUILD_ID: string = process.env.NEXT_PUBLIC_BUILD_ID || "dev";

/**
 * Сборка под Vercel Skew Protection (next.config.ts): старая вкладка ходит в
 * свою сборку, переходы Next.js после деплоя не ломаются — полная загрузка не
 * нужна, обновляемся только в безопасный момент.
 */
export const SKEW_PROTECTED: boolean = process.env.NEXT_PUBLIC_SKEW_PROTECTION === "1";

/**
 * Клиент устарел и защиты нет: следующий переход Next.js всё равно станет
 * полной загрузкой. Общий флаг (VersionWatcher ставит, SoftNavigation читает:
 * тогда фильтры уходят обычной отправкой формы — как раньше).
 */
let staleClient = false;
export function markClientStale(): void {
  staleClient = true;
}
export function needsHardNavigation(): boolean {
  return staleClient && !SKEW_PROTECTED;
}

export const VERSION_URL = "/api/version";
export const RELOADED_KEY = "onyx-reloaded-for";

/** Сборки различаются (dev и пустые id никогда не считаются «устаревшими»). */
export function isStale(clientId: string, serverId: string | null | undefined): boolean {
  if (!serverId || serverId === "dev" || clientId === "dev") return false;
  return clientId !== serverId;
}

/** Поле, в котором пользователь сейчас что-то вводит или уже ввёл. */
export function hasUnsavedInput(doc: Document): boolean {
  const active = doc.activeElement as HTMLElement | null;
  if (active) {
    const tag = active.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || active.isContentEditable) {
      return true;
    }
  }
  for (const el of Array.from(doc.querySelectorAll("input, textarea"))) {
    const field = el as HTMLInputElement | HTMLTextAreaElement;
    if (field.disabled || field.readOnly) continue;
    if (field instanceof HTMLInputElement) {
      const type = field.type;
      if (type === "hidden" || type === "submit" || type === "button" || type === "reset") continue;
      if (type === "checkbox" || type === "radio") {
        if (field.checked !== field.defaultChecked) return true;
        continue;
      }
      if (type === "file") {
        if (field.files && field.files.length > 0) return true;
        continue;
      }
    }
    if (field.value !== field.defaultValue) return true;
  }
  for (const el of Array.from(doc.querySelectorAll("select"))) {
    for (const opt of Array.from((el as HTMLSelectElement).options)) {
      if (opt.selected !== opt.defaultSelected) return true;
    }
  }
  return false;
}

/** Уже перезагружались ради этой версии сервера в этой сессии? */
export function alreadyReloadedFor(serverId: string, storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(RELOADED_KEY) === serverId;
  } catch {
    return false;
  }
}

export function markReloadedFor(serverId: string, storage: Pick<Storage, "setItem">): void {
  try {
    storage.setItem(RELOADED_KEY, serverId);
  } catch {
    /* приватный режим — просто без отметки */
  }
}

/**
 * Ссылку нужно открыть полной загрузкой страницы (а не переходом Next.js)?
 * Только обычный клик левой кнопкой по внутренней ссылке без target/download.
 */
export function hardNavigationHref(
  event: Pick<MouseEvent, "defaultPrevented" | "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">,
  anchor: HTMLAnchorElement | null,
  origin: string,
): string | null {
  if (!anchor || event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  if (anchor.hasAttribute("download")) return null;
  const target = anchor.getAttribute("target");
  if (target && target !== "_self") return null;
  const raw = anchor.getAttribute("href");
  if (!raw || raw.startsWith("#")) return null;
  let url: URL;
  try {
    url = new URL(anchor.href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.pathname + url.search + url.hash;
}

/** Id сборки, которая сейчас на сервере; null — сеть не ответила. */
export async function fetchServerBuildId(): Promise<string | null> {
  try {
    const res = await fetch(VERSION_URL, { cache: "no-store", credentials: "omit" });
    if (!res.ok) return null;
    const data = (await res.json()) as { id?: unknown };
    return typeof data.id === "string" ? data.id : null;
  } catch {
    return null;
  }
}

/** Пауза после события load: WebKit успевает закрыть загрузку страницы. */
export const AFTER_LOAD_MS = 150;

/**
 * Дождаться полной загрузки страницы (document.readyState === "complete").
 *
 * ВАЖНО для iOS-приложения: новая полная загрузка, начатая, пока текущая
 * страница ещё грузится (картинки, скрипты), обрывает текущую. Capacitor
 * считает обрыв ошибкой и показывает «Onyx не открылся». Поэтому любая
 * перезагрузка/переход полной загрузкой — только после этого.
 */
export function whenPageLoaded(doc: Document = document, win: Window = window): Promise<void> {
  return new Promise((resolve) => {
    const done = () => win.setTimeout(resolve, AFTER_LOAD_MS);
    if (doc.readyState === "complete") done();
    else win.addEventListener("load", done, { once: true });
  });
}

/**
 * Перезагрузить страницу ради новой сборки сервера: один раз на версию,
 * только после полной загрузки. false — уже перезагружались, не трогаем.
 */
export async function reloadForBuild(serverId: string): Promise<boolean> {
  if (alreadyReloadedFor(serverId, sessionStorage)) return false;
  markReloadedFor(serverId, sessionStorage);
  await whenPageLoaded();
  window.location.reload();
  return true;
}
