// Нижняя панель телефона и сворачиваемые группы бокового меню — по РОЛИ.
// Чистый модуль (без React, DB, next): решает только «какие href» — подписи,
// иконки и фильтр доступа живут в src/components/nav-items.tsx.
//
// ⚠️ Навигация косметична: href попадает сюда только если роль его видит
// (canAccessNav делает вызывающий). Защита — гейты страниц и server actions.

import type { Role } from "./permissions";

/** Сколько разделов помещается в нижнюю панель (пятая кнопка — «Ещё»). */
export const MAX_BOTTOM_TABS = 4;

/**
 * Четыре раздела, которыми роль пользуется каждый день (аудит U1, план b).
 * Зав. складом работает как складчик (тот же набор). Партнёру доступны
 * только каталог и свои заявки — две вкладки, остальное («Ещё») — аккаунт.
 */
export const ROLE_TABS: Record<Role, readonly string[]> = {
  WAREHOUSE: ["/otgruzki", "/priemka", "/poisk", "/razbit"],
  WAREHOUSE_LEAD: ["/otgruzki", "/priemka", "/poisk", "/razbit"],
  MANAGER: ["/poisk", "/prodazha", "/bron", "/klienty"],
  OWNER: ["/svodka", "/prodazha", "/dolzhniki", "/poisk"],
  PARTNER: ["/katalog", "/moi-zayavki"],
};

/**
 * Добор, если роль неизвестна (нет сессии) или часть её набора скрыта
 * правами: первые видимые по этому порядку.
 */
export const BOTTOM_FALLBACK: readonly string[] = [
  "/poisk",
  "/otgruzki",
  "/priemka",
  "/prodazha",
  "/bron",
  "/razbit",
  "/klienty",
  "/svodka",
  "/katalog",
  "/moi-zayavki",
  "/podborki",
];

/**
 * href для нижней панели: набор роли (в его порядке), только видимые, затем
 * добор из BOTTOM_FALLBACK до MAX_BOTTOM_TABS. `visible` — разделы, которые
 * роль видит (visibleNavItems), в любом порядке.
 */
export function bottomTabHrefs(role: Role | null | undefined, visible: readonly string[]): string[] {
  const can = new Set(visible);
  const out: string[] = [];
  const add = (h: string) => {
    if (out.length < MAX_BOTTOM_TABS && can.has(h) && !out.includes(h)) out.push(h);
  };
  const preferred = role ? (ROLE_TABS[role] ?? []) : [];
  preferred.forEach(add);
  // Добор — только если роль неизвестна или часть её набора скрыта правами.
  if (preferred.length === 0 || out.length < preferred.length) BOTTOM_FALLBACK.forEach(add);
  return out;
}

/**
 * Редкие группы бокового меню — сворачиваются (ТЗ U1 §6: меню владельца на
 * 1440×900 без прокрутки). Ключи — NavGroupKey из src/i18n/nav.ts.
 */
export const COLLAPSIBLE_NAV_GROUPS: readonly string[] = ["directories", "control"];

/**
 * Открыта ли группа, пока пользователь сам её не трогал: несворачиваемая —
 * всегда; сворачиваемая — если в ней есть ежедневный раздел роли (вкладка
 * нижней панели), иначе свёрнута.
 */
export function navGroupOpenByDefault(
  groupKey: string,
  groupHrefs: readonly string[],
  role: Role | null | undefined,
): boolean {
  if (!COLLAPSIBLE_NAV_GROUPS.includes(groupKey)) return true;
  const daily = role ? (ROLE_TABS[role] ?? []) : [];
  return groupHrefs.some((h) => daily.includes(h));
}

/**
 * Итог: группа с текущей страницей открыта всегда (активный пункт не
 * прячется); иначе — выбор пользователя (true/false), иначе — по умолчанию.
 */
export function navGroupOpen(opts: {
  groupKey: string;
  groupHrefs: readonly string[];
  role: Role | null | undefined;
  pathname: string | null | undefined;
  saved?: boolean;
}): boolean {
  const { groupKey, groupHrefs, role, pathname, saved } = opts;
  if (!COLLAPSIBLE_NAV_GROUPS.includes(groupKey)) return true;
  if (pathname && groupHrefs.some((h) => h !== "/" && pathname.startsWith(h))) return true;
  return saved ?? navGroupOpenByDefault(groupKey, groupHrefs, role);
}
