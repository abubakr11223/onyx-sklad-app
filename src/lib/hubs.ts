// F1 — центры (хабы) ролей: карта «Куда попадает каждый раздел» (p1/hub-doc).
//
// Чистый модуль (без React, DB, next) — им пользуются оболочка (нижняя
// панель, боковое меню, верхняя панель), страница центра /hub/[hub] и тесты.
// Решает только «какие href где»: подписи — src/i18n/hubs.ts и src/i18n/nav.ts,
// иконки — src/components/shell/hub-icons.tsx, фильтр доступа — canAccessNav.
//
// Правило «ничего не потерялось»: КАЖДЫЙ раздел, который роль видит
// (visible), попадает ровно в один центр роли — в первый из своих
// кандидатов (SECTION_HUBS), который у роли есть; если ни одного — в
// последний центр роли. Так новый раздел никогда не «пропадёт».
//
// ⚠️ Навигация косметична: реальная защита — гейты страниц и server actions.

import type { Role } from "./permissions";

export type HubKey =
  | "today"
  | "priemka"
  | "otgruzka"
  | "kamni"
  | "prodazhi"
  | "klienty"
  | "otchety"
  | "upravlenie"
  | "katalog"
  | "moiZayavki";

export const HUB_KEYS: readonly HubKey[] = [
  "today",
  "priemka",
  "otgruzka",
  "kamni",
  "prodazhi",
  "klienty",
  "otchety",
  "upravlenie",
  "katalog",
  "moiZayavki",
];

export function isHubKey(v: unknown): v is HubKey {
  return typeof v === "string" && (HUB_KEYS as readonly string[]).includes(v);
}

/**
 * Нижние кнопки (центры) роли — в этом порядке (hub-doc «Роли и центры»).
 * Зав. складом — как кладовщик. «Управление» владельца — не вкладка, а
 * строка в листе профиля (кнопка-аватар в верхней панели), см. PROFILE_HUBS.
 */
export const ROLE_HUBS: Record<Role, readonly HubKey[]> = {
  WAREHOUSE: ["today", "priemka", "otgruzka", "kamni"],
  WAREHOUSE_LEAD: ["today", "priemka", "otgruzka", "kamni"],
  // Правка 29: у менеджера клиенты и заявки — первыми после «Сегодня».
  MANAGER: ["today", "klienty", "prodazhi", "kamni"],
  OWNER: ["today", "kamni", "prodazhi", "klienty", "otchety"],
  PARTNER: ["katalog", "moiZayavki"],
};

/** Центры роли, которые открываются из профиля (не вкладки). */
export const PROFILE_HUBS: Record<Role, readonly HubKey[]> = {
  WAREHOUSE: [],
  WAREHOUSE_LEAD: [],
  MANAGER: [],
  OWNER: ["upravlenie"],
  PARTNER: [],
};

/** Роли с кнопкой QR в верхней панели (кладовщик, менеджер; G2 — и владелец: продаёт в шоу-руме). */
export const QR_ROLES: readonly Role[] = ["WAREHOUSE", "WAREHOUSE_LEAD", "MANAGER", "OWNER"];

/** Без роли (нет сессии / неизвестная) — только каталог. */
const FALLBACK_HUBS: readonly HubKey[] = ["katalog"];

/**
 * Разделы (href из nav-items + страницы без пункта меню) и их центры —
 * по порядку предпочтения. Порядок ключей = порядок строк внутри центра.
 */
