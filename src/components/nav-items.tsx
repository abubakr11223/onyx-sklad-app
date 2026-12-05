// Onyx — единый источник разделов навигации (иконка + подпись + href).
// Используется тремя владельцами: Nav (десктоп-топ), BottomTabBar (мобиль-низ)
// и главной. Один список ⇒ иконки/подписи не расходятся. Подписи — из словаря
// src/i18n/nav.ts; функции принимают язык (по умолчанию русский).
//
// Фильтрация по роли переиспользует canAccessNav из lib/nav-access (тот же
// капабилити-фильтр, что и раньше). Плоский модуль, без "use client" —
// подходит и серверным, и клиентским потребителям.

import type { ComponentType, SVGProps } from "react";
import { canAccessNav } from "@/lib/nav-access";
import type { Capabilities } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/locale";
import navDict, { type NavGroupKey, type NavItemKey } from "@/i18n/nav";
import {
  BookmarkIcon,
  CameraIcon,
  HomeIcon,
  MapIcon,
  PackageIcon,
  SaleIcon,
  SearchIcon,
  SplitIcon,
} from "./ui/Icons";

type IconType = ComponentType<SVGProps<SVGSVGElement>>;

// «История» — журнал действий. Локальная иконка (часы со стрелкой назад):
// в наборе Icons.tsx нет истории, а добавлять зависимость/трогать чужой файл
// незачем — иконка декоративна и используется только здесь. Те же соглашения,
// что и в Icons.tsx (viewBox 24, currentColor, 20px по умолчанию).
function HistoryIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={20}
      height={20}
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M3 3v5h5" />
      <path d="M3.05 13a9 9 0 1 0 2.13-5.66L3 8" />
      <path d="M12 7v5l4 2" />
    </svg>
  );
}

// «Сотрудники» — управление аккаунтами (OWN-03). Локальная иконка (люди):
// в Icons.tsx нет иконки пользователей, а трогать чужой файл ради декоративной
// иконки незачем. Те же соглашения, что и в Icons.tsx (viewBox 24, currentColor).
function UsersIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={20}
      height={20}
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

// «Заявки» — лиды дизайнера/партнёра (A1, §6.8). Локальная иконка (входящий
// лоток): в Icons.tsx подходящей нет, а трогать чужой файл ради декоративной
// иконки незачем. Те же соглашения, что в Icons.tsx (viewBox 24, currentColor).
function LeadsIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={20}
      height={20}
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </svg>
  );
}

// «Должники» (TZ №9) — кошелёк. Icons.tsx да yo'q; dekorativ, faqat shu yerda.
function WalletIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={20}
      height={20}
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" />
      <path d="M3 5v14a2 2 0 0 0 2 2h16v-5" />
      <path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
    </svg>
  );
}


// «Клиенты» / «Объекты» (TZ №10+11) — локальные иконки.
function ClientsIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={20}
      height={20}
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function SitesIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={20}
      height={20}
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M3 21h18" />
      <path d="M5 21V7l7-4 7 4v14" />
      <path d="M9 21v-6h6v6" />
    </svg>
  );
}

function SamplesIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
      width={20} height={20} aria-hidden="true" className={className} {...props}>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}

function SummaryIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
      width={20} height={20} aria-hidden="true" className={className} {...props}>
      <path d="M3 3v18h18" />
      <path d="M7 16v-5" />
      <path d="M12 16V8" />
      <path d="M17 16v-9" />
    </svg>
  );
}

// «Импорт из Excel» — лоток со стрелкой вниз. Локальная, как и остальные.
function ImportIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
      width={20} height={20} aria-hidden="true" className={className} {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
      <path d="M12 15V3" />
    </svg>
  );
}

export type NavItem = {
  /** Ключ подписи в словаре src/i18n/nav.ts. */
  key: NavItemKey;
  href: string;
  label: string;
  /** Короткая подпись для узкого нижнего таб-бара. */
  short: string;
  description: string;
  Icon: IconType;
  /** Внешняя (статическая) страница — обычный <a>, не next/link. */
  external?: boolean;
};

type NavDef = Pick<NavItem, "key" | "href" | "Icon" | "external">;

/** Подписи раздела на нужном языке (src/i18n/nav.ts). */
function localize(def: NavDef, locale: Locale): NavItem {
  const t = (navDict[locale] ?? navDict.ru).items[def.key];
  return { ...def, label: t.label, short: t.short, description: t.description };
}

const HOME_DEF: NavDef = { key: "home", href: "/", Icon: HomeIcon };

/** Главная — не раздел, но нужна как якорь нижнего таб-бара. */
export const HOME_ITEM: NavItem = localize(HOME_DEF, "ru");
export const homeItem = (locale: Locale = "ru"): NavItem => localize(HOME_DEF, locale);

