"use client";

// /login — экран входа в стиле iOS (F2-D, 2026-12): травертин, статичный
// логотип, «ONYX», два поля в одном белом сгруппированном блоке (как вход в
// приложениях iOS), большая медовая кнопка «Войти». Без 3D, свечения и
// анимаций появления. На телефоне (390×844) email, пароль и «Войти» видны без
// прокрутки; поля 16px (iOS не увеличивает страницу при фокусе), 48px.
// Тёмная тема — автоматически: только токены globals.css (они меняются под .dark).
//
// Server component (page.tsx) проверяет сессию и env, сюда приходят флаги.
// loginWithPassword — "use server" action в обычной <form action>. Стили —
// scoped <style> ниже.

import { useFormStatus } from "react-dom";
import { cancelLoginCode, loginWithPassword, resendLoginCode, verifyLoginCode } from "./actions";
import { LOGO_SPHERE_SRC } from "@/components/login/logo-asset";
import LanguageSwitch from "@/components/LanguageSwitch";
import { useLocale } from "@/lib/i18n/client";
import auth from "@/i18n/auth";
import twoFactorDict from "@/i18n/two-factor";

type TwoFactorError = "code" | "code_expired" | "code_send" | "no_telegram" | "resend_wait";

interface LoginPageClientProps {
  next: string;
  loginError: boolean;
  /** Аудит 2026-08-10 — превышено число попыток (пароль мог быть верным). */
  throttledError?: boolean;
  magicError: boolean;
  tgDeepLink: string | null;
  /** T-16 — пароль принят, ждём код из Telegram. */
  codeStep?: boolean;
  twoFactorError?: TwoFactorError | null;
  codeResent?: boolean;
}

