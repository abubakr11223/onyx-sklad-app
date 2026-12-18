// R6 — Login-gate (Next.js 16: proxy convention; was middleware.ts).
// Sessiyasiz so'rovlarni /login ga yo'naltiradi.
//
// YENGIL & EDGE-XAVFSIZ: faqat session-cookie IMZOSINI tekshiradi
// (verifySessionToken — Web Crypto, DB YO'Q, node:crypto YO'Q). Rol/huquq
// tekshiruvi bu yerda EMAS — sahifalar va server-action'lar o'zlari qayta
// tekshiradi (defense-in-depth). Gate faqat «kirganmi/kirmaganmi»ni hal qiladi.
//
// BUG-OWN trust: proxy runs on public paths too (login/api/q/tg) so it can
// STRIP a client-forged x-onyx-gated header before RootLayout. Only gated
// routes with a valid session signature SET the stamp.
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import {
  GATED_REQUEST_HEADER,
  isProxyPublicPath,
  stripClientGatedHeader,
} from "@/lib/gated-request";
import { publicBaseUrl } from "@/lib/domains";
import { guestRootTarget, legacyRedirectTarget } from "@/lib/legacy-domain";

export async function proxy(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  // Старый адрес (vercel.app) в браузере → тот же путь на основном домене.
  const moved = legacyRedirectTarget(
    {
      host: req.headers.get("host") ?? req.nextUrl.host,
      method: req.method,
      pathname,
      search: req.nextUrl.search,
      headers: req.headers,
    },
    publicBaseUrl(),
  );
  // 307, не 308: браузер не запоминает навсегда — переезд можно откатить.
  if (moved) return NextResponse.redirect(moved, 307);

  // Always start from request headers and drop any client-supplied stamp.
  const headers = new Headers(req.headers);
  stripClientGatedHeader(headers);

  // Public entry: strip only, never gate, never re-stamp.
  if (isProxyPublicPath(pathname)) {
    return NextResponse.next({ request: { headers } });
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  // Аудит ТЗ №7 #9 — verify: signature+expiry only on Edge.
  // tokenVersion / isActive / existence — session.ts (Node + DB).
  const res = token ? await verifySessionToken(token) : null;
  if (res?.ok) {
    // Signature OK — stamp path for layout stale-session re-login.
    // Overwrites any residual value (already deleted above).
    headers.set(
      GATED_REQUEST_HEADER,
      req.nextUrl.pathname + req.nextUrl.search,
    );
    return NextResponse.next({ request: { headers } });
  }

  // Гость в браузере на главной — витрина (каталог), не экран входа.
  const showroom = guestRootTarget({ method: req.method, pathname, headers: req.headers });
  if (showroom) {
    const url = req.nextUrl.clone();
    url.pathname = showroom;
    url.search = "";
    return NextResponse.redirect(url, 307);
  }

  // No/invalid session → /login. Keep ?next for return path (local only).
  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  const target = req.nextUrl.pathname + req.nextUrl.search;
  if (target && target !== "/login") {
    loginUrl.searchParams.set("next", target);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    // Run on app pages AND public paths (login/api/q/tg) so the header strip
    // always happens. Still skip static assets and files with extensions.
    "/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)",
  ],
};
