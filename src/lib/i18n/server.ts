// Язык для серверного кода (server components, server actions, generateMetadata).
//
//   const locale = await getLocale();
//   const m = common[locale];      // словарь из src/i18n/<namespace>.ts
//
// Порядок: cookie `onyx_lang` → сохранённый язык вошедшего сотрудника
// (User.locale) → русский. Accept-Language для сотрудников не смотрим.

import { cache } from "react";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from "./locale";

/**
 * Служебные исключения Next (динамический рендер, postpone) пробрасываем —
 * их нельзя глотать, иначе страница «застынет» статикой.
 */
function isNextControlFlow(e: unknown): boolean {
  return typeof e === "object" && e !== null && ("digest" in e || "$$typeof" in e);
}

/**
 * Язык из профиля по РЕАЛЬНОЙ сессии (та же проверка, что getRealSessionUser:
 * подпись, активный пользователь, tokenVersion). Нет сессии / сбой БД → null.
 * Нужен только когда cookie языка нет (новое устройство до первого входа
 * этой версии) — при входе cookie ставится сразу.
 */
const sessionUserLocale = cache(async (sessionToken: string): Promise<Locale | null> => {
  try {
    const res = await verifySessionToken(sessionToken);
    if (!res.ok) return null;
    const u = await db.user.findFirst({
      where: { id: res.userId, isActive: true },
      select: { locale: true, tokenVersion: true },
    });
    if (!u || u.tokenVersion !== res.tokenVersion) return null;
    return isLocale(u.locale) ? u.locale : null;
  } catch {
    return null;
  }
});

export async function getLocale(): Promise<Locale> {
  let store: Awaited<ReturnType<typeof cookies>>;
  try {
    store = await cookies();
  } catch (e) {
    if (isNextControlFlow(e)) throw e;
    // Вне запроса (юнит-тест без мока next/headers, скрипт) — русский.
    return DEFAULT_LOCALE;
  }
  const fromCookie = store.get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  const session = store.get(SESSION_COOKIE)?.value;
  if (session) return (await sessionUserLocale(session)) ?? DEFAULT_LOCALE;
  return DEFAULT_LOCALE;
}
