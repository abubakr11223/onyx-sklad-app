"use client";

// Рассинхрон версий после деплоя — см. src/lib/app-version.ts.
// Проверяет версию при возвращении на страницу и раз в 3 минуты, пока она
// видима. Новая версия → перезагрузка при возвращении (если ничего не
// вводится) и полная загрузка вместо клиентского перехода по ссылке.
import { useEffect } from "react";
import {
  CLIENT_BUILD_ID,
  fetchServerBuildId,
  hardNavigationHref,
  hasUnsavedInput,
  isStale,
  reloadForBuild,
  whenPageLoaded,
} from "@/lib/app-version";

const POLL_MS = 3 * 60 * 1000;

export default function VersionWatcher() {
  useEffect(() => {
    if (CLIENT_BUILD_ID === "dev") return;
    let stale = false;
    let checking = false;

    const check = async (resumed: boolean) => {
      if (checking || !navigator.onLine) return;
      checking = true;
      const serverId = await fetchServerBuildId();
      checking = false;
      if (!isStale(CLIENT_BUILD_ID, serverId)) return;
      stale = true;
      if (!resumed || !serverId) return;
      if (hasUnsavedInput(document)) return;
      await reloadForBuild(serverId);
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void check(true);
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void check(true);
    };
    // Устаревший клиент: внутренние ссылки — обычной загрузкой страницы.
    const onClick = (e: MouseEvent) => {
      if (!stale) return;
      const anchor = (e.target as Element | null)?.closest?.("a") ?? null;
      const href = hardNavigationHref(e, anchor as HTMLAnchorElement | null, location.origin);
      if (!href) return;
      e.preventDefault();
      e.stopPropagation();
      // Полная загрузка — только когда текущая страница догрузилась (иначе
      // iOS оборвёт её и покажет «Onyx не открылся»).
      void whenPageLoaded().then(() => window.location.assign(href));
    };

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("click", onClick, true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void check(false);
    }, POLL_MS);
    void check(false);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("click", onClick, true);
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
