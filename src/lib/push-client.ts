// Push в приложении (Capacitor) — чистые помощники без БД и без плагинов:
// куда вести по нажатию и какой адрес принимает токен телефона.

import { safeLocalPath } from "@/lib/safe-path";

export const PUSH_TOKEN_URL = "/api/push/token";

/** data push-уведомления → локальный путь (чужой адрес / мусор → список уведомлений). */
export function pushHref(data: unknown): string {
  const raw = data && typeof data === "object" ? (data as { href?: unknown }).href : null;
  const href = typeof raw === "string" ? safeLocalPath(raw, "") : "";
  return href || "/uvedomleniya";
}

/** Платформа оболочки, где push имеет смысл (android / ios), иначе null. */
export function pushPlatform(cap: { isNativePlatform?: () => boolean; getPlatform?: () => string } | undefined): "android" | "ios" | null {
  if (!cap?.isNativePlatform?.()) return null;
  const p = cap.getPlatform?.();
  return p === "android" || p === "ios" ? p : null;
}
