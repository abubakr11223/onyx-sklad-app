"use client";

// Полоса сверху (M1), липкая, под строкой состояния приложения
// (safe-area-inset-top):
//  • браузер офлайн — «Нет интернета — показаны сохранённые данные»;
//  • сеть есть, но страница отдана service worker'ом из сохранённых (он ставит
//    <html data-onyx-copy="1">, public/sw.js — сервер ответил медленнее
//    NAV_TIMEOUT_MS — плохая связь) — «Обновляем данные…» и сразу
//    router.refresh(): свежие данные подтягиваются без перезагрузки (что
//    набрано в полях — остаётся), полоса исчезает.
//
// Копия может быть от прошлой сборки сайта (после деплоя). Тогда
// router.refresh() заставил бы Next.js перезагрузить страницу посреди её
// загрузки — в iOS-приложении это «Onyx не открылся». Поэтому сначала
// сверяем сборку (/api/version) и всё делаем только после полной загрузки
// страницы (src/lib/app-version.ts).
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/i18n/client";
import offline from "@/i18n/offline";
import {
  CLIENT_BUILD_ID,
  fetchServerBuildId,
  isStale,
  reloadForBuild,
  whenPageLoaded,
} from "@/lib/app-version";

/** Сервер не ответил на /api/version — столько попыток с паузой. */
const VERSION_TRIES = 3;
const VERSION_RETRY_MS = 2000;

/**
 * Что делать с сохранённой копией при живой сети:
 * "refresh" — та же сборка, подтянуть данные; "reload" — новая сборка,
 * перезагрузить страницу; "wait" — сервер не ответил, остаться на копии.
 */
export function cachedCopyAction(clientId: string, serverId: string | null): "refresh" | "reload" | "wait" {
  if (clientId === "dev") return "refresh";
  if (serverId === null) return "wait";
  return isStale(clientId, serverId) ? "reload" : "refresh";
}

/** Офлайн или страница из сохранённых — чистая функция для теста. */
export function isOfflineView(onLine: boolean, cachedFlag: string | undefined): boolean {
  return !onLine || cachedFlag === "1";
}

export type BannerMode = "offline" | "refreshing" | null;

/** Что показать: нет сети / сохранённая копия при живой сети / ничего. */
export function bannerMode(onLine: boolean, cachedFlag: string | undefined): BannerMode {
  if (!onLine) return "offline";
  return cachedFlag === "1" ? "refreshing" : null;
}

export default function OfflineBanner() {
  const [mode, setMode] = useState<BannerMode>(null);
  const [refreshStarted, setRefreshStarted] = useState(false);
  const startedRef = useRef(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const m = offline[useLocale()];

  useEffect(() => {
    let cancelled = false;
    const update = () => {
      const next = bannerMode(navigator.onLine, document.documentElement.dataset.onyxCopy);
      setMode(next);
      if (next === "refreshing" && !startedRef.current) {
        startedRef.current = true;
        void refreshCopy();
      }
    };
    const refreshCopy = async () => {
      let serverId: string | null = null;
      if (CLIENT_BUILD_ID !== "dev") {
        for (let i = 0; i < VERSION_TRIES && !cancelled; i++) {
          if (i > 0) await new Promise((r) => setTimeout(r, VERSION_RETRY_MS));
          serverId = await fetchServerBuildId();
          if (serverId !== null) break;
        }
      }
      if (cancelled) return;
      const action = cachedCopyAction(CLIENT_BUILD_ID, serverId);
      if (action === "wait") {
        startedRef.current = false; // попробуем снова, когда вернётся сеть
        return;
      }
      if (action === "reload" && serverId) {
        if (await reloadForBuild(serverId)) return;
        // Уже перезагружались ради этой сборки — без петли: полосу убираем,
        // ссылки откроются полной загрузкой (VersionWatcher).
        setRefreshStarted(true);
        return;
      }
      await whenPageLoaded();
      if (cancelled) return;
      setRefreshStarted(true);
      startTransition(() => router.refresh());
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      cancelled = true;
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [router]);

  // Обновление пришло — на странице свежие данные, метка копии больше не нужна.
  useEffect(() => {
    if (!refreshStarted || pending) return;
    if (!navigator.onLine) return; // обновиться не удалось — остаёмся на копии
    delete document.documentElement.dataset.onyxCopy;
  }, [refreshStarted, pending]);

  const refreshed = refreshStarted && !pending;
  if (!mode || (mode === "refreshing" && refreshed)) return null;
  return (
    <div
      role="status"
      className="sticky top-[env(safe-area-inset-top)] z-50 border-b border-amber/25 bg-amber-bg px-4 py-2 text-center text-sm font-medium text-amber"
    >
      {mode === "offline" ? m.banner : m.refreshing}
    </div>
  );
}
