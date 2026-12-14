// Контакты поддержки для публичной страницы /maxfiylik (App Store: Support URL).
// Задаются в окружении: ONYX_SUPPORT_EMAIL, ONYX_SUPPORT_PHONE.

export type SupportContacts = { email: string | null; phone: string | null };

/** Контакты из окружения; пустые и пробельные значения — null. */
export function supportContacts(
  env: Record<string, string | undefined> = process.env,
): SupportContacts {
  const email = env.ONYX_SUPPORT_EMAIL?.trim() || null;
  const phone = env.ONYX_SUPPORT_PHONE?.trim() || null;
  return { email, phone };
}
