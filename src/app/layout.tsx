import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Script from "next/script";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import Nav from "@/components/Nav";
import BottomTabBar from "@/components/BottomTabBar";
import Toaster from "@/components/ui/toast";
import FlashToaster from "@/components/FlashToaster";
import TelegramBackButton from "@/components/TelegramBackButton";
import OfflineBanner from "@/components/OfflineBanner";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import OfflineSubmitGuard from "@/components/OfflineSubmitGuard";
import NativeAppBridge from "@/components/NativeAppBridge";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { GATED_REQUEST_HEADER } from "@/lib/auth";
import { staleSessionLoginHref } from "@/lib/gated-request";
import { capabilitiesFor } from "@/lib/permissions";
import { getLocale } from "@/lib/i18n/server";
import { LocaleProvider } from "@/lib/i18n/client";
import { htmlLang } from "@/lib/i18n/locale";
import common from "@/i18n/common";

// Тема «Оникс» (ТЗ №20 §4): IBM Plex Sans — весь интерфейс, IBM Plex Mono —
// коды блоков/партий и габариты. Оба с кириллицей; веса 400/500/600.
// globals.css потребляет --font-plex-sans / --font-plex-mono.
const plexSans = IBM_Plex_Sans({
  subsets: ["latin", "cyrillic"],
  variable: "--font-plex-sans",
  display: "swap",
  weight: ["400", "500", "600"],
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin", "cyrillic"],
  variable: "--font-plex-mono",
  display: "swap",
  weight: ["400", "500"],
});

// Свёрнутое боковое меню (ТЗ №20 §6.1) — выставить ДО первой отрисовки,
// иначе меню «прыгает» из широкого в узкое. Только чтение localStorage.
// Аудит U1: меню по умолчанию раскрыто с подписями везде, и на планшете
// (768–1279px) тоже; свернуть — только выбором пользователя, который
// запоминается отдельно для планшета и для десктопа (ТЗ №21 А9, Nav.tsx).
const NAV_STATE_SCRIPT =
  "try{var t=window.innerWidth<1280;if(localStorage.getItem(t?'onyx-nav-tablet':'onyx-nav')==='collapsed')document.documentElement.dataset.nav='collapsed'}catch(e){}";

// Экран телефона: ширина устройства, без запрета масштабирования (масштаб
// пальцами остаётся — доступность), viewportFit cover — работают
// env(safe-area-inset-*) (нижняя панель над полоской iPhone). Цвет строки
// состояния — onyx-950, как боковое меню и экран входа.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#16130F",
};

// Заголовок и описание — на языке интерфейса (docs/i18n.md). Страницы со
// своим title переопределяют только его.
export async function generateMetadata(): Promise<Metadata> {
  const m = common[await getLocale()];
  return {
    title: m.appTitle,
    description: m.appDescription,
    manifest: "/manifest.webmanifest", // §7/§8 — PWA (устанавливаемое приложение)
    // PNG из public/icon.svg (iOS не берёт SVG для «На экран Домой»).
    icons: {
      icon: [
        { url: "/icon.svg", type: "image/svg+xml" },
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
    ? capabilitiesFor(user.role, { canSeePurchasePrice: user.canSeePurchasePrice })
    : capabilitiesFor("PARTNER", { canSeePurchasePrice: false });

  return (
    <html
      lang={htmlLang(locale)}
      className={`${plexSans.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      {/* data-onyx-uid — чей это HTML: service worker сохраняет страницу только
          с этой меткой и показывает офлайн только тому же пользователю
          (public/sw.js). "" — никто не вошёл. */}
      <body className="antialiased" data-onyx-uid={user?.id ?? ""}>
        {/* Скрипт — вне клиентского LocaleProvider: React не рендерит <script>
            внутри клиентских компонентов при навигации. */}
        <script dangerouslySetInnerHTML={{ __html: NAV_STATE_SCRIPT }} />
        <LocaleProvider locale={locale}>
          {/* §7/§8 — офлайн-индикатор (над всем интерфейсом). */}
          <OfflineBanner />
          {/* R6: навигация — только для вошедших. Без сессии (страница /login,
              куда gate перенаправляет) — чистый экран без панели/таб-бара. */}
          {user ? (
            <>
              {/* Десктоп: фиксированная боковая панель слева (240px, свёрнутая — 64px). */}
              <Nav caps={caps} user={{ name: user.name, role: user.role }} />
              {/* Контент сдвинут вправо на ширину панели; на мобиле — во всю
                  ширину, pb-20 чтобы не прятался за нижним таб-баром. */}
              <div className="min-h-screen pb-20 md:pb-0 md:pl-60 md:nav-collapsed:pl-16">
                {children}
              </div>
              {/* Мобиль: нижний таб-бар (панель скрыта). */}
              <BottomTabBar caps={caps} user={{ name: user.name, role: user.role }} />
            </>
          ) : (
            <div className="min-h-screen">{children}</div>
          )}

          {/* Тосты и мост флеш→тост. (Ripple убран — ТЗ №20 §2: без анимаций
              ради анимаций.) */}
          <Toaster />
          <Suspense fallback={null}>
            <FlashToaster />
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
          <NativeAppBridge />
        </LocaleProvider>
      </body>
    </html>
  );
}
