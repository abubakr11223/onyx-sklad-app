// Onyx — единый источник разделов навигации (иконка + подпись + href).
// Используется оболочкой (Nav — боковое меню iPad/десктопа, BottomTabBar —
// нижняя панель телефона, AppNavbar), страницей центра /hub/[hub] и NoAccess.
// Один список ⇒ иконки/подписи не расходятся. Подписи — из словарей
// src/i18n/nav.ts и src/i18n/hubs.ts; функции принимают язык.
//
// Фильтрация по роли переиспользует canAccessNav из lib/nav-access; по каким
// центрам роли разложены разделы — src/lib/hubs.ts (F1). Плоский модуль, без
// "use client" — подходит и серверным, и клиентским потребителям.

import type { ComponentType, SVGProps } from "react";
import { canAccessNav } from "@/lib/nav-access";
import {
  ROLE_HUBS,
  hubHref,
  placeSections,
  type HubKey,
  type HubPlacement,
} from "@/lib/hubs";
import type { Capabilities, Role } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/locale";
import navDict, { type NavItemKey } from "@/i18n/nav";
import hubsDict from "@/i18n/hubs";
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

/** «Отчёты» (T-08…T-10) — линия тренда. */
function ReportsIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M3 3v18h18" />
      <path d="m7 14 4-4 3 3 5-6" />
    </Glyph>
  );
}

/** «Задачи» — календарь с галочкой. */
function TasksIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
      <path d="m9 16 2 2 4-4" />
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

/** «Поставщики» — коробка с галочкой (поставка). */
function SupplierIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M3 7h11v10H3z" />
      <path d="M14 10h4l3 3v4h-7" />
      <circle cx="7" cy="18" r="1.5" />
      <circle cx="17" cy="18" r="1.5" />
    </Glyph>
  );
}

/** «Теги» — бирка. */
function TagIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z" />
      <circle cx="7.5" cy="7.5" r="1.5" />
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

/** Разделы приложения. По центрам ролей их раскладывает src/lib/hubs.ts. */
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
  // Тендер ТЗ T-11 — задачи менеджеров и календарь.
  { key: "zadachi", href: "/zadachi", Icon: TasksIcon },
  { key: "obraztsy", href: "/obraztsy", Icon: SwatchIcon },
  // ТЗ №20 I — каталог-витрина.
  { key: "katalog", href: "/katalog", Icon: BookOpenIcon },
  // ТЗ №20 L — кабинет партнёра и управление партнёрами.
  { key: "moiZayavki", href: "/moi-zayavki", Icon: ClipboardIcon },
  { key: "partnery", href: "/partnery", Icon: HandshakeIcon },
  { key: "podborki", href: "/podborki", Icon: GalleryIcon },
  { key: "svodka", href: "/svodka", Icon: SummaryIcon },
  // Тендер T-08…T-10 — отчёты по складу и продажам (+ Excel/PDF).
  { key: "otchety", href: "/otchety", Icon: ReportsIcon },
  // Импорт из Excel — владелец; группа «Контроль», на телефоне — в «Ещё».
  { key: "import", href: "/import", Icon: SheetIcon },
  // Тендер ТЗ T-21 / T-03 — справочники поставщиков и тегов.
  { key: "postavshchiki", href: "/postavshchiki", Icon: SupplierIcon },
  { key: "tegi", href: "/tegi", Icon: TagIcon },
];

/** Разделы с русскими подписями (как раньше). Для языка — visibleNavItems(caps, locale). */
export const NAV_ITEMS: NavItem[] = NAV_DEFS.map((d) => localize(d, "ru"));

/** Разделы, видимые текущей роли (тот же фильтр, что у Nav — только косметика). */
export function visibleNavItems(caps: Capabilities, locale: Locale = "ru"): NavItem[] {
  return NAV_DEFS.filter((d) => canAccessNav(d.href, caps)).map((d) => localize(d, locale));
}

// ── F1: центры ролей (src/lib/hubs.ts) ────────────────────────────────────

/** Строка центра: раздел меню или страница без пункта меню (Telegram-бот). */
export type HubSection = {
  href: string;
  label: string;
  description: string;
  Icon: IconType;
  external?: boolean;
};

/** Telegram-бот — строка «Управления» (не пункт меню; та же проверка, что у /accounts). */
function BotIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </Glyph>
  );
}

/** Все строки центров, которые роль видит: разделы меню + страницы без пункта. */
export function hubSectionItems(caps: Capabilities, locale: Locale = "ru"): HubSection[] {
  const h = (hubsDict[locale] ?? hubsDict.ru).extra;
  const extra: HubSection[] = caps.canManageAccounts
    ? [{ href: "/accounts/bot", label: h.bot.label, description: h.bot.description, Icon: BotIcon }]
    : [];
  return [...visibleNavItems(caps, locale), ...extra];
}

export type RoleHub = {
  key: HubKey;
  label: string;
  title: string;
  /** Куда ведёт центр; null — центр пуст. */
  href: string | null;
  /** Вкладка нижней панели (false — центр из профиля, «Управление»). */
  tab: boolean;
  sections: HubSection[];
};

/**
 * Центры роли с разделами (каждый видимый раздел — ровно в одном центре).
 * Пустые центры (кроме «Сегодня») выброшены. Порядок: вкладки, затем
 * центры профиля.
 */
export function roleHubs(
  caps: Capabilities,
  locale: Locale = "ru",
  role?: Role | null,
): RoleHub[] {
  const items = hubSectionItems(caps, locale);
  const byHref = new Map(items.map((it) => [it.href, it]));
  const titles = (hubsDict[locale] ?? hubsDict.ru).hubs;
  const tabKeys = role ? (ROLE_HUBS[role] ?? []) : ["katalog"];
  return placeSections(
    role,
    items.map((it) => it.href),
  ).flatMap((p) => {
    const href = hubHref(p);
    if (!href) return [];
    return [
      {
        key: p.key,
        label: titles[p.key].label,
        title: titles[p.key].title,
        href,
        tab: (tabKeys as readonly string[]).includes(p.key),
        sections: p.sections.flatMap((h) => {
          const it = byHref.get(h);
          return it ? [it] : [];
        }),
      },
    ];
  });
}

/** Раскладка для чистых функций src/lib/hubs.ts (activeHub, parentHref…). */
export function hubPlacement(hubs: readonly RoleHub[]): HubPlacement[] {
  return hubs.map((h) => ({ key: h.key, sections: h.sections.map((s) => s.href) }));
}
