// ТЗ №21 А2 — тип продажи/брони русской подписью, не кодом из базы.
// Одна таблица для карточек клиента и объекта. Подписи — src/i18n/sales-labels.ts.

import type { Locale } from "@/lib/i18n/locale";
import salesLabels from "@/i18n/sales-labels";

export const targetTypeRu = (t: string, locale: Locale = "ru"): string =>
  salesLabels[locale].target[t] ?? t;
