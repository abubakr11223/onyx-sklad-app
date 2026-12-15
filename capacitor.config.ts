/// <reference types="@capacitor/splash-screen" />
/// <reference types="@capacitor/status-bar" />
// M1 — приложение Onyx для Android (APK) и iOS (TestFlight): тонкая оболочка
// Capacitor, которая открывает развёрнутый сайт (server.url). Next.js остаётся
// на Vercel с серверным рендером; в приложение кладутся только страница
// «нет связи» и заставка (mobile/www — создаёт `npm run cap:sync`).
// Инструкция для владельца — docs/mobile-app.md.
import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Идентификатор приложения (Android applicationId, iOS Bundle ID). Менять
 * только до первой публикации: телефон считает приложение с другим id другим
 * приложением. Android берёт его отсюда при сборке (android/app/build.gradle
 * читает capacitor.config.json); в iOS-проекте — PRODUCT_BUNDLE_IDENTIFIER,
 * см. docs/mobile-app.md.
 */
export const APP_ID = "uz.onyx.sklad";
export const APP_NAME = "Onyx";

/**
 * Адрес сайта, который открывает приложение. Задаётся переменной окружения
 * CAP_SERVER_URL при `npm run cap:sync` (для релизной сборки — обязательно).
 * Без неё — этот адрес по умолчанию (тот же, что печатается в QR-этикетках,
 * src/lib/qr.ts DEFAULT_PUBLIC_BASE_URL).
 */
export const DEFAULT_SERVER_URL = "https://onyxstone.uz";

/** Фирменный цвет строки состояния, заставки и фона до загрузки страницы. */
export const BRAND_DARK = "#16130F";

/** CAP_SERVER_URL → нормализованный адрес (без «/» в конце). Бросает на мусоре. */
export function resolveServerUrl(raw: string | undefined = process.env.CAP_SERVER_URL): string {
  const value = (raw ?? "").trim() || DEFAULT_SERVER_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`CAP_SERVER_URL не похож на адрес: «${value}»`);
  }
  const local = url.hostname === "localhost" || /^(127\.|10\.|192\.168\.)/.test(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error(`CAP_SERVER_URL должен быть https:// (http — только для локальной проверки): «${value}»`);
  }
  return url.origin;
}

const serverUrl = resolveServerUrl();
const serverHost = new URL(serverUrl).hostname;

const config: CapacitorConfig = {
  appId: APP_ID,
  appName: APP_NAME,
  webDir: "mobile/www",
  backgroundColor: BRAND_DARK,
  zoomEnabled: false,
  server: {
    url: serverUrl,
    // Переходы внутри приложения — только на свой сайт; остальные ссылки
    // открываются в браузере телефона.
    allowNavigation: [serverHost],
    // Сайт не открылся (первый запуск без сети, сервер недоступен) — своя
    // страница вместо ошибки WebView (mobile/www/offline.html).
    errorPath: "offline.html",
    cleartext: serverUrl.startsWith("http:"),
  },
  android: {
    allowMixedContent: false,
  },
  ios: {
    // Страница под строкой состояния; отступы даёт CSS env(safe-area-inset-*).
    contentInset: "never",
    // Service worker в WKWebView работает только для App-Bound Domains
    // (WKAppBoundDomains в Info.plist ставит scripts/cap-sync.ts).
    limitsNavigationsToAppBoundDomains: true,
    // Долгое нажатие на ссылку не открывает превью Safari — это приложение.
    allowsLinkPreview: false,
  },
  plugins: {
    SplashScreen: {
      // Скрывает страница, как только готова (NativeAppBridge); 3 с — запас.
      launchShowDuration: 3000,
      launchAutoHide: true,
      backgroundColor: BRAND_DARK,
      showSpinner: false,
    },
    // iOS: светлые значки строки состояния, страница под ней.
    StatusBar: {
      style: "DARK",
      overlaysWebView: true,
      backgroundColor: BRAND_DARK,
    },
    // Android (edge-to-edge, Android 15+): светлые значки; WebView получает
    // верные env(safe-area-inset-*) при viewport-fit=cover (layout.tsx).
    SystemBars: {
      insetsHandling: "css",
      style: "DARK",
      initialViewportFitValueHint: "cover",
    },
    // Push (src/components/PushRegistrar.tsx): iOS показывает уведомление и
    // когда приложение открыто.
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
