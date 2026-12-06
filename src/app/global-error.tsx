"use client";

// Глобальная граница ошибок ПОСЛЕДНЕГО рубежа. Ловит сбои, которые error.tsx
// поймать не может — в т.ч. throw в САМОМ root layout (напр. моргнула БД).
// Заменяет весь документ, поэтому обязана рендерить свои <html>/<body> и не
// может опираться на layout, шрифты или globals-токены (инлайн-стили).

import { useEffect, useSyncExternalStore } from "react";
import { LOCALE_COOKIE, localeFromCookie, type Locale } from "@/lib/i18n/locale";
import common from "@/i18n/common";

// Layout (и LocaleProvider) здесь нет — язык читаем прямо из cookie.
function cookieLocale(): Locale {
  const hit = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${LOCALE_COOKIE}=`));
  return localeFromCookie(hit?.slice(LOCALE_COOKIE.length + 1));
}
const noSubscribe = () => () => {};

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const locale = useSyncExternalStore(noSubscribe, cookieLocale, (): Locale => "ru");
  const m = common[locale];
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang={locale}>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "1.5rem",
          background: "#f4f1ec",
          color: "#1c1915",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'SF Pro Text', ui-sans-serif, system-ui, 'Segoe UI', Roboto, sans-serif",
          textAlign: "center",
        }}
      >
        {/* Тёмная тема системы — без токенов (layout здесь нет). */}
        <style>{`@media (prefers-color-scheme: dark){body{background:#16130f!important;color:#f4f1ec!important}.ge-sub{color:#b5ac9f!important}}`}</style>
        <div style={{ width: "100%", maxWidth: "24rem" }}>
          <h1
            style={{
              fontSize: "28px",
              lineHeight: 1.2,
              fontWeight: 700,
              margin: 0,
            }}
          >
            {m.errorTitle}
          </h1>
          <p className="ge-sub" style={{ marginTop: "0.5rem", fontSize: "17px", color: "#6b6359" }}>{m.errorAppDown}</p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              marginTop: "2rem",
              width: "100%",
              minHeight: "52px",
              padding: "0 1.5rem",
              borderRadius: "9999px",
              border: "none",
              background: "#d4a24c",
              color: "#1c1915",
              fontSize: "17px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {m.retry}
          </button>
        </div>
      </body>
    </html>
  );
}
