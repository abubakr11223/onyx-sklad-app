"use client";

// M1 — поведение внутри приложения Android/iOS (Capacitor, docs/mobile-app.md).
// В обычном браузере ничего не делает и ничего не загружает: плагины
// подгружаются динамически, только если страница открыта в приложении
// (Capacitor сам добавляет window.Capacitor).
//
//  • убирает заставку, как только страница готова, и при запуске проигрывает
//    анимацию сферы (src/lib/native-intro.ts);
//  • аппаратная «Назад» на Android: назад по истории; на главной и на /login —
//    выход из приложения; на другой странице без истории — на главную;
//  • F1: значки строки состояния под фон: в iOS-оболочке (body[data-shell])
//    светлая тема — тёмные значки, тёмная — светлые; без оболочки (вход,
//    публичные страницы, полоса onyx-950) — светлые, как раньше;
//  • файлы (Excel, архив текстур, документы поставки): где оболочка умеет
//    «Поделиться файлом» (iPhone), файл уходит в системный лист — иначе
//    WKWebView его не открывает. На Android файл сохраняет сама оболочка.
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { playNativeIntro } from "@/lib/native-intro";
import { fallbackFileName, fileNameFromDisposition, isDownloadLink } from "@/lib/native-download";

type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };

function nativePlatform(): string | null {
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return cap?.isNativePlatform?.() ? (cap.getPlatform?.() ?? "native") : null;
}

/**
 * Стиль значков строки состояния (Capacitor StatusBar): "LIGHT" — тёмные
 * значки на светлом фоне, "DARK" — светлые значки на тёмном. Чистая функция.
 */
export function statusBarStyle(shell: boolean, dark: boolean): "LIGHT" | "DARK" {
  return shell && !dark ? "LIGHT" : "DARK";
}

/** Что сделать по аппаратной «Назад». Чистая функция — покрыта тестом. */
export function backAction(pathname: string, canGoBack: boolean): "exit" | "back" | "home" {
  if (pathname === "/" || pathname === "/login") return "exit";
  return canGoBack ? "back" : "home";
}

export default function NativeAppBridge() {
  const pathname = usePathname();
  const router = useRouter();
  // Слушатель регистрируется один раз; текущий путь — через ref.
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    const platform = nativePlatform();
    if (!platform) return;
    let removed = false;
    let remove: (() => void) | undefined;

    // Нативная заставка гаснет, под ней — анимированная (src/lib/native-intro.ts).
    void playNativeIntro(() =>
      import("@capacitor/splash-screen").then(({ SplashScreen }) => SplashScreen.hide()),
    ).catch(() => {});

    if (platform === "android") {
      import("@capacitor/app")
        .then(async ({ App }) => {
          const handle = await App.addListener("backButton", ({ canGoBack }) => {
            const action = backAction(pathRef.current, canGoBack);
            if (action === "exit") void App.exitApp();
            else if (action === "back") window.history.back();
            else router.replace("/");
          });
          if (removed) void handle.remove();
          else remove = () => void handle.remove();
        })
        .catch(() => {});
    }
    return () => {
      removed = true;
      remove?.();
    };
  }, [router]);

  // Значки строки состояния следуют теме и оболочке (класс .dark на <html>).
  useEffect(() => {
    if (!nativePlatform()) return;
    let last: string | null = null;
    const apply = () => {
      const style = statusBarStyle(
        document.body.hasAttribute("data-shell"),
        document.documentElement.classList.contains("dark"),
      );
      if (style === last) return;
      last = style;
      import("@capacitor/status-bar")
        .then(({ StatusBar, Style }) => StatusBar.setStyle({ style: style === "LIGHT" ? Style.Light : Style.Dark }))
        .catch(() => {});
    };
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    mo.observe(document.body, { attributes: true, attributeFilter: ["data-shell"] });
    return () => mo.disconnect();
  }, [pathname]);

  // Скачивание файлов через системное «Поделиться» (src/lib/native-download.ts).
  useEffect(() => {
    if (!nativePlatform()) return;
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (typeof nav.share !== "function" || typeof nav.canShare !== "function" || typeof File === "undefined") return;
    let prompt: HTMLButtonElement | null = null;
    const clearPrompt = () => {
      prompt?.remove();
      prompt = null;
    };
    const share = (file: File) => nav.share({ files: [file] });
    // Жест «истёк», пока файл грузился — показываем кнопку: нажатие даёт новый жест.
    const offer = (file: File) => {
      clearPrompt();
      const b = document.createElement("button");
      b.type = "button";
      const open = document.documentElement.lang.startsWith("uz") ? "Faylni ochish" : "Открыть файл";
      b.textContent = `${open} · ${file.name}`;
      b.setAttribute("data-native-file", "");
      b.style.cssText =
        "position:fixed;left:16px;right:16px;bottom:calc(env(safe-area-inset-bottom) + 88px);z-index:1000;" +
        "min-height:48px;padding:12px 16px;border:0;border-radius:14px;background:#d3a24c;color:#16130f;" +
        "font:600 16px/1.2 inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 6px 24px rgba(0,0,0,.25)";
      b.onclick = () => {
        clearPrompt();
        void share(file).catch(() => {});
      };
      document.body.appendChild(b);
      prompt = b;
      window.setTimeout(() => prompt === b && clearPrompt(), 20000);
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute("href") ?? "";
      if (!isDownloadLink(href, window.location.origin, a.hasAttribute("download"))) return;
      e.preventDefault();
      void (async () => {
        try {
          const res = await fetch(href, { credentials: "include" });
          if (!res.ok) throw new Error(String(res.status));
          const blob = await res.blob();
          const name = fileNameFromDisposition(
            res.headers.get("Content-Disposition"),
            a.getAttribute("download") || fallbackFileName(href, window.location.origin),
          );
          const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
          if (!nav.canShare!({ files: [file] })) throw new Error("cannot share");
          try {
            await share(file);
          } catch (err) {
            if ((err as { name?: string })?.name === "AbortError") return; // человек закрыл лист
            offer(file);
          }
        } catch {
          // Не вышло — обычный переход по ссылке, как раньше.
          window.location.href = href;
        }
      })();
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      clearPrompt();
    };
  }, []);

  return null;
}
