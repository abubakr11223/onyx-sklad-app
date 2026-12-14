// Контакты поддержки для публичной страницы /maxfiylik (App Store: Support URL).
// Почта и телефон — ONYX_SUPPORT_EMAIL, ONYX_SUPPORT_PHONE; Telegram — тот же
// бот, что на странице входа (TELEGRAM_BOT_USERNAME).

export type SupportContacts = {
  email: string | null;
  phone: string | null;
  telegram: string | null;
};

/** Контакты из окружения; пустые и пробельные значения — null. */
export function supportContacts(
  env: Record<string, string | undefined> = process.env,
): SupportContacts {
  const email = env.ONYX_SUPPORT_EMAIL?.trim() || null;
  const phone = env.ONYX_SUPPORT_PHONE?.trim() || null;
  const bot = (env.TELEGRAM_BOT_USERNAME ?? env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ?? "")
    .replace(/^@/, "")
    .trim();
  const telegram = /^[A-Za-z0-9_]{3,64}$/.test(bot) ? bot : null;
  return { email, phone, telegram };
}
