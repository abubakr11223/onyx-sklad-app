"use client";

// Боковое меню (планшет и десктоп, от 768px). Телефон использует BottomTabBar —
// здесь `hidden md:flex`. Тема «Оникс» (ТЗ №20 §6.1): фон onyx-950, 240px,
// сворачивается до 64px (только иконки, подпись — в тултипе; состояние
// запоминается в localStorage и ставится скриптом в layout.tsx ДО отрисовки).
// По умолчанию меню раскрыто с подписями — и на планшете тоже (аудит U1).
// Пункты сгруппированы (Склад / Продажи / Справочники / Контроль); редкие
// группы «Справочники» и «Контроль» сворачиваются (src/lib/nav-tabs.ts), чтобы
// меню владельца на 1440×900 помещалось без прокрутки.
//
// Размер пунктов — по указателю: 44px на касании (планшет), 36px с мышью
// (`desk:`).
//
// ⚠️ R2 — навигация КОСМЕТИЧНА: скрывает ссылки, недоступные текущей роли.
// Реальная защита — login-gate (middleware) + гейты страниц/server-action'ов.
//
// Capabilities приходят пропом с СЕРВЕРА (layout → getCapabilities): первый же
// рендер правильный — ни рассинхрона гидратации, ни мигания ссылок. usePathname
// оставляет "use client".

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { logoutSession } from "@/app/login/actions";
import { groupedNavItems, type NavItem } from "@/components/nav-items";
import LanguageSwitch from "@/components/LanguageSwitch";
import { COLLAPSIBLE_NAV_GROUPS, navGroupOpen } from "@/lib/nav-tabs";
import { roleLabel } from "@/lib/role-labels";
import { useLocale } from "@/lib/i18n/client";
import navDict from "@/i18n/nav";
import type { Capabilities, Role } from "@/lib/permissions";

const NAV_KEY = "onyx-nav";
/** Выбор пользователя по сворачиваемым группам: {"directories":true,…}. */
const GROUPS_KEY = "onyx-nav-groups";
/** Планшет (по ширине) помнит свёрнутость меню отдельно от десктопа. */
const TABLET_MAX_WIDTH = 1280;

function toggleCollapsed() {
  const root = document.documentElement;
  const collapsed = root.dataset.nav !== "collapsed";
  if (collapsed) root.dataset.nav = "collapsed";
  else delete root.dataset.nav;
  try {
    // ТЗ №21 А9: планшет помнит свой выбор отдельно от десктопа.
    const key = window.innerWidth < TABLET_MAX_WIDTH ? `${NAV_KEY}-tablet` : NAV_KEY;
    localStorage.setItem(key, collapsed ? "collapsed" : "open");
  } catch {
    // приватный режим — просто не запоминаем
  }
}

