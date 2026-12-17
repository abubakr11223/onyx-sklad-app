"use client";

// Рассинхрон версий после деплоя — см. src/lib/app-version.ts.
// Проверяет версию при возвращении на страницу и раз в 3 минуты, пока она
// видима. Новая версия (правка 31 d — мягко):
//  • тихая перезагрузка — только в безопасный момент: при возвращении в
//    приложение/вкладку, если ничего не вводится;
//  • пока человек работает — ненавязчивое «Onyx обновился · Обновить»;
//  • с Vercel Skew Protection ссылки работают как обычно (без перезагрузки);
//    без неё переход Next.js всё равно стал бы полной загрузкой — тогда
//    ссылка открывается обычной загрузкой, но после догрузки страницы
//    (иначе iOS-приложение показывает «Onyx не открылся»).
import { useEffect } from "react";
import { toast } from "@/components/ui/toast";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";
import {
  CLIENT_BUILD_ID,
  SKEW_PROTECTED,
  fetchServerBuildId,
  hardNavigationHref,
  hasUnsavedInput,
  isStale,
  markClientStale,
  reloadForBuild,
  whenPageLoaded,
} from "@/lib/app-version";

const POLL_MS = 3 * 60 * 1000;

export default function VersionWatcher() {
  const locale = useLocale();
  useEffect(() => {
    if (CLIENT_BUILD_ID === "dev") return;
    const t = common[locale];
    let stale = false;
    let checking = false;
    let offered = false;

    const check = async (resumed: boolean) => {
      if (checking || !navigator.onLine) return;
      checking = true;
      const serverId = await fetchServerBuildId();
      checking = false;
      if (!isStale(CLIENT_BUILD_ID, serverId)) return;
      stale = true;
      markClientStale();
      if (resumed && serverId && !hasUnsavedInput(document)) {
        if (await reloadForBuild(serverId)) return;
      }
      // Человек на странице — предложить, не перебивая (один раз).
      if (!offered && serverId) {
        offered = true;
        toast(t.appUpdated, "info", {
          action: {
            label: t.appUpdate,
            onClick: () => void whenPageLoaded().then(() => window.location.reload()),
          },
        });
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void check(true);
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void check(true);
    };
    // Устаревший клиент: внутренние ссылки — обычной загрузкой страницы.
    const onClick = (e: MouseEvent) => {
      if (!stale || SKEW_PROTECTED) return;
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
  }, [locale]);

  return null;
}