/** «Войти»: пока форма уходит — заблокирована (двойной тап не шлёт дважды). */
function SubmitLogin({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className="login-button-primary"
      disabled={pending}
      aria-busy={pending || undefined}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}

export function LoginPageClient({
  next,
  loginError,
  throttledError = false,
  magicError,
  tgDeepLink,
  codeStep = false,
  twoFactorError = null,
  codeResent = false,
}: LoginPageClientProps) {
  const locale = useLocale();
  const m = auth[locale];
  const tf = twoFactorDict[locale];
  const errorText = loginError
    ? m.errLogin
    : throttledError
      ? m.errThrottled
      : magicError
        ? m.errMagic
        : twoFactorError && twoFactorError !== "code"
          ? tf.errors[twoFactorError]
          : null;
  // Неверный код — ошибка у самого поля, а не баннером сверху.
  const codeFieldError = codeStep && twoFactorError === "code" ? tf.errors.code : null;

  return (
    // Витрина: тёмный оникс гостя (globals.css .dark.pub) — как каталог.
    <main className="login-root dark pub">
      <div className="login-top">
        <a href="/katalog" className="login-showroom-link">
          <span aria-hidden>←</span> {m.showroomLink}
        </a>
        <LanguageSwitch tone="dark" className="w-28" />
      </div>

      <div className="login-column">
        <header className="login-header">
          {/* Настоящий логотип компании (541×541, уже обрезан по кругу). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={LOGO_SPHERE_SRC}
            alt=""
            aria-hidden="true"
            width={104}
            height={104}
            className="login-logo"
            data-testid="login-logo"
          />
          <h1 className="login-wordmark">ONYX</h1>
          <span className="login-rule" aria-hidden="true" />
        </header>

        {errorText && (
          <div className="login-alert" role="alert">
            {errorText}
          </div>
        )}

        {codeStep && codeResent && !errorText && (
          <div className="login-alert login-alert-ok" role="status">
            {tf.resent}
          </div>
        )}

        {codeStep ? (
          <>
            {/* T-16 — второй шаг: код из Telegram. */}
            <form action={verifyLoginCode} className="login-form">
              <input type="hidden" name="next" value={next} />
              <h2 className="login-code-title">{tf.codeTitle}</h2>
              <div className="login-group">
                <label className="login-field">
                  <span className="login-label">{tf.codeLabel}</span>
                  <input
                    id="login-code"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9 ]*"
                    maxLength={7}
                    placeholder={tf.codePlaceholder}
                    required
                    autoFocus
                    aria-invalid={codeFieldError ? true : undefined}
                    aria-describedby={codeFieldError ? "login-code-error" : undefined}
                    className="login-input login-input-code tnum"
                  />
                  {codeFieldError && (
                    <span id="login-code-error" role="alert" className="login-field-error">
                      {codeFieldError}
                    </span>
                  )}
                </label>
              </div>
              <SubmitLogin label={tf.codeSubmit} pendingLabel={tf.codeSubmitting} />
            </form>
            <form action={resendLoginCode}>
              <input type="hidden" name="next" value={next} />
              <button type="submit" className="login-button-secondary login-button-block">
                {tf.resend}
              </button>
            </form>
            <form action={cancelLoginCode}>
              <button type="submit" className="login-app-link login-link-button">
                {tf.restart}
              </button>
            </form>
          </>
        ) : (
          <>
        <form action={loginWithPassword} className="login-form">
          <input type="hidden" name="next" value={next} />

          {/* Два поля — один белый блок iOS, разделитель-волосок. */}
          <div className="login-group">
            <label className="login-field">
              <span className="login-label">{m.email}</span>
              <input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                placeholder="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                aria-invalid={loginError ? true : undefined}
                className="login-input"
              />
            </label>

            <label className="login-field">
              <span className="login-label">{m.password}</span>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                aria-invalid={loginError ? true : undefined}
                className="login-input"
              />
            </label>
          </div>

          <SubmitLogin label={m.submit} pendingLabel={m.submitting} />
        </form>

        {/* Складчики входят без пароля: бот присылает ссылку для входа. */}
        <section className="login-tg" aria-labelledby="login-tg-title">
          <p id="login-tg-title" className="login-tg-title">
            {m.tgTitle}
          </p>
          <p className="login-tg-how">{m.tgHow}</p>
          {tgDeepLink && (
            <a href={tgDeepLink} className="login-button-secondary">
              {m.tgButton}
            </a>
          )}
        </section>
        {/* Ссылка на Android-APK — только в браузере. Внутри приложения
            (html.onyx-app, ставит INTRO_SCRIPT до отрисовки) она скрыта:
            в iOS это запрещает App Store (правило 2.3.10), в Android-
            приложении она не нужна. */}
        <a href="/ilova" className="login-app-link login-android-link">
          {m.appLink}
        </a>
          </>
        )}
      </div>

      <style>{`
        .login-root {
          position: relative;
          min-height: 100dvh;
          display: flex;
          flex-direction: column;
          align-items: center;
          padding: max(12px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom));
          background: var(--color-travertine);
          color: var(--color-ink);
          /* Только горизонтальная обрезка: на низком экране страница должна
             прокручиваться, а не прятать кнопку. */
          overflow-x: hidden;
        }
        .login-top {
          width: 100%;
          max-width: 400px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .login-showroom-link {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          min-height: 44px;
          font-size: 12px;
          font-weight: 500;
          letter-spacing: 0.2em;
          text-transform: uppercase;
          color: var(--color-ink-2);
          text-decoration: none;
          transition: color 0.2s ease-out;
        }
        .login-showroom-link:hover { color: var(--color-ink); }
        .login-rule {
          display: block;
          width: 56px;
          height: 1px;
          background: rgba(212, 162, 76, 0.6);
        }
        .login-column {
          width: 100%;
          max-width: 400px;
          display: flex;
          flex-direction: column;
          gap: 20px;
          margin-top: 4px;
        }
        /* Планшет и компьютер: колонка по центру экрана. */
        @media (min-height: 700px) and (min-width: 600px) {
          .login-root { justify-content: center; }
          .login-top { position: absolute; top: 20px; left: 32px; right: 32px; width: auto; max-width: none; }
          .login-column { margin-top: 0; }
        }

        .login-header {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
          margin-bottom: 4px;
        }
        .login-logo {
          width: 104px;
          height: 104px;
          border-radius: 50%;
          display: block;
        }
        .login-wordmark {
          margin: 4px 0 0;
          padding-left: 0.34em; /* разрядка не сдвигает слово от центра */
          font-family: var(--font-display);
          font-size: 40px;
          line-height: 44px;
          font-weight: 500;
          letter-spacing: 0.34em;
          color: var(--color-ink);
        }

        .login-alert {
          padding: 12px 16px;
          border-radius: 20px;
          background: var(--color-carnelian-bg);
          color: var(--color-carnelian);
          font-size: 15px;
          line-height: 20px;
        }

        .login-form { display: flex; flex-direction: column; gap: 16px; }
        .login-alert-ok {
          background: var(--color-malachite-bg);
          color: var(--color-malachite);
        }
        .login-code-title { margin: 0; padding: 0 16px; font-size: 20px; line-height: 25px; font-weight: 600; color: var(--color-ink); }
        .login-input-code { font-size: 24px; letter-spacing: 0.3em; }
        .login-field-error { padding: 0 0 8px; font-size: 13px; font-weight: 500; color: var(--color-carnelian); }
        .login-button-block { width: 100%; cursor: pointer; }
        .login-link-button {
          width: 100%;
          justify-content: center;
          margin-top: 0;
          border: none;
          background: transparent;
          cursor: pointer;
        }
        .login-group {
          background: var(--color-marble);
          border-radius: 20px;
          overflow: hidden;
        }
        .login-field {
          position: relative;
          display: flex;
          flex-direction: column;
          padding: 10px 16px 2px;
        }
        .login-field + .login-field::before {
          content: "";
          position: absolute;
          top: 0;
          left: 16px;
          right: 0;
          height: 1px;
          background: var(--color-line);
          transform: scaleY(0.5);
          transform-origin: top;
        }
        .login-field:focus-within { background: color-mix(in srgb, var(--color-honey) 8%, transparent); }
        .login-label {
          font-size: 13px;
          line-height: 18px;
          font-weight: 500;
          color: var(--color-ink-2);
        }
        .login-input {
          width: 100%;
          min-height: 48px;
          padding: 0;
          font-size: 16px;
          line-height: 24px;
          background: transparent;
          border: none;
          color: var(--color-ink);
          box-sizing: border-box;
          outline: none;
        }
        .login-input::placeholder { color: var(--color-ink-3); }
        .login-input[aria-invalid="true"] { color: var(--color-carnelian); }

        .login-button-primary {
          min-height: 52px;
          padding: 0 24px;
          border: none;
          border-radius: 9999px;
          background: var(--color-honey);
          color: var(--color-on-gold);
          font-size: 17px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.15s ease-out;
        }
        .login-button-primary:active { background: var(--color-honey-press); }
        .login-button-primary:focus-visible {
          outline: none;
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-honey) 40%, transparent);
        }
        .login-button-primary:disabled { opacity: 0.6; cursor: progress; }

        .login-tg {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 4px 16px 0;
          text-align: center;
        }
        .login-tg-title {
          margin: 0;
          font-size: 15px;
          line-height: 20px;
          font-weight: 600;
          color: var(--color-ink);
        }
        .login-tg-how {
          margin: 0;
          font-size: 15px;
          line-height: 20px;
          color: var(--color-ink-2);
        }
        .login-app-link {
          display: inline-flex;
          align-items: center;
          min-height: 44px;
          margin-top: 12px;
          font-size: 15px;
          font-weight: 600;
          color: var(--color-honey-ink);
        }
        html.onyx-app .login-android-link {
          display: none;
        }
        .login-button-secondary {
          margin-top: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 48px;
          padding: 0 20px;
          border: 1.5px solid var(--color-honey);
          border-radius: 9999px;
          background: transparent;
          color: var(--color-honey-ink);
          font-size: 17px;
          font-weight: 500;
          text-decoration: none;
          transition: background-color 0.15s ease-out;
        }
        .login-button-secondary:active { background: color-mix(in srgb, var(--color-honey) 15%, transparent); }
        .login-button-secondary:focus-visible {
          outline: none;
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-honey) 40%, transparent);
        }
      `}</style>
    </main>
  );
}