// Маленькое хранилище открытых групп поверх localStorage (useSyncExternalStore:
// без setState в эффекте; сервер и гидратация — «как по умолчанию»).
const groupListeners = new Set<() => void>();
function subscribeGroups(cb: () => void) {
  groupListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    groupListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
function readGroups(): string {
  try {
    return localStorage.getItem(GROUPS_KEY) ?? "";
  } catch {
    return "";
  }
}
function parseGroups(raw: string): Record<string, boolean> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" ? (v as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}
function saveGroup(key: string, open: boolean) {
  try {
    const next = { ...parseGroups(readGroups()), [key]: open };
    localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
  } catch {
    // приватный режим — не запоминаем
  }
  groupListeners.forEach((cb) => cb());
}

export default function Nav({
  caps,
  user = null,
}: {
  caps: Capabilities;
  user?: { name: string; role: Role } | null;
}) {
  const pathname = usePathname();
  const locale = useLocale();
  const t = navDict[locale];
  const groups = groupedNavItems(caps, locale);
  const navRef = useRef<HTMLElement>(null);
  const savedGroups = parseGroups(useSyncExternalStore(subscribeGroups, readGroups, () => ""));
  const role = user?.role ?? null;

  // ТЗ №21 А5: меню выше окна — прокручиваем его так, чтобы активный пункт
  // был виден (при загрузке и при переходе). Только сам список меню, не страница.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active) return;
    const navBox = nav.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    if (box.top < navBox.top) nav.scrollTop -= navBox.top - box.top + 8;
    else if (box.bottom > navBox.bottom) nav.scrollTop += box.bottom - navBox.bottom + 8;
  }, [pathname]);

  const isActive = (href: string) => href !== "/" && !!pathname?.startsWith(href);

  // Пункт: 44px на касании / 36px с мышью, иконка 18 + текст 14, цвет
  // side-text. Hover — onyx-900, активный — onyx-800 + полоса мёда 3px слева
  // (inset-тень: не съезжает).
  const linkClass = (active: boolean) =>
    [
      "flex h-11 items-center gap-3 px-5 text-sm transition-colors duration-150 desk:h-9",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold",
      "nav-collapsed:justify-center nav-collapsed:px-0",
      active
        ? "bg-onyx-800 font-medium text-white shadow-[inset_3px_0_0_var(--color-honey)]"
        : "text-side-text hover:bg-onyx-900 hover:text-white",
    ].join(" ");

  const item = (it: NavItem) => {
    const active = isActive(it.href);
    const inner = (
      <>
        <it.Icon width={18} height={18} strokeWidth={1.5} className="shrink-0" />
        <span className="truncate nav-collapsed:sr-only">{it.label}</span>
      </>
    );
    const props = {
      href: it.href,
      title: it.label,
      "aria-current": active ? ("page" as const) : undefined,
      className: linkClass(active),
    };
    return (
      <li key={it.href}>
        {it.external ? <a {...props}>{inner}</a> : <Link {...props}>{inner}</Link>}
      </li>
    );
  };

  const groupLabelClass =
    "text-[11px] font-medium uppercase tracking-[0.06em] text-side-muted";

  return (
    <aside className="fixed inset-y-0 left-0 z-50 hidden w-60 flex-col bg-onyx-950 text-side-text md:flex nav-collapsed:w-16">
      {/* Логотип + роль */}
      <Link
        href="/"
        title={t.homeTitle}
        className="block px-5 pb-4 pt-5 nav-collapsed:px-0 nav-collapsed:text-center"
      >
        <span className="block text-2xl font-semibold leading-6 tracking-[0.08em] text-white">
          <span className="nav-collapsed:hidden">ONYX</span>
          <span className="hidden nav-collapsed:inline">O</span>
        </span>
        {user && (
          <span className="mt-1 block text-xs text-side-text nav-collapsed:hidden">
            {roleLabel(user.role, locale)}
          </span>
        )}
      </Link>

      {/* Навигация по группам */}
      <nav ref={navRef} aria-label={t.mainNav} className="flex-1 overflow-y-auto pb-2">
        {groups.map((g, i) => {
          const collapsible = COLLAPSIBLE_NAV_GROUPS.includes(g.key);
          const hrefs = g.items.map((it) => it.href);
          const hasActive = g.items.some((it) => isActive(it.href));
          const open = navGroupOpen({
            groupKey: g.key,
            groupHrefs: hrefs,
            role,
            pathname,
            saved: savedGroups[g.key],
          });
          const listId = `onyx-nav-group-${g.key}`;
          return (
            <div key={g.key} className={i === 0 ? "" : "mt-3"}>
              {collapsible && !hasActive ? (
                // Заголовок-переключатель. В свёрнутом до иконок меню групп
                // нет — показываются все пункты (nav-collapsed:block ниже).
                <button
                  type="button"
                  onClick={() => saveGroup(g.key, !open)}
                  aria-expanded={open}
                  aria-controls={listId}
                  className={[
                    groupLabelClass,
                    "flex h-11 w-full items-center justify-between px-5 transition-colors duration-150 hover:text-white desk:h-8",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold",
                    "nav-collapsed:sr-only",
                  ].join(" ")}
                >
                  {g.title}
                  <svg
                    viewBox="0 0 24 24"
                    width="14"
                    height="14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className={open ? "rotate-180" : ""}
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              ) : (
                <p className={`${groupLabelClass} px-5 pb-1 pt-1 nav-collapsed:sr-only`}>{g.title}</p>
              )}
              <ul id={listId} className={open ? "" : "hidden nav-collapsed:block"}>
                {g.items.map(item)}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Подвал: имя пользователя, «Выйти», язык RU | UZ, свернуть меню. */}
      <div className="border-t border-onyx-800 px-3 py-2">
        {user ? (
          <div className="flex items-center gap-2 nav-collapsed:flex-col">
            <span
              className="min-w-0 flex-1 truncate px-2 text-sm text-white nav-collapsed:sr-only"
              title={user.name}
            >
              {user.name}
            </span>
            <form action={logoutSession}>
              <button
                type="submit"
                title={t.logout}
                className="flex h-11 items-center gap-2 rounded-field px-2 text-sm text-side-text transition-colors duration-150 hover:bg-onyx-900 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold desk:h-9"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
                </svg>
                <span className="nav-collapsed:sr-only">{t.logout}</span>
              </button>
            </form>
          </div>
        ) : (
          <Link
            href="/login"
            className="flex h-11 items-center justify-center rounded-field text-sm text-side-text transition-colors duration-150 hover:bg-onyx-900 hover:text-white desk:h-9"
          >
            {t.login}
          </Link>
        )}
        <div className="mt-1 flex items-center gap-1 nav-collapsed:flex-col">
          <LanguageSwitch tone="dark" className="flex-1 nav-collapsed:hidden" />
          <LanguageSwitch tone="dark" vertical className="hidden w-full nav-collapsed:block" />
          <button
            type="button"
            onClick={toggleCollapsed}
            title={t.collapseTitle}
            aria-label={t.collapseToggle}
            className="flex size-11 shrink-0 items-center justify-center rounded-field text-side-muted transition-colors duration-150 hover:bg-onyx-900 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="nav-collapsed:rotate-180">
              <path d="m11 17-5-5 5-5M18 17l-5-5 5-5" />
            </svg>
          </button>
        </div>
      </div>
    </aside>
  );
}