/** Разделы приложения (порядок = приоритет для нижнего таб-бара). */
const NAV_DEFS: NavDef[] = [
  { key: "poisk", href: "/poisk", Icon: SearchIcon },
  { key: "priemka", href: "/priemka", Icon: PackageIcon },
  { key: "bron", href: "/bron", Icon: BookmarkIcon },
  { key: "prodazha", href: "/prodazha", Icon: SaleIcon },
  { key: "otgruzki", href: "/otgruzki", Icon: PackageIcon },
  { key: "shourum", href: "/shourum", Icon: PackageIcon },
  { key: "razbit", href: "/razbit", Icon: SplitIcon },
  { key: "fotozapros", href: "/fotozapros", Icon: CameraIcon },
  { key: "zayavki", href: "/zayavki", Icon: LeadsIcon },
  { key: "kartaSklada", href: "/karta-sklada", Icon: MapIcon },
  { key: "istoriya", href: "/istoriya", Icon: HistoryIcon },
  { key: "accounts", href: "/accounts", Icon: UsersIcon },
  { key: "dolzhniki", href: "/dolzhniki", Icon: WalletIcon },
  { key: "klienty", href: "/klienty", Icon: ClientsIcon },
  { key: "obekty", href: "/obekty", Icon: SitesIcon },
  { key: "obraztsy", href: "/obraztsy", Icon: SamplesIcon },
  // ТЗ №20 I — в конце списка: нижний таб-бар (первые 3) не меняется.
  { key: "katalog", href: "/katalog", Icon: SamplesIcon },
  // ТЗ №20 L — кабинет партнёра и управление партнёрами.
  { key: "moiZayavki", href: "/moi-zayavki", Icon: LeadsIcon },
  { key: "partnery", href: "/partnery", Icon: UsersIcon },
  { key: "podborki", href: "/podborki", Icon: BookmarkIcon },
  { key: "svodka", href: "/svodka", Icon: SummaryIcon },
  // Импорт из Excel — владелец; группа «Контроль», на телефоне — в «Ещё».
  { key: "import", href: "/import", Icon: ImportIcon },
];

/** Разделы с русскими подписями (как раньше). Для языка — visibleNavItems(caps, locale). */
export const NAV_ITEMS: NavItem[] = NAV_DEFS.map((d) => localize(d, "ru"));

/** Разделы, видимые текущей роли (тот же фильтр, что у Nav — только косметика). */
export function visibleNavItems(caps: Capabilities, locale: Locale = "ru"): NavItem[] {
  return NAV_DEFS.filter((d) => canAccessNav(d.href, caps)).map((d) => localize(d, locale));
}

/**
 * Группы бокового меню (ТЗ №20 §6.1). Меняют только ПОРЯДОК и подписи групп —
 * состав и видимость по ролям остаются как были (visibleNavItems). Пустая для
 * роли группа скрывается. Раздел, не попавший ни в одну группу, уходит в
 * последнюю — так новый пункт никогда не «пропадёт» из меню.
 */
export const NAV_GROUPS: { key: NavGroupKey; title: string; hrefs: string[] }[] = [
  {
    key: "sklad",
    title: navDict.ru.groups.sklad,
    hrefs: ["/priemka", "/karta-sklada", "/razbit", "/poisk", "/fotozapros"],
  },
  {
    key: "sales",
    title: navDict.ru.groups.sales,
    hrefs: ["/prodazha", "/bron", "/otgruzki", "/obraztsy", "/shourum", "/dolzhniki"],
  },
  {
    key: "directories",
    title: navDict.ru.groups.directories,
    hrefs: ["/klienty", "/obekty", "/partnery", "/podborki", "/katalog"],
  },
  {
    key: "control",
    title: navDict.ru.groups.control,
    hrefs: ["/svodka", "/istoriya", "/zayavki", "/moi-zayavki", "/accounts", "/import"],
  },
];

export type NavGroup = { title: string; items: NavItem[] };

export function groupedNavItems(caps: Capabilities, locale: Locale = "ru"): NavGroup[] {
  const visible = visibleNavItems(caps, locale);
  const titles = (navDict[locale] ?? navDict.ru).groups;
  const byHref = new Map(visible.map((it) => [it.href, it]));
  const placed = new Set<string>();
  const groups: NavGroup[] = NAV_GROUPS.map((g) => ({
    title: titles[g.key],
    items: g.hrefs.flatMap((h) => {
      const it = byHref.get(h);
      if (!it) return [];
      placed.add(h);
      return [it];
    }),
  }));
  const rest = visible.filter((it) => !placed.has(it.href));
  if (rest.length > 0) groups[groups.length - 1].items.push(...rest);
  return groups.filter((g) => g.items.length > 0);
}

/**
 * Порядок для нижней панели телефона (ТЗ №20 §9): 4 пункта роли + «Ещё».
 * Складчик получает Отгрузки, Приёмка, Разбить, Поиск. Остальное — в «Ещё».
 */
const BOTTOM_PRIORITY = [
  "/otgruzki",
  "/priemka",
  "/razbit",
  "/poisk",
  "/prodazha",
  "/bron",
  "/klienty",
  "/svodka",
  "/katalog",
  "/moi-zayavki",
  "/podborki",
];

/** До 4 пунктов для нижней панели; всё остальное доступно через «Ещё». */
export function bottomTabItems(caps: Capabilities, locale: Locale = "ru"): NavItem[] {
  const visible = visibleNavItems(caps, locale);
  const rank = (h: string) => {
    const i = BOTTOM_PRIORITY.indexOf(h);
    return i === -1 ? BOTTOM_PRIORITY.length : i;
  };
  return [...visible]
    .sort((a, b) => rank(a.href) - rank(b.href))
    .slice(0, 4);
}
