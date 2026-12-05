// ТЗ №20 L (§13.1) — типы партнёра и подписи. Отдельный модуль без БД:
// его импортирует и клиентская форма продажи.
import type { PartnerType } from "@prisma/client";
import type { Locale } from "@/lib/i18n/locale";
import roles from "@/i18n/roles";

export const PARTNER_TYPES: readonly PartnerType[] = ["DESIGNER", "FOREMAN", "CONTRACTOR"] as const;

export const PARTNER_TYPE_RU: Record<PartnerType, string> = roles.ru.partnerType;

/** Подпись типа партнёра на языке интерфейса (src/i18n/roles.ts). */
export function partnerTypeLabel(type: PartnerType, locale: Locale = "ru"): string {
  return (roles[locale] ?? roles.ru).partnerType[type] ?? type;
}

export function isPartnerType(v: unknown): v is PartnerType {
  return typeof v === "string" && (PARTNER_TYPES as readonly string[]).includes(v);
}
