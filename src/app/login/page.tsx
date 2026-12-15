// TZ №8 v2 — server component: auth check + env + tg deep-link. Vizual butun
// LoginPageClient'da (statik logo + forma, animatsiyasiz). Behavior avvalgidek.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { TWO_FACTOR_COOKIE, verifyTwoFactorToken } from "@/lib/auth";
import { getRealSessionUser } from "@/lib/session";
import { safeLocalPath } from "@/lib/safe-path";
import { LoginPageClient } from "./LoginPageClient";
import { TestStandPanel } from "./TestStandPanel";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; step?: string; ok?: string }>;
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

  // T-16 — второй шаг показываем, только если «полувход» действителен
  // (иначе обычная форма: устаревшая ссылка ?step=code не прячет пароль).
  const pending =
    sp.step === "code"
      ? await verifyTwoFactorToken((await cookies()).get(TWO_FACTOR_COOKIE)?.value ?? "")
      : null;
  const codeStep = pending?.ok === true;
  // Коды ошибок второго шага (src/i18n/two-factor.ts → errors).
  const TWO_FACTOR_ERRORS = ["code", "code_expired", "code_send", "no_telegram", "resend_wait"] as const;
  const twoFactorError = (TWO_FACTOR_ERRORS as readonly string[]).includes(sp.error ?? "")
    ? (sp.error as (typeof TWO_FACTOR_ERRORS)[number])
    : null;

  const botUsername =
    process.env.TELEGRAM_BOT_USERNAME ??
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ??
    "";
  const tgDeepLink = botUsername
    ? `https://t.me/${botUsername}?start=login`
    : null;

  return (
    <>
    <LoginPageClient
      next={next}
      loginError={loginError}
      throttledError={throttledError}
      magicError={magicError}
      tgDeepLink={tgDeepLink}
      codeStep={codeStep}
      twoFactorError={twoFactorError}
      codeResent={codeStep && sp.ok === "resent"}
    />
    <TestStandPanel />
    </>
  );
}
