"use client";

// /login — спокойный экран входа (U1-B, 2026-12): без 3D-сферы, свечения и
// анимаций появления. Статичный логотип, «ONYX», форма. На телефоне
// (390×844, с панелями Safari) email, пароль и «Войти» видны без прокрутки:
// контент прижат к верху, логотип 104px, поля 48px с шрифтом 16px (iOS не
// увеличивает страницу при фокусе).
//
// Server component (page.tsx) проверяет сессию и env, сюда приходят флаги.
// loginWithPassword — "use server" action в обычной <form action>. Field/Button
// из ui рассчитаны на светлый фон страницы, поэтому стили — свои, scoped
// <style> ниже (только токены из globals.css).

import { useFormStatus } from "react-dom";
import { loginWithPassword } from "./actions";
import { LOGO_SPHERE_SRC } from "@/components/login/logo-asset";
import LanguageSwitch from "@/components/LanguageSwitch";
import { useLocale } from "@/lib/i18n/client";
import auth from "@/i18n/auth";

interface LoginPageClientProps {
  next: string;
  loginError: boolean;
  /** Аудит 2026-08-10 — превышено число попыток (пароль мог быть верным). */
  throttledError?: boolean;
  magicError: boolean;
  tgDeepLink: string | null;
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
}: LoginPageClientProps) {
  const m = auth[useLocale()];
  const errorText = loginError
    ? m.errLogin
    : throttledError
      ? m.errThrottled
      : magicError
        ? m.errMagic
        : null;

  return (
    <main className="login-root">
      <div className="login-top">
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
        </header>

        <section className="login-card">
          {errorText && (
            <div className="login-alert" role="alert">
              {errorText}
            </div>
          )}

          <form action={loginWithPassword} className="login-form">
            <input type="hidden" name="next" value={next} />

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

            <SubmitLogin label={m.submit} pendingLabel={m.submitting} />
          </form>
        </section>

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
      </div>

      <style>{`
        .login-root {
          position: relative;
          min-height: 100dvh;
          display: flex;
          flex-direction: column;
          align-items: center;
          padding: 12px 16px 24px;
          background: var(--color-onyx-950);
          color: #FFFFFF;
          font-family: var(--font-plex-sans), system-ui, sans-serif;
          /* Только горизонтальная обрезка: на низком экране страница должна
             прокручиваться, а не прятать кнопку. */
          overflow-x: hidden;
        }
        .login-top {
          width: 100%;
          max-width: 400px;
          display: flex;
          justify-content: flex-end;
        }
        .login-column {
          width: 100%;
          max-width: 400px;
          display: flex;
          flex-direction: column;
          gap: 16px;
          margin-top: 4px;
        }
        /* Планшет и компьютер: колонка по центру экрана. */
        @media (min-height: 700px) and (min-width: 600px) {
          .login-root { justify-content: center; }
          .login-top { position: absolute; top: 16px; right: 16px; width: auto; }
          .login-column { margin-top: 0; }
        }

        .login-header {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
        }
        .login-logo {
          width: 104px;
          height: 104px;
          border-radius: 50%;
          display: block;
        }
        .login-wordmark {
          margin: 0;
          font-size: 28px;
          line-height: 36px;
          font-weight: 600;
          letter-spacing: 0.12em;
          color: #FFFFFF;
        }

        .login-card {
          padding: 20px;
          background: var(--color-marble);
          color: var(--color-ink);
          border: 1px solid var(--color-line);
          border-radius: 10px;
        }
        @media (min-width: 600px) {
          .login-card { padding: 28px; }
        }

        .login-alert {
          padding: 10px 12px;
          margin-bottom: 16px;
          border-radius: 6px;
          background: var(--color-carnelian-bg);
          border: 1px solid var(--color-carnelian-line);
          color: var(--color-carnelian);
          font-size: 14px;
          line-height: 20px;
        }

        .login-form { display: flex; flex-direction: column; gap: 16px; }
        .login-field { display: flex; flex-direction: column; gap: 6px; }
        .login-label {
          font-size: 14px;
          line-height: 20px;
          font-weight: 500;
          color: var(--color-ink-2);
        }
        .login-input {
          width: 100%;
          min-height: 48px;
          padding: 10px 12px;
          font-size: 16px;
          line-height: 24px;
          background: var(--color-marble);
          border: 1px solid var(--color-line-strong);
          border-radius: 6px;
          color: var(--color-ink);
          box-sizing: border-box;
          outline: none;
          transition: border-color 0.15s ease-out;
        }
        .login-input::placeholder { color: var(--color-ink-3); }
        .login-input:focus {
          border-color: var(--color-honey);
          box-shadow: 0 0 0 3px var(--color-honey-soft);
        }
        .login-input[aria-invalid="true"] { border-color: var(--color-carnelian); }

        .login-button-primary {
          margin-top: 4px;
          min-height: 52px;
          padding: 0 20px;
          border: none;
          border-radius: 6px;
          background: var(--color-ink);
          color: #FFFFFF;
          font-size: 16px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 0.15s ease-out;
        }
        @media (hover: hover) and (pointer: fine) {
          .login-button-primary:hover { background: var(--color-onyx-800); }
        }
        .login-button-primary:focus-visible {
          outline: none;
          box-shadow: 0 0 0 3px var(--color-honey-soft), 0 0 0 1px var(--color-honey);
        }
        .login-button-primary:disabled { background: var(--color-onyx-800); cursor: progress; }

        .login-tg {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 0 4px;
          text-align: center;
        }
        .login-tg-title {
          margin: 0;
          font-size: 14px;
          line-height: 20px;
          font-weight: 500;
          color: #FFFFFF;
        }
        .login-tg-how {
          margin: 0;
          font-size: 14px;
          line-height: 20px;
          color: var(--color-side-text);
        }
        .login-button-secondary {
          margin-top: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 48px;
          padding: 0 20px;
          border: 1px solid var(--color-onyx-800);
          border-radius: 6px;
          background: var(--color-onyx-900);
          color: #FFFFFF;
          font-size: 16px;
          font-weight: 500;
          text-decoration: none;
          transition: background-color 0.15s ease-out;
        }
        @media (hover: hover) and (pointer: fine) {
          .login-button-secondary:hover { background: var(--color-onyx-800); }
        }
        .login-button-secondary:focus-visible {
          outline: none;
          box-shadow: 0 0 0 2px var(--color-honey);
        }
      `}</style>
    </main>
  );
}
