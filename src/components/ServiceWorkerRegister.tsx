"use client";

// Регистрация service worker (public/sw.js) — офлайн-просмотр открытых страниц.
// Только в production-сборке: в `next dev` и в тестах SW не регистрируется.
//
// Сообщает SW:
//  • {type:"session", uid} — кто вошёл ("" — никто). Сменился пользователь или
//    выход → SW удаляет все сохранённые страницы (общий телефон);
//  • {type:"page", url} — открыта страница без перезагрузки (клиентская
//    навигация Next не проходит через SW) → SW сохранит её HTML;
//  • {type:"prefetch", urls} — разделы приложения со страницы (меню, хабы),
//    SW сохранит их заранее, чтобы без интернета открывались и они
//    (src/lib/offline-prefetch.ts).
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { PAGE_WARM_DELAY_MS, PREFETCH_DELAY_MS, prefetchUrls, takeNew } from "@/lib/offline-prefetch";

const enabled = () =>
  process.env.NODE_ENV === "production" &&
  typeof navigator !== "undefined" &&
  "serviceWorker" in navigator;

type SwMessage =
  | { type: "session"; uid: string }
  | { type: "page"; url: string }
  | { type: "prefetch"; urls: string[] };

function post(message: SwMessage) {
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

  // Офлайн-копия открытой страницы — не сразу, а когда человек задержался на
  // ней: иначе каждое нажатие тянуло вторую полную загрузку той же страницы
  // параллельно с переходом, и следующий переход на телефоне запаздывал.
  useEffect(() => {
    if (!enabled() || !userId) return;
    const timer = window.setTimeout(() => {
      if (!navigator.onLine) return;
      post({ type: "page", url: window.location.href });
    }, PAGE_WARM_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pathname, userId]);

  // Разделы со страницы — заранее, после загрузки и паузы.
  useEffect(() => {
    if (!enabled() || !userId) return;
    const timer = window.setTimeout(() => {
      if (!navigator.onLine) return;
      const urls = takeNew(prefetchUrls(document, window.location.origin), sessionStorage);
      if (urls.length) post({ type: "prefetch", urls });
    }, PREFETCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pathname, userId]);

  return null;
}