export const SECTION_HUBS: Record<string, readonly HubKey[]> = {
  // Камни: поиск, каталог, карта, шоу-рум, подборки, фото. Печать QR
  // начинается с выбора камней в «Поиске» (/qr/print без кодов пуст).
  "/poisk": ["kamni"],
  "/katalog": ["kamni", "katalog"],
  "/karta-sklada": ["kamni"],
  "/shourum": ["kamni"],
  "/podborki": ["kamni"],
  "/fotozapros": ["kamni"],
  // Приёмка (кладовщик): партии и разбивка. У владельца — внутри «Камней».
  "/priemka": ["priemka", "kamni"],
  "/razbit": ["priemka", "kamni"],
  // Отгрузка (кладовщик); у менеджера и владельца — внутри «Продаж».
  "/otgruzki": ["otgruzka", "prodazhi"],
  // Продажи.
  "/prodazha": ["prodazhi"],
  "/bron": ["prodazhi"],
  "/obraztsy": ["prodazhi"],
  // Клиенты: заявки (правка 29 — первыми), клиенты, задачи, партнёры, объекты, долги.
  "/zayavki": ["klienty"],
  "/klienty": ["klienty"],
  // Тендер ТЗ T-11 — задачи менеджеров и календарь.
  "/zadachi": ["klienty"],
  "/partnery": ["klienty"],
  "/obekty": ["klienty"],
  "/dolzhniki": ["klienty"],
  // Отчёты (владелец); у менеджера «Сводка» (своя) — внутри «Продаж».
  "/svodka": ["otchety", "prodazhi"],
  "/otchety": ["otchety", "prodazhi"],
  "/istoriya": ["otchety", "upravlenie"],
  // Управление (владелец, из профиля).
  "/accounts": ["upravlenie"],
  "/accounts/bot": ["upravlenie"],
  "/import": ["upravlenie"],
  // Тендер ТЗ T-21 / T-03 — справочники: у зав. складом — в «Приёмке».
  "/postavshchiki": ["priemka", "upravlenie"],
  "/tegi": ["upravlenie"],
  // Партнёр.
  "/moi-zayavki": ["moiZayavki"],
};

/** Порядок строк внутри центра — порядок ключей SECTION_HUBS. */
const SECTION_ORDER = Object.keys(SECTION_HUBS);

/** Корень центра «Сегодня» — главная. */
export const TODAY_HREF = "/";

/** Адрес страницы-центра (список разделов). */
export const hubLandingHref = (hub: HubKey): string => `/hub/${hub}`;

/** Все центры роли: вкладки + центры профиля. */
export function roleHubKeys(role: Role | null | undefined): HubKey[] {
  if (!role) return [...FALLBACK_HUBS];
  return [...(ROLE_HUBS[role] ?? FALLBACK_HUBS), ...(PROFILE_HUBS[role] ?? [])];
}

export type HubPlacement = { key: HubKey; sections: string[] };

/**
 * Раскладка видимых разделов роли по центрам. `visible` — href разделов,
 * которые роль видит (любой порядок; неизвестные SECTION_HUBS тоже
 * учитываются — уходят в последний центр). Пустые центры (кроме «Сегодня»)
 * остаются в списке с пустым sections — их скрывает вызывающий.
 */
export function placeSections(
  role: Role | null | undefined,
  visible: readonly string[],
): HubPlacement[] {
  const hubs = roleHubKeys(role);
  const out: HubPlacement[] = hubs.map((key) => ({ key, sections: [] }));
  const byKey = new Map(out.map((h) => [h.key, h]));
  const sorted = [...new Set(visible)].sort((a, b) => {
    const ia = SECTION_ORDER.indexOf(a);
    const ib = SECTION_ORDER.indexOf(b);
    return (ia === -1 ? 1e6 : ia) - (ib === -1 ? 1e6 : ib);
  });
  for (const href of sorted) {
    const candidates = SECTION_HUBS[href] ?? [];
    const target =
      candidates.map((k) => byKey.get(k)).find(Boolean) ??
      // Ни одного кандидата у роли: последний центр-вкладка (не «Сегодня»).
      out.filter((h) => h.key !== "today" && !(role && PROFILE_HUBS[role]?.includes(h.key))).at(-1) ??
      out.at(-1);
    target?.sections.push(href);
  }
  return out;
}

/**
 * Куда ведёт центр: «Сегодня» — на главную; центр из одного раздела —
 * прямо в этот раздел; иначе — на страницу центра (/hub/<key>).
 * null — центр пуст (роль его не видит).
 */
export function hubHref(hub: HubPlacement): string | null {
  if (hub.key === "today") return TODAY_HREF;
  if (hub.sections.length === 0) return null;
  if (hub.sections.length === 1) return hub.sections[0];
  return hubLandingHref(hub.key);
}

