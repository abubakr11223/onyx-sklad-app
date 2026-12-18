import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Script from "next/script";
import { Cormorant_Garamond, IBM_Plex_Mono, Inter } from "next/font/google";
import "./globals.css";
import KonstaRoot from "@/components/shell/KonstaRoot";
import AppShell from "@/components/shell/AppShell";
import Toaster from "@/components/ui/toast";
import FlashToaster from "@/components/FlashToaster";
import TelegramBackButton from "@/components/TelegramBackButton";
import InlineScript from "@/components/InlineScript";
import OfflineBanner from "@/components/OfflineBanner";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import OfflineSubmitGuard from "@/components/OfflineSubmitGuard";
import OutboxIndicator from "@/components/OutboxIndicator";
import NativeAppBridge from "@/components/NativeAppBridge";
import VersionWatcher from "@/components/VersionWatcher";
import SoftNavigation from "@/components/SoftNavigation";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { GATED_REQUEST_HEADER } from "@/lib/auth";
import { staleSessionLoginHref } from "@/lib/gated-request";
import { capabilitiesFor, capabilitiesForUser, customRoleName } from "@/lib/permissions";
import { getLocale } from "@/lib/i18n/server";
import { LocaleProvider } from "@/lib/i18n/client";
import { htmlLang } from "@/lib/i18n/locale";
import common from "@/i18n/common";
import { THEME_SCRIPT } from "@/lib/theme";
import { INTRO_SCRIPT, INTRO_START_SCRIPT } from "@/lib/native-intro";

// F1 — системный шрифт iOS (globals.css --font-ios): на iPhone/Mac — SF Pro;
// на Android и Windows — Inter (ближе всего к SF), с кириллицей. IBM Plex
// Mono — коды блоков/партий и габариты (как раньше).
const inter = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-inter",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin", "cyrillic"],
  variable: "--font-plex-mono",
  display: "swap",
  weight: ["400", "500"],
});
// Витрина для гостей (каталог, карточка камня, вход) — заголовки антиквой.
// Без preload: файл грузится, только когда на странице есть font-display.
const display = Cormorant_Garamond({
  subsets: ["latin", "latin-ext", "cyrillic"],
  variable: "--font-cormorant",
  display: "swap",
  weight: ["400", "500", "600"],
  preload: false,
});

// Экран телефона: ширина устройства, без запрета масштабирования (масштаб
// пальцами остаётся — доступность), viewportFit cover — работают
// env(safe-area-inset-*) (нижняя панель над полоской iPhone). Цвет строки
// состояния браузера — фон страницы: травертин в светлой теме, onyx-950 в
// тёмной (F1).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F4F1EC" },
    { media: "(prefers-color-scheme: dark)", color: "#16130F" },
  ],
};

