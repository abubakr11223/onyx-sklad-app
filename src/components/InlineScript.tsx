"use client";

import { useLayoutEffect } from "react";
import { THEME_KEY, isThemePref } from "@/lib/theme";

// Маленький скрипт, который должен отработать ДО первой отрисовки (тема,
// заставка приложения). В HTML с сервера — обычный <script>: браузер выполняет
// его сразу. Когда React строит страницу сам, в браузере (ответ 404 от
// notFound() приходит пустой оболочкой), скрипты он не выполняет и ругается в
// консоль — там тег помечен как данные, а тему возвращает эффект ниже.

type ThemeWindow = { __onyxSetTheme?: (pref: string) => void };

export default function InlineScript({
  code,
  theme = false,
}: {
  code: string;
  /** Скрипт темы: после отрисовки в браузере вернуть класс `dark` на <html>. */
  theme?: boolean;
}) {
  useLayoutEffect(() => {
    if (!theme) return;
    const w = window as unknown as ThemeWindow;
    // Скрипт с сервера не пришёл (страницу построил браузер) — выполнить его.
    if (typeof w.__onyxSetTheme !== "function") {
      const el = document.createElement("script");
      el.textContent = code;
      document.head.appendChild(el).remove();
      return;
    }
    // Пришёл, но React мог переписать class у <html> — применить ещё раз.
    let pref: string | null = null;
    try {
      pref = localStorage.getItem(THEME_KEY);
    } catch {}
    w.__onyxSetTheme(isThemePref(pref) ? pref : "auto");
  }, [code, theme]);

  return (
    <script
      type={typeof window === "undefined" ? undefined : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: code }}
    />
  );
}
