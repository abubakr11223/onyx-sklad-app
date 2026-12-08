// TZ №8 v2 — server component: auth check + env + tg deep-link. Vizual butun
// LoginPageClient'da (statik logo + forma, animatsiyasiz). Behavior avvalgidek.
import { redirect } from "next/navigation";
import { getRealSessionUser } from "@/lib/session";
import { safeLocalPath } from "@/lib/safe-path";
import { LoginPageClient } from "./LoginPageClient";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const sp = await searchParams;
  // Тот же фильтр, что у серверного действия входа: «/\host», «//host»,
  // «%5C» и т.п. → «/» (иначе вошедший пользователь уходит на чужой сайт).
  const next = safeLocalPath(sp.next, "/");
  const magicError = sp.error === "magic";
  const loginError = sp.error === "login";
  // Аудит 2026-08-10 — отдельная причина: пароль может быть ВЕРНЫМ, дело в
  // числе попыток. Без своего текста сотрудник начнёт менять рабочий пароль.
  const throttledError = sp.error === "throttled";

  const me = await getRealSessionUser();
  if (me) redirect(next);

  const botUsername =
    process.env.TELEGRAM_BOT_USERNAME ??
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ??
    "";
  const tgDeepLink = botUsername
    ? `https://t.me/${botUsername}?start=login`
    : null;

  return (
    <LoginPageClient
      next={next}
      loginError={loginError}
      throttledError={throttledError}
      magicError={magicError}
      tgDeepLink={tgDeepLink}
    />
  );
}