// Заголовок и описание — на языке интерфейса (docs/i18n.md). Страницы со
// своим title переопределяют только его.
export async function generateMetadata(): Promise<Metadata> {
  const m = common[await getLocale()];
  return {
    title: m.appTitle,
    description: m.appDescription,
    manifest: "/manifest.webmanifest", // §7/§8 — PWA (устанавливаемое приложение)
    // Логотип Onyx (золотая сфера, public/logo/onyx-sphere.jpg) — PNG всех
    // размеров сделаны из него; SVG-ромб больше не используется.
    icons: {
      icon: [
        { url: "/favicon-48.png", sizes: "48x48", type: "image/png" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Роль-фильтр навигации решается на СЕРВЕРЕ и передаётся пропом в оба
  // варианта навигации — так первый рендер уже правильный (нет мигания ссылок).
  //
  // ВАЖНО: root layout — выше error.tsx (тот его сиблинг и не ловит). Если БД
  // моргнёт (Neon cold-start), throw здесь обвалил бы ВЕСЬ апп. Поэтому падаем
  // в deny-all (самый безопасный) shell навигации; сама страница-ребёнок всё
  // ещё вызовет getCapabilities() и её throw поймает error.tsx (дружелюбный
  // русский экран). global-error.tsx — дополнительный рубеж.
  // R6: реальный пользователь из сессии (демо-shim удалён). БД моргнула → null
  // (deny-all shell), сама страница-ребёнок повторит и её throw поймает error.tsx.
  const [user, locale] = await Promise.all([
    getCurrentUser().catch(() => null),
    getLocale(),
  ]);

  // BUG-OWN: proxy stamped x-onyx-gated after signature OK, but getCurrentUser
  // is null (deleted / inactive / tokenVersion bump). Half-logged-in shell
  // used to render «only Поиск» — force re-login instead.
  //
  // Trust: the stamp is only meaningful after proxy DELETE+optional SET
  // (src/proxy.ts). Clients can send the header name; public paths never re-set
  // it. See staleSessionLoginHref — pure contract unit-tested.
  //
  // ⚠️ DB blip: catch → user null + stamp present → /login (fail-closed).
  // Server Actions / /api do NOT run this layout branch — they use
  // getCapabilities / own secrets (documented in result-security.md).
  const gatedPath = (await headers()).get(GATED_REQUEST_HEADER);
  const staleLogin = staleSessionLoginHref(!user, gatedPath);
  if (staleLogin) redirect(staleLogin);

  // Shell caps: real role when logged in. Null user should not reach nav
  // (redirect above on gated paths; public pages hide Nav via `user ?`).
  // Keep PARTNER-shaped shell only for the rare null-user shell path without stamp.
  const caps = user
    ? capabilitiesForUser(user)
    : capabilitiesFor("PARTNER", { canSeePurchasePrice: false });

  return (
    <html
      lang={htmlLang(locale)}
      className={`${inter.variable} ${plexMono.variable} ${display.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Тема (Авто / Светлая / Тёмная) — ДО первой отрисовки: без мигания
            светлым на тёмном телефоне (src/lib/theme.ts). */}
        <InlineScript code={THEME_SCRIPT} theme />
        {/* Заставка с анимацией — только в приложении при запуске
            (src/lib/native-intro.ts). */}
        <InlineScript code={INTRO_SCRIPT} />
      </head>
      {/* data-onyx-uid — чей это HTML: service worker сохраняет страницу только
          с этой меткой и показывает офлайн только тому же пользователю
          (public/sw.js). "" — никто не вошёл. data-shell — iOS-оболочка с
          верхней панелью (безопасная зона сверху — в ней, globals.css). */}
      <body
        className="antialiased"
        data-onyx-uid={user?.id ?? ""}
        data-shell={user ? "ios" : undefined}
      >
        {/* Слой заставки: виден только с классом onyx-intro на <html>. */}
        <div id="onyx-intro" aria-hidden="true">
          <div className="onyx-intro__glow" />
          <div className="onyx-intro__ring" />
          <div className="onyx-intro__orb" />
          <div className="onyx-intro__shade" />
        </div>
        <InlineScript code={INTRO_START_SCRIPT} />
        <LocaleProvider locale={locale}>
          <KonstaRoot>
          {/* §7/§8 — офлайн-индикатор (над всем интерфейсом). */}
          <OfflineBanner />
          {/* R6: оболочка (центры, панели) — только для вошедших. Без сессии
              (страница /login, публичные страницы) — чистый экран. */}
          {user ? (
            <AppShell
              caps={caps}
              user={{
                name: user.name,
                role: user.role,
                roleName: customRoleName(user.role, user.roleDefinition),
              }}
            >
              {children}
            </AppShell>
          ) : (
            <div className="min-h-screen">{children}</div>
          )}

          {/* Тосты и мост флеш→тост. (Ripple убран — ТЗ №20 §2: без анимаций
              ради анимаций.) */}
          <Toaster />
          <Suspense fallback={null}>
            <FlashToaster />
          </Suspense>
          {/* Правка 31 — фильтры/поиск без перезагрузки, прокрутка на месте. */}
          <Suspense fallback={null}>
            <SoftNavigation />
          </Suspense>

          {/* §5.9 — Telegram Mini App SDK (нужен для BackButton и др.). Вне
              Telegram — безвредная заглушка. BackButton управляет навигацией
              «назад» внутри Telegram (в webview нет кнопки браузера). */}
          <Script
            src="https://telegram.org/js/telegram-web-app.js"
            strategy="afterInteractive"
          />
          <TelegramBackButton />
          {/* M1 — офлайн-просмотр открытых страниц (public/sw.js), отказ
              отправки форм без сети, поведение внутри приложения Android/iOS. */}
          <ServiceWorkerRegister userId={user?.id ?? ""} />
          <OfflineSubmitGuard />
          {/* Записи, сделанные без интернета (продажа, отгрузка, бой, разрез), — отправка и список. */}
          {user ? <OutboxIndicator /> : null}
          <NativeAppBridge />
          {/* Новый деплой — тихая перезагрузка при возвращении, без «Onyx не открылся». */}
          <VersionWatcher />
          </KonstaRoot>
        </LocaleProvider>
      </body>
    </html>
  );
}
