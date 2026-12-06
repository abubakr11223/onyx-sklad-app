"use client";

// Регистрация service worker (public/sw.js) — офлайн-просмотр открытых страниц.
// Только в production-сборке: в `next dev` и в тестах SW не регистрируется.
//
// Сообщает SW:
//  • {type:"session", uid} — кто вошёл ("" — никто). Сменился пользователь или
//    выход → SW удаляет все сохранённые страницы (общий телефон);
//  • {type:"page", url} — открыта страница без перезагрузки (клиентская
//    навигация Next не проходит через SW) → SW сохранит её HTML.
import { useEffect } from "react";
import { usePathname } from "next/navigation";

const enabled = () =>
  process.env.NODE_ENV === "production" &&
  typeof navigator !== "undefined" &&
  "serviceWorker" in navigator;

function post(message: { type: "session"; uid: string } | { type: "page"; url: string }) {
  navigator.serviceWorker.ready
    .then((reg) => reg.active?.postMessage(message))
    .catch(() => {});
}

export default function ServiceWorkerRegister({ userId }: { userId: string }) {
  const pathname = usePathname();

  useEffect(() => {
    if (!enabled()) return;
    // После загрузки, чтобы не мешать первому рендеру.
    const onLoad = () => {
      navigator.serviceWorker.register("/sw.js").catch((err) => {
        console.warn("[sw] регистрация не удалась:", err);
      });
    };
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad);
    return () => window.removeEventListener("load", onLoad);
  }, []);

  useEffect(() => {
    if (!enabled()) return;
    post({ type: "session", uid: userId });
  }, [userId]);

  useEffect(() => {
    if (!enabled() || !userId || !navigator.onLine) return;
    post({ type: "page", url: window.location.href });
  }, [pathname, userId]);

  return null;
}
