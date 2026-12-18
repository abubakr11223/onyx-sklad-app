// Переезд на свой домен: браузер, открывший старый адрес (vercel.app), уводим
// на тот же путь основного домена. Не трогаем:
//  • приложения старых сборок (WebView: iOS без «Safari/», Android «; wv)») —
//    у них в App-Bound Domains только старый адрес, переход наружу их сломает;
//  • /api/* — вебхук бота, кроны, /api/version у старых приложений;
//  • фоновые запросы Next (RSC, prefetch, server actions) и не-GET —
//    уводим только открытие страницы.
import { LEGACY_BASE_URL } from "@/lib/domains";

export const LEGACY_HOST = new URL(LEGACY_BASE_URL).host;

/** Встроенный WebView (наше приложение, Telegram, Instagram…), а не браузер. */
export function isEmbeddedWebView(ua: string): boolean {
  if (!ua) return true;
  if (/;\s*wv\)/.test(ua)) return true; // Android WebView
  const apple = /\b(iPhone|iPad|iPod)\b/.test(ua);
  return apple && !/\bSafari\//.test(ua); // WKWebView без «Safari/»
}

export interface LegacyRequest {
  host: string;
  method: string;
  pathname: string;
  search: string;
  headers: Headers;
}

/** Куда увести запрос со старого домена; null — оставить как есть. */
export function legacyRedirectTarget(req: LegacyRequest, primaryBase: string): string | null {
  if (req.host.toLowerCase() !== LEGACY_HOST) return null;
  let primary: URL;
  try {
    primary = new URL(primaryBase);
  } catch {
    return null;
  }
  if (primary.host === LEGACY_HOST) return null;
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  if (req.pathname === "/api" || req.pathname.startsWith("/api/")) return null;
  const h = req.headers;
  if (h.get("rsc") || h.get("next-router-prefetch") || h.get("next-action")) return null;

  // Главная защита фоновых запросов: в proxy Next уже снял RSC-заголовок и
  // ?_rsc, а fetch() браузера всегда шлёт Sec-Fetch-Dest: empty.
  const dest = h.get("sec-fetch-dest");
  if (dest && dest !== "document") return null;
  if (isEmbeddedWebView(h.get("user-agent") ?? "")) return null;
  return `${primary.origin}${req.pathname}${req.search}`;
}

/**
 * Гость открыл главную (onyxstone.uz) в обычном браузере — сразу витрина
 * /katalog, а не экран входа. Приложение и Telegram (встроенный WebView) и
 * не-страничные запросы (fetch, RSC) — как раньше: на /login.
 */
export function guestRootTarget(req: { method: string; pathname: string; headers: Headers }): string | null {
  if (req.pathname !== "/") return null;
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const dest = req.headers.get("sec-fetch-dest");
  if (dest && dest !== "document") return null;
  if (req.headers.get("rsc")) return null;
  if (isEmbeddedWebView(req.headers.get("user-agent") ?? "")) return null;
  return "/katalog";
}
