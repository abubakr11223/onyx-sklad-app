import type { NextConfig } from "next";

/** Нативные файлы sharp для Linux x64 (Vercel). Локально (macOS) их нет — glob пустой. */
const SHARP_LINUX_FILES = [
  "./node_modules/@img/sharp-libvips-linux-x64/**/*",
  "./node_modules/@img/sharp-linux-x64/**/*",
];

/**
 * Id сборки (src/lib/app-version.ts): один и тот же в клиенте и в /api/version
 * этой сборки. На Vercel — id деплоя, иначе коммит; локально — "dev" (проверка выключена).
 */
const BUILD_ID =
  process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || "dev";

/**
 * Правка 31 d — Vercel Skew Protection. Когда она включена в настройках
 * проекта (Settings → Advanced → Skew Protection), Vercel сам передаёт сборке
 * NEXT_DEPLOYMENT_ID, Next.js подписывает им запросы страницы, и старая
 * вкладка после деплоя продолжает ходить в СВОЮ сборку — переходы остаются
 * мягкими, без полной перезагрузки. Клиенту сообщаем, что защита есть
 * (VersionWatcher тогда не перехватывает ссылки).
 */
const SKEW_PROTECTION = process.env.VERCEL_SKEW_PROTECTION_ENABLED === "1" ? "1" : "";

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID, NEXT_PUBLIC_SKEW_PROTECTION: SKEW_PROTECTION },
  // Prod uchun kichik runtime image: `.next/standalone/server.js` yaratadi.
  output: "standalone",
  // Sirlar va zaxira tarballari build artefaktiga (.next/standalone) tushmasin.
  outputFileTracingExcludes: {
    "*": [
      "backups/**",
      "_to_delete/**",
      ".env*",
      "*.tar.gz",
      "*.tgz",
      // M1 — нативные проекты приложения (и их локальные сборки) серверу не нужны.
      "android/**",
      "ios/**",
      "mobile/**",
    ],
  },
  // ТЗ №20 J/K — sharp (превью текстуры, фото для ИИ) на Vercel: трассировка
  // не забирает нативную libvips (libvips-cpp.so), и модуль падает с
  // ERR_DLOPEN_FAILED. Явно кладём Linux-пакеты sharp в функции, где он нужен.
  outputFileTracingIncludes: {
    "/kamen/[id]": SHARP_LINUX_FILES,
    "/katalog": SHARP_LINUX_FILES,
    "/poisk": SHARP_LINUX_FILES,
    "/priemka": SHARP_LINUX_FILES,
    "/priemka/edit/[id]": SHARP_LINUX_FILES,
    "/api/cron/stone-traits": SHARP_LINUX_FILES,
    "/api/telegram/webhook": SHARP_LINUX_FILES,
  },
  experimental: {
    // Tez o'tish: telefonda har bir bo'limga o'tish serverga borib-kelishni
    // kutardi (Toshkent → Vercel → baza). Endi ochilgan bo'lim 30 soniya
    // davomida telefonda saqlanadi: shu bo'limga qaytilsa darhol, skeletsiz
    // chiqadi. Pastki panel bo'limlari oldindan to'liq yuklanadi (prefetch) va
    // 60 soniya saqlanadi. Biror narsa saqlansa (sotuv, qabul…) server action
    // revalidatePath qiladi va bu kesh darhol tozalanadi — eski ma'lumot qolmaydi.
    staleTimes: {
      dynamic: 30,
      static: 60,
    },
    serverActions: {
      // Priyomka formasi rasmlarni server action orqali yuboradi
      // (patPhoto ≤15MB, batchPhoto ≤4×15MB). Default limit 1MB —
      // telefon rasmi bilan submit umuman o'tmay qolardi.
      bodySizeLimit: "80mb",
    },
  },
  async headers() {
    // ТЗ №20 H (§9.3) — публичные карточки по QR закрыты от поисковиков
    // (дублирует metadata.robots: заголовок видят и не-HTML-клиенты).
    return [
      {
        source: "/k/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      // ТЗ №20 I — каталог и подборки по ссылке (тоже публичные).
      {
        source: "/katalog",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/katalog/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/podborka/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      // ТЗ №20 J — 3D-режим шоу-рума (публичный).
      {
        source: "/showroom-3d",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      // M1 — service worker (public/sw.js, рукописный: Turbopack-сборка без
      // плагина webpack). Браузер всегда сверяет его с сервером — правка SW
      // доходит до телефонов со следующим открытием, а не через сутки.
      // Android-приложение: отдаём как APK-файл (скачивание, не просмотр).
      {
        source: "/onyx.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="onyx.apk"' },
          { key: "Cache-Control", value: "no-cache, max-age=0, must-revalidate" },
        ],
      },
      {
        source: "/ilova",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, max-age=0, must-revalidate" }],
      },
    ];
  },
  async rewrites() {
    // /karta — статичная «карта готовности проекта» (public/karta.html)
    return [{ source: "/karta", destination: "/karta.html" }];
  },
};

export default nextConfig;
