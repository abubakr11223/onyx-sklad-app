// Onyx — единый источник разделов навигации (иконка + подпись + href).
// Используется тремя владельцами: Nav (боковое меню), BottomTabBar (телефон)
// и главной. Один список ⇒ иконки/подписи не расходятся. Подписи — из словаря
// src/i18n/nav.ts; функции принимают язык (по умолчанию русский).
//
// Фильтрация по роли переиспользует canAccessNav из lib/nav-access (тот же
// капабилити-фильтр, что и раньше); какие 4 раздела роли стоят в нижней
// панели — src/lib/nav-tabs.ts. Плоский модуль, без "use client" — подходит и
// серверным, и клиентским потребителям.

import type { ComponentType, SVGProps } from "react";
import { canAccessNav } from "@/lib/nav-access";
import { bottomTabHrefs } from "@/lib/nav-tabs";
import type { Capabilities, Role } from "@/lib/permissions";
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

// Локальные иконки разделов — у каждого раздела своя (ни одна не повторяется;
// страж — src/tests/nav-role-tabs.test.tsx). Те же соглашения, что в
// src/components/ui/Icons.tsx: lucide-стиль, viewBox 24, currentColor,
// линия 1,5, декоративные (подпись даёт текст рядом). Живут здесь, а не в
// Icons.tsx: нужны только навигации.
function Glyph({ children, className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={20}
      height={20}
      aria-hidden="true"
      className={className}
      {...props}
    >
      {children}
    </svg>
  );
}

/** «История» — часы со стрелкой назад. */
function HistoryIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M3 3v5h5" />
      <path d="M3.05 13a9 9 0 1 0 2.13-5.66L3 8" />
      <path d="M12 7v5l4 2" />
    </Glyph>
  );
}

/** «Сотрудники» — двое людей. */
function UsersIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </Glyph>
  );
}

/** «Заявки» — входящий лоток. */
function InboxIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </Glyph>
  );
}

/** «Мои заявки» (партнёр) — планшет со списком. */
function ClipboardIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M12 11h4M12 16h4M8 11h.01M8 16h.01" />
    </Glyph>
  );
}

/** «Должники» — кошелёк. */
function WalletIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" />
      <path d="M3 5v14a2 2 0 0 0 2 2h16v-5" />
      <path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
    </Glyph>
  );
}

/** «Клиенты» — карточка контакта. */
function ContactIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M8 2v2M16 2v2" />
      <circle cx="12" cy="11" r="3" />
      <path d="M7 22v-2a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2" />
    </Glyph>
  );
}

/** «Партнёры» — рукопожатие. */
function HandshakeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="m11 17 2 2a1 1 0 1 0 3-3" />
      <path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" />
      <path d="m21 3 1 11h-2" />
      <path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3" />
      <path d="M3 4h8" />
    </Glyph>
  );
}

/** «Объекты» — здание. */
function SitesIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M3 21h18" />
      <path d="M5 21V7l7-4 7 4v14" />
      <path d="M9 21v-6h6v6" />
    </Glyph>
  );
}

/** «Отгрузки» — грузовик. */
function TruckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
      <path d="M15 18H9" />
      <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
      <circle cx="17" cy="18" r="2" />
      <circle cx="7" cy="18" r="2" />
    </Glyph>
  );
}

/** «Шоу-рум» — витрина магазина. */
function StoreIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M4 4h16l1 5H3l1-5Z" />
      <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
      <path d="M5 11.5V20h14v-8.5" />
      <path d="M10 20v-5h4v5" />
    </Glyph>
  );
}

/** «Образцы» — веер образцов (swatch). */
function SwatchIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M11 17a4 4 0 0 1-8 0V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2Z" />
      <path d="M16.7 13H19a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H7" />
      <path d="M7 17h.01" />
      <path d="m11 8 2.3-2.3a2.4 2.4 0 0 1 3.4 0l1.9 1.9a2.4 2.4 0 0 1 0 3.43L9.9 19.8" />
    </Glyph>
  );
}

/** «Каталог» — открытая книга. */
function BookOpenIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M12 7v14" />
      <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
    </Glyph>
  );
}

/** «Подборки» — стопка фото. */
function GalleryIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M18 22H4a2 2 0 0 1-2-2V6" />
      <rect x="6" y="2" width="16" height="16" rx="2" />
      <circle cx="12" cy="8" r="2" />
      <path d="m22 13-1.3-1.3a2.41 2.41 0 0 0-3.4 0L11 18" />
    </Glyph>
  );
}

/** «Сводка» — столбики. */
function SummaryIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M3 3v18h18" />
      <path d="M7 16v-5" />
      <path d="M12 16V8" />
      <path d="M17 16v-9" />
    </Glyph>
  );
}

/** «Импорт из Excel» — файл-таблица. */
function SheetIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M8 13h2M14 13h2M8 17h2M14 17h2" />
    </Glyph>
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

