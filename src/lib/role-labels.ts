// BUG-06 — Rol nomlarining DISPLAY xaritasi (TZ §3 «Роли и права»).
// MUHIM: rol CODE (enum) — DOIM EN qoladi (wire/DB/permission mantiqiy kalit).
// Bu modul faqat KO'RSATISH uchun yorliq beradi. Mantiqni O'ZGARTIRMAYDI.
// Yorliqlar — src/i18n/roles.ts (ru / uz). roleLabel(role) — ruscha, avvalgidek.
// `import type` — build'da o'chib ketadi, shuning uchun klient-import xavfsiz.

import type { Role } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/locale";
import roles from "@/i18n/roles";

export const ROLE_LABELS: Record<Role, string> = roles.ru.role;

export const roleLabel = (role: Role, locale: Locale = "ru"): string =>
  (roles[locale] ?? roles.ru).role[role] ?? role;
