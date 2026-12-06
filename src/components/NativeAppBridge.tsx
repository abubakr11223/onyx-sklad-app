"use client";

// M1 — поведение внутри приложения Android/iOS (Capacitor, docs/mobile-app.md).
// В обычном браузере ничего не делает и ничего не загружает: плагины
// подгружаются динамически, только если страница открыта в приложении
// (Capacitor сам добавляет window.Capacitor).
//
//  • убирает заставку, как только страница готова;
//  • аппаратная «Назад» на Android: назад по истории; на главной и на /login —
//    выход из приложения; на другой странице без истории — на главную.
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };

function nativePlatform(): string | null {
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return cap?.isNativePlatform?.() ? (cap.getPlatform?.() ?? "native") : null;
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

    import("@capacitor/splash-screen")
      .then(({ SplashScreen }) => SplashScreen.hide())
      .catch(() => {});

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

  return null;
}
