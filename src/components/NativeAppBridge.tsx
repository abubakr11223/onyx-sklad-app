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
//    публичные страницы, полоса onyx-950) — светлые, как раньше.
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { playNativeIntro } from "@/lib/native-intro";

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

  return null;
}
