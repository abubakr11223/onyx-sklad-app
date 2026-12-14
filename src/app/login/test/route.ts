// «Тестовые роли» — вход по ссылке со страницы владельца /accounts/test.
// Открывает сессию ТОЛЬКО тестовой учётки (логин на домене onyx.test),
// активной и с той же tokenVersion, что в ссылке (кнопка «Новые ссылки»
// или отключение учётки отзывают все выданные ссылки). Любая ошибка —
// единый /login?error=magic, причина не раскрывается.
import { NextResponse } from "next/server";
import { SESSION_COOKIE, signSessionToken, verifyTestLoginToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS, userLocale } from "@/lib/i18n/locale";
import { isTestAccountEmail } from "@/lib/test-roles";

export const dynamic = "force-dynamic";

const ONE_DAY = 60 * 60 * 24;

export async function GET(req: Request): Promise<Response> {
  const origin = new URL(req.url).origin;
  const fail = () => NextResponse.redirect(new URL("/login?error=magic", origin));
  try {
    const token = new URL(req.url).searchParams.get("token") ?? "";
    const result = await verifyTestLoginToken(token, Date.now());
    if (!result.ok) return fail();

    const user = await db.user.findFirst({
      where: { id: result.userId, isActive: true },
      select: { id: true, email: true, tokenVersion: true, locale: true },
    });
    if (!user || !isTestAccountEmail(user.email)) return fail();
    if (user.tokenVersion !== result.tokenVersion) return fail();

    // Тестовая сессия — сутки, а не 30 дней: ссылку открывают на время проверки.
    const sessionToken = await signSessionToken(user.id, user.tokenVersion, Date.now(), ONE_DAY * 1000);
    if (!sessionToken) return fail();

    const res = NextResponse.redirect(new URL("/", origin));
    res.cookies.set(SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: ONE_DAY,
    });
    res.cookies.set(LOCALE_COOKIE, userLocale(user), LOCALE_COOKIE_OPTIONS);
    return res;
  } catch (err) {
    console.error("[login/test] error:", err);
    return fail();
  }
}
