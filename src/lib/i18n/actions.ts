"use server";

// Переключатель RU | UZ для всего приложения: cookie на год, выбор вошедшего
// сотрудника — ещё и в профиль (User.locale), чтобы новое устройство открылось
// на его языке. Потом — назад на ту же страницу; `back` только по белому
// списку (safeLocaleBack), без open-redirect. Входа не требует: переключатель
// есть и на /login (тогда сохраняется только cookie).

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS, isLocale, safeLocaleBack } from "./locale";

export async function setLocale(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const locale = String(formData.get("locale") ?? "");
  const back = safeLocaleBack(formData.get("back"));
  if (isLocale(locale)) {
    (await cookies()).set(LOCALE_COOKIE, locale, LOCALE_COOKIE_OPTIONS);
    try {
      // Только реальная сессия (подпись + активный + tokenVersion).
      const me = await getRealSessionUser();
      if (me) await db.user.update({ where: { id: me.id }, data: { locale } });
    } catch (e) {
      // Профиль не сохранился — язык на этом устройстве всё равно сменён.
      console.error("[i18n] setLocale: save User.locale:", e);
    }
  }
  redirect(back);
}
