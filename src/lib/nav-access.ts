// R2 — Rol majburlash: nav ko'rinishi uchun SOF surface→huquq xaritasi.
// permissions.ts uslubida: DB YO'Q, next YO'Q — toza lookup, alohida testlanadi.
// Nav (klient komponenti) shuni import qiladi, shu tufayli client-safe bo'lishi
// shart. ⚠️ Bu FAQAT kosmetik: haqiqiy majburlash — sahifa + action gate'lari.

import type { Capabilities } from "./permissions";

/**
 * Har bir nav yo'nalishi uchun talab qilinadigan huquq.
 * `null` — doim ko'rinadi (Поиск/Карта — barcha rollarga ochiq, TZ §3).
 * Xaritada yo'q yo'nalish ham doim ko'rinadi (deny-emas: nav — kosmetik).
 */
export const NAV_REQUIRED_CAPABILITY: Record<string, keyof Capabilities | null> = {
  "/priemka": "canManageWarehouse",
  // ТЗ №20 L (§13.2) — партнёру «никаких складских разделов»: его главная —
  // каталог. canSeeExactRemainder = весь персонал, кроме PARTNER.
  "/poisk": "canSeeExactRemainder",
  "/bron": "canReserve",
  "/prodazha": "canSell",
  "/razbit": "canManageWarehouse",
  // READ ro'yxat: canViewPhotoTasks (WAREHOUSE ham). CREATE — canRequestPhoto
  // (sahifa/action ichida alohida).
  "/fotozapros": "canViewPhotoTasks",
  "/karta": "canSeeExactRemainder",
  // «Карта склада» — точные локации: OWNER/MANAGER/WAREHOUSE, но НЕ PARTNER (TZ §3).
  "/karta-sklada": "canSeeExactRemainder",
  // «История» — журнал действий (AuditLog): только OWNER (TZ §3 «действия сотрудников»).
  "/istoriya": "canSeeHistory",
  // «Сотрудники» — управление аккаунтами (OWN-03): только OWNER.
  "/accounts": "canManageAccounts",
  // «Заявки» — лиды дизайнера/партнёра (A1, TZ §6.8): OWNER/MANAGER.
  "/zayavki": "canSeeLeads",
  // «Должники» — активные/погашенные долги (TZ №9 §5): только OWNER.
  "/dolzhniki": "canSeeDebts",
  // «Клиенты» / «Объекты» (TZ №10+11 §7): OWNER/MANAGER (canSeeClients).
  "/klienty": "canSeeClients",
  "/obekty": "canSeeClients",
  // Тендер ТЗ T-11 — «Задачи»: OWNER (все) / MANAGER (свои).
  "/zadachi": "canSeeClients",
  "/obraztsy": "canSell",
  // «Сводка» (TZ №10+11 §9 + ТЗ №20 E): OWNER — всё; MANAGER — только рейтинг своих клиентов.
  "/svodka": "canSeeClients",
  // Тендер T-08…T-10 — «Отчёты»: владелец (всё), менеджер (склад). Точный
  // гейт отчёта — canSeeReport (src/lib/report-export/registry.ts).
  "/otchety": "canSeePrices",
  // «Отгрузки» (TZ №15): склад / владелец / менеджер (canSeeShipments).
  "/otgruzki": "canSeeShipments",
  // «Шоу-рум» (TZ №15 Slice 3): canSeeShowroom (OWNER/MANAGER/WAREHOUSE).
  "/shourum": "canSeeShowroom",
  // ТЗ №20 I — «Каталог» публичный (клиент без входа тоже), в меню — всем.
  "/katalog": null,
  // ТЗ №20 I (§15) — «Подборки для клиента»: OWNER (все) / MANAGER (свои).
  "/podborki": "canManageCollections",
  // ТЗ №20 L — «Мои заявки» (только партнёр) и «Партнёры» (владелец, менеджер).
  "/moi-zayavki": "requestsRouteToManager",
  "/partnery": "canManagePartners",
  // Импорт из Excel (камни, остатки, клиенты) — только владелец.
  "/import": "canImportData",
  // Тендер ТЗ T-21 — «Поставщики»: владелец и зав. складом.
  "/postavshchiki": "canManageSuppliers",
  // Тендер ТЗ T-03 — «Теги» (и архив видов камня): только владелец.
  "/tegi": "canManageTags",
};

/** Joriy huquqlar bilan `href` nav'da ko'rinishi kerakmi (SOF). */
export function canAccessNav(href: string, caps: Capabilities): boolean {
  const key = NAV_REQUIRED_CAPABILITY[href];
  // null (doim ochiq) yoki xaritada yo'q (noma'lum yo'nalish) → ko'rsatamiz.
  return key == null ? true : caps[key];
}