/** Главная — не раздел, но нужна как якорь (лист «Ещё», логотип меню). */
export const HOME_ITEM: NavItem = localize(HOME_DEF, "ru");
export const homeItem = (locale: Locale = "ru"): NavItem => localize(HOME_DEF, locale);

/** Разделы приложения. Нижняя панель — по роли (src/lib/nav-tabs.ts). */
const NAV_DEFS: NavDef[] = [
  { key: "poisk", href: "/poisk", Icon: SearchIcon },
  { key: "priemka", href: "/priemka", Icon: PackageIcon },
  { key: "bron", href: "/bron", Icon: BookmarkIcon },
  { key: "prodazha", href: "/prodazha", Icon: SaleIcon },
  { key: "otgruzki", href: "/otgruzki", Icon: TruckIcon },
  { key: "shourum", href: "/shourum", Icon: StoreIcon },
  { key: "razbit", href: "/razbit", Icon: SplitIcon },
  { key: "fotozapros", href: "/fotozapros", Icon: CameraIcon },
  { key: "zayavki", href: "/zayavki", Icon: InboxIcon },
  { key: "kartaSklada", href: "/karta-sklada", Icon: MapIcon },
  { key: "istoriya", href: "/istoriya", Icon: HistoryIcon },
  { key: "accounts", href: "/accounts", Icon: UsersIcon },
  { key: "dolzhniki", href: "/dolzhniki", Icon: WalletIcon },
  { key: "klienty", href: "/klienty", Icon: ContactIcon },
  { key: "obekty", href: "/obekty", Icon: SitesIcon },
  { key: "obraztsy", href: "/obraztsy", Icon: SwatchIcon },
  // ТЗ №20 I — каталог-витрина.
  { key: "katalog", href: "/katalog", Icon: BookOpenIcon },
  // ТЗ №20 L — кабинет партнёра и управление партнёрами.
  { key: "moiZayavki", href: "/moi-zayavki", Icon: ClipboardIcon },
  { key: "partnery", href: "/partnery", Icon: HandshakeIcon },
  { key: "podborki", href: "/podborki", Icon: GalleryIcon },
  { key: "svodka", href: "/svodka", Icon: SummaryIcon },
  // Импорт из Excel — владелец; группа «Контроль», на телефоне — в «Ещё».
  { key: "import", href: "/import", Icon: SheetIcon },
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
 *
 * «Справочники» и «Контроль» — редкие, сворачиваются (src/lib/nav-tabs.ts).
 * «Сводка» — ежедневный раздел владельца, поэтому она в «Продажах», а не в
 * сворачиваемом «Контроле».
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
    hrefs: ["/prodazha", "/bron", "/otgruzki", "/obraztsy", "/shourum", "/dolzhniki", "/svodka"],
  },
  {
    key: "directories",
    title: navDict.ru.groups.directories,
    hrefs: ["/klienty", "/obekty", "/partnery", "/podborki", "/katalog"],
  },
  {
    key: "control",
    title: navDict.ru.groups.control,
    hrefs: ["/istoriya", "/zayavki", "/moi-zayavki", "/accounts", "/import"],
  },
];

export type NavGroup = { key: NavGroupKey; title: string; items: NavItem[] };

export function groupedNavItems(caps: Capabilities, locale: Locale = "ru"): NavGroup[] {
  const visible = visibleNavItems(caps, locale);
  const titles = (navDict[locale] ?? navDict.ru).groups;
  const byHref = new Map(visible.map((it) => [it.href, it]));
  const placed = new Set<string>();
  const groups: NavGroup[] = NAV_GROUPS.map((g) => ({
    key: g.key,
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
 * Нижняя панель телефона: до 4 ежедневных разделов роли + «Ещё» (ROLE_TABS в
 * src/lib/nav-tabs.ts). Без роли (нет сессии) — первые видимые по общему
 * порядку. Всё остальное — в листе «Ещё» (moreSheetGroups).
 */
export function bottomTabItems(
  caps: Capabilities,
  locale: Locale = "ru",
  role?: Role | null,
): NavItem[] {
  const visible = visibleNavItems(caps, locale);
  const byHref = new Map(visible.map((it) => [it.href, it]));
  return bottomTabHrefs(
    role,
    visible.map((it) => it.href),
  ).flatMap((h) => {
    const it = byHref.get(h);
    return it ? [it] : [];
  });
}

/** Лист «Ещё»: группы бокового меню без разделов, уже стоящих в панели. */
export function moreSheetGroups(
  caps: Capabilities,
  locale: Locale = "ru",
  role?: Role | null,
): NavGroup[] {
  const inBar = new Set(bottomTabItems(caps, locale, role).map((it) => it.href));
  return groupedNavItems(caps, locale)
    .map((g) => ({ ...g, items: g.items.filter((it) => !inBar.has(it.href)) }))
    .filter((g) => g.items.length > 0);
}
