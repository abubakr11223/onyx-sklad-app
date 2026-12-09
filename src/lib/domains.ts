// Адреса сайта. Отдельный модуль без зависимостей — его читает и src/proxy.ts.

/** Текущий домен приложения (§8.2). Можно переопределить env PUBLIC_BASE_URL. */
export const DEFAULT_PUBLIC_BASE_URL = "https://onyxstone.uz";

/**
 * Прежний адрес. Работает и дальше: на нём старые QR-этикетки, приложения
 * старых сборок и вебхук бота (src/proxy.ts уводит отсюда только браузеры).
 */
export const LEGACY_BASE_URL = "https://onyx-sklad-app.vercel.app";

/** База ссылок, без хвостового «/». */
export function publicBaseUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  const raw = (env.PUBLIC_BASE_URL ?? "").trim();
  const base = /^https?:\/\/[^\s]+$/i.test(raw) ? raw : DEFAULT_PUBLIC_BASE_URL;
  return base.replace(/\/+$/, "");
}
