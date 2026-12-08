"use client";

// Полоса сверху (M1), липкая, под строкой состояния приложения
// (safe-area-inset-top):
//  • браузер офлайн — «Нет интернета — показаны сохранённые данные»;
//  • сеть есть, но страница отдана service worker'ом из сохранённых (он ставит
//    <html data-onyx-cached="1">, public/sw.js — сервер ответил медленнее
//    NAV_TIMEOUT_MS, обычно холодный старт) — «Обновляем данные…» и сразу
//    router.refresh(): свежие данные подтягиваются без перезагрузки (что
//    набрано в полях — остаётся), полоса исчезает.
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/i18n/client";
import offline from "@/i18n/offline";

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
    const update = () => {
      const next = bannerMode(navigator.onLine, document.documentElement.dataset.onyxCached);
      setMode(next);
      if (next === "refreshing" && !startedRef.current) {
        startedRef.current = true;
        setRefreshStarted(true);
        startTransition(() => router.refresh());
      }
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [router]);

  // Обновление пришло — на странице свежие данные, метка копии больше не нужна.
  useEffect(() => {
    if (!refreshStarted || pending) return;
    if (!navigator.onLine) return; // обновиться не удалось — остаёмся на копии
    delete document.documentElement.dataset.onyxCached;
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
