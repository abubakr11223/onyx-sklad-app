"use client";

// Полоса «нет интернета» (M1). Показывается, когда браузер офлайн ИЛИ страница
// отдана service worker'ом из сохранённых (он ставит <html data-onyx-cached="1">,
// public/sw.js): человек должен видеть, что данные не свежие. Липкая сверху,
// под строкой состояния приложения (safe-area-inset-top).
import { useEffect, useState } from "react";
import { useLocale } from "@/lib/i18n/client";
import offline from "@/i18n/offline";

/** Офлайн или страница из сохранённых — чистая функция для теста. */
export function isOfflineView(onLine: boolean, cachedFlag: string | undefined): boolean {
  return !onLine || cachedFlag === "1";
}

export default function OfflineBanner() {
  const [show, setShow] = useState(false);
  const m = offline[useLocale()];

  useEffect(() => {
    const update = () =>
      setShow(isOfflineView(navigator.onLine, document.documentElement.dataset.onyxCached));
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  if (!show) return null;
  return (
    <div
      role="status"
      className="sticky top-[env(safe-area-inset-top)] z-50 border-b border-amber/25 bg-amber-bg px-4 py-2 text-center text-sm font-medium text-amber"
    >
      {m.banner}
    </div>
  );
}
