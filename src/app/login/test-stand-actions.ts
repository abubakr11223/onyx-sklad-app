"use server";
// TEST STEND (faqat `test/stend-100` branch'i): rol bo'yicha bir bosishda kirish.
// Production'da ishlamaydi; baza — alohida onyx_test.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, signSessionToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS, userLocale } from "@/lib/i18n/locale";
import { TEST_STAND_ROLES } from "./test-stand-roles";

export async function testStandLogin(formData: FormData): Promise<void> {
  if (process.env.VERCEL_ENV === "production") redirect("/login");
  const key = String(formData.get("role") ?? "");
  const spec = TEST_STAND_ROLES.find((r) => r.key === key);
  if (!spec) redirect("/login");
  const user = await db.user.findFirst({
    where: { email: spec.email, isActive: true },
    select: { id: true, tokenVersion: true, locale: true },
  });
  if (!user) redirect("/login?error=login");
  const token = await signSessionToken(user.id, user.tokenVersion);
  if (!token) redirect("/login?error=login");
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24,
  });
  store.set(LOCALE_COOKIE, userLocale(user), LOCALE_COOKIE_OPTIONS);
  redirect("/");
}
