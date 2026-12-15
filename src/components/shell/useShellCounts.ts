"use client";

// Числа оболочки (колокольчик, бейджи меню) — с сервера после загрузки, при
// смене экрана, при возврате в приложение и раз в минуту, пока экран виден.
// Страницы их не ждут: SSR остаётся прежним, числа появляются следом.
// Событие SHELL_COUNTS_REFRESH (например, пришёл push) — спросить сразу.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  EMPTY_SHELL_COUNTS,
  SHELL_COUNTS_URL,
  parseShellCounts,
  type ShellCounts,
} from "@/lib/shell-counts";

export const SHELL_COUNTS_REFRESH = "onyx:shell-counts";
const POLL_MS = 60_000;

export function useShellCounts(pathname: string): ShellCounts {
  const [counts, setCounts] = useState<ShellCounts>(EMPTY_SHELL_COUNTS);
  const inFlight = useRef<AbortController | null>(null);

  const refresh = useCallback(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    inFlight.current?.abort();
    const ac = new AbortController();
    inFlight.current = ac;
    fetch(SHELL_COUNTS_URL, { cache: "no-store", credentials: "same-origin", signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && !ac.signal.aborted) setCounts(parseShellCounts(j));
      })
      .catch(() => {
        // Нет сети / ушли со страницы — оставляем прежние числа.
      });
  }, []);

  // Смена экрана: отметили прочитанным, отгрузили, закрыли заявку — числа другие.
  useEffect(() => {
    refresh();
  }, [pathname, refresh]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const id = window.setInterval(refresh, POLL_MS);
    window.addEventListener("focus", refresh);
    window.addEventListener(SHELL_COUNTS_REFRESH, refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(SHELL_COUNTS_REFRESH, refresh);
      document.removeEventListener("visibilitychange", onVisible);
      inFlight.current?.abort();
    };
  }, [refresh]);

  return counts;
}