/** Вкладки нижней панели роли: центры-вкладки с адресом (пустые скрыты). */
export function tabHubs(
  role: Role | null | undefined,
  visible: readonly string[],
): { key: HubKey; href: string; sections: string[] }[] {
  const tabKeys = role ? (ROLE_HUBS[role] ?? FALLBACK_HUBS) : FALLBACK_HUBS;
  // Без роли «Сегодня» нет — главная только у сотрудников.
  return placeSections(role, visible)
    .filter((h) => tabKeys.includes(h.key))
    .flatMap((h) => {
      const href = hubHref(h);
      return href ? [{ key: h.key, href, sections: h.sections }] : [];
    });
}

/** Путь совпадает с разделом (сам раздел или его подстраница). */
export function pathInSection(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

/** Самый длинный раздел, в котором лежит путь (/klienty/12 → /klienty). */
export function sectionOf(pathname: string, sections: readonly string[]): string | null {
  let best: string | null = null;
  for (const s of sections) {
    if (s !== "/" && pathInSection(pathname, s) && (!best || s.length > best.length)) best = s;
  }
  return best;
}

/**
 * Страницы без пункта меню, но живущие внутри центра (карточка камня,
 * карточка по QR): путь → центр-кандидаты.
 */
const EXTRA_PATH_HUBS: { prefix: string; hubs: readonly HubKey[] }[] = [
  { prefix: "/kamen", hubs: ["kamni", "katalog"] },
  { prefix: "/k", hubs: ["kamni", "katalog"] },
  { prefix: "/qr", hubs: ["kamni"] },
  { prefix: "/podborka", hubs: ["kamni", "katalog"] },
  { prefix: "/showroom-3d", hubs: ["kamni"] },
];

/**
 * Какой центр подсветить для пути: /hub/<key> — он сам; «/» — «Сегодня»;
 * раздел — центр, куда раздел попал у этой роли; карточки камня — «Камни».
 */
export function activeHub(
  pathname: string | null | undefined,
  placement: readonly HubPlacement[],
): HubKey | null {
  if (!pathname) return null;
  const has = (k: HubKey) => placement.some((h) => h.key === k);
  if (pathname === "/") return has("today") ? "today" : null;
  const m = /^\/hub\/([^/]+)/.exec(pathname);
  if (m && isHubKey(m[1])) return has(m[1]) ? m[1] : null;
  const all = placement.flatMap((h) => h.sections);
  const sec = sectionOf(pathname, all);
  if (sec) return placement.find((h) => h.sections.includes(sec))?.key ?? null;
  for (const x of EXTRA_PATH_HUBS) {
    if (pathInSection(pathname, x.prefix)) return x.hubs.find(has) ?? null;
  }
  return null;
}

/**
 * Корневая страница (без кнопки «Назад»): главная, страница центра и адрес,
 * куда ведёт вкладка/строка центра профиля.
 */
export function isRootPath(
  pathname: string | null | undefined,
  placement: readonly HubPlacement[],
): boolean {
  if (!pathname) return true;
  if (pathname === "/" || /^\/hub\/[^/]+\/?$/.test(pathname)) return true;
  return placement.some((h) => hubHref(h) === pathname);
}

/**
 * Куда ведёт «Назад», если истории нет (открыли по ссылке): подстраница
 * раздела → раздел (/klienty/12 → /klienty); раздел → его центр; прочее →
 * центр по activeHub → главная.
 */
export function parentHref(pathname: string, placement: readonly HubPlacement[]): string {
  const all = placement.flatMap((h) => h.sections);
  const sec = sectionOf(pathname, all);
  if (sec && sec !== pathname && sec !== pathname.replace(/\/$/, "")) return sec;
  const hubKey = activeHub(pathname, placement);
  const hub = hubKey ? placement.find((h) => h.key === hubKey) : undefined;
  const target = hub ? hubHref(hub) : null;
  if (target && target !== pathname) return target;
  const first = placement.map(hubHref).find((h): h is string => !!h && h !== pathname);
  return first ?? "/";
}
