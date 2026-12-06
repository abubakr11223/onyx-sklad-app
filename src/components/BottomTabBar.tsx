"use client";

// Нижняя панель телефона (ТЗ №20 §9, аудит U1). Ниже 768px боковое меню
// превращается в 4 ежедневных раздела РОЛИ + «Ещё» (набор — src/lib/nav-tabs.ts).
// «Ещё» — лист снизу: сверху аккаунт, «Выйти» и язык, ниже — Главная и
// остальные разделы роли по группам (без повтора вкладок панели). Ни один
// раздел не теряется на телефоне. Лист закрывается тапом по фону, Esc,
// свайпом вниз и переходом на страницу. `md:hidden` — дальше боковое меню.
//
// Capabilities приходят пропом с сервера (layout) — как и Nav, без мигания.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { logoutSession } from "@/app/login/actions";
import {
  bottomTabItems,
  homeItem,
  moreSheetGroups,
  type NavItem,
} from "@/components/nav-items";
import LanguageSwitch from "@/components/LanguageSwitch";
import { roleLabel } from "@/lib/role-labels";
import { useLocale } from "@/lib/i18n/client";
import navDict from "@/i18n/nav";
import common from "@/i18n/common";
import type { Capabilities, Role } from "@/lib/permissions";

/** Сдвиг пальцем вниз (px), после которого лист закрывается. */
const SWIPE_CLOSE_PX = 80;

export default function BottomTabBar({
  caps,
  user = null,
}: {
  caps: Capabilities;
  user?: { name: string; role: Role } | null;
}) {
  const pathname = usePathname();
  const locale = useLocale();
  const t = navDict[locale];
  const role = user?.role ?? null;
  const items = bottomTabItems(caps, locale, role);
  const groups = moreSheetGroups(caps, locale, role);
  // Главная партнёра — каталог (src/app/page.tsx перенаправляет), отдельная
  // строка «Главная» ему не нужна.
  const home = caps.canSeeExactRemainder ? homeItem(locale) : null;
  const [moreOpen, setMoreOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; dy: number } | null>(null);

  // Переход на другую страницу закрывает лист «Ещё». Состояние подстраиваем
  // прямо в рендере (а не в useEffect) — без лишнего каскадного рендера
  // (react-hooks/set-state-in-effect), как в razbit/BreakForm.
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    setMoreOpen(false);
  }

  // Открытый лист: Esc закрывает, фокус — внутрь листа, страница под ним
  // не прокручивается.
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sheetRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [moreOpen]);

  // Свайп вниз: лист едет за пальцем (только когда его список прокручен
  // в самый верх — иначе это обычная прокрутка), отпустили ниже порога —
  // закрыть, иначе вернуть на место. Без библиотек.
  const onTouchStart = (e: React.TouchEvent) => {
    const sheet = sheetRef.current;
    if (!sheet || sheet.scrollTop > 0) {
      drag.current = null;
      return;
    }
    drag.current = { startY: e.touches[0].clientY, dy: 0 };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const d = drag.current;
    const sheet = sheetRef.current;
    if (!d || !sheet) return;
    d.dy = Math.max(0, e.touches[0].clientY - d.startY);
    sheet.style.transform = d.dy > 0 ? `translateY(${d.dy}px)` : "";
  };
  const onTouchEnd = () => {
    const d = drag.current;
    drag.current = null;
    const sheet = sheetRef.current;
    if (sheet) sheet.style.transform = "";
    if (d && d.dy > SWIPE_CLOSE_PX) setMoreOpen(false);
  };

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : !!pathname?.startsWith(href);
  const moreActive =
    !!pathname &&
    ((home !== null && pathname === "/") ||
      groups.some((g) => g.items.some((i) => isActive(i.href))));

  const tabClass = (active: boolean) =>
    [
      "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold",
      active ? "text-ink shadow-[inset_0_2px_0_var(--color-honey)]" : "text-ink-2",
    ].join(" ");

  const tab = (item: NavItem) => {
    const active = isActive(item.href);
    const inner = (
      <>
        <item.Icon width={22} height={22} strokeWidth={1.5} />
        <span className="max-w-full truncate">{item.short}</span>
      </>
    );
    const props = {
      href: item.href,
      "aria-current": active ? ("page" as const) : undefined,
      className: tabClass(active),
    };
    return (
      <li key={item.href} className="flex flex-1">
        {item.external ? <a {...props}>{inner}</a> : <Link {...props}>{inner}</Link>}
      </li>
    );
  };

  // Строка листа: 48px, иконка + подпись; текущая страница — honey-soft.
  const sheetLink = (it: NavItem) => {
    const active = isActive(it.href);
    const cls = [
      "flex min-h-12 items-center gap-3 rounded-field border px-3 text-sm",
      "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey-soft",
      active ? "border-honey bg-honey-soft font-medium text-ink" : "border-line text-ink",
    ].join(" ");
    const inner = (
      <>
        <it.Icon width={20} height={20} strokeWidth={1.5} className="shrink-0 text-ink-2" />
        <span className="min-w-0 truncate">{it.label}</span>
      </>
    );
    return (
      <li key={it.href}>
        {it.external ? (
          <a href={it.href} className={cls} aria-current={active ? "page" : undefined}>
            {inner}
          </a>
        ) : (
          <Link
            href={it.href}
            className={cls}
            aria-current={active ? "page" : undefined}
            onClick={() => setMoreOpen(false)}
          >
            {inner}
          </Link>
        )}
      </li>
    );
  };

  return (
    <>
      {moreOpen && (
        <div
          className="fixed inset-0 z-40 bg-[rgba(22,19,15,0.45)] md:hidden"
          onClick={() => setMoreOpen(false)}
          aria-hidden="true"
        />
      )}
      {moreOpen && (
        <div
          id="onyx-more-sheet"
          ref={sheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t.allSections}
          tabIndex={-1}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
          // Q1 — высота до верха экрана минус 48px полосы фона (тап закрывает):
          // раньше 78dvh обрезали лист владельца ровно перед «Контролем» —
          // не было видно, что ниже есть ещё. Длиннее — прокрутка внутри.
          className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-50 max-h-[calc(100dvh-56px-env(safe-area-inset-bottom)-3rem)] overflow-y-auto overscroll-contain rounded-t-card border-t border-line bg-marble px-4 pb-4 shadow-pop focus:outline-none md:hidden"
        >
          {/* Ручка: вид «потяни вниз»; тап по ней тоже закрывает. */}
          <button
            type="button"
            onClick={() => setMoreOpen(false)}
            aria-label={common[locale].close}
            className="sticky top-0 z-10 -mx-4 flex h-6 w-[calc(100%+2rem)] items-center justify-center bg-marble focus-visible:outline-none"
          >
            <span aria-hidden="true" className="h-1 w-10 rounded-badge bg-line-strong" />
          </button>

          {/* Аккаунт, выход и язык — сверху, сразу под пальцем. */}
          {user && (
            <div className="flex items-center justify-between gap-3 pb-3">
              <span className="min-w-0 truncate text-sm text-ink">
                <span className="font-medium">{user.name}</span>
                <span className="text-ink-2"> · {roleLabel(user.role, locale)}</span>
              </span>
              <form action={logoutSession} className="shrink-0">
                <button
                  type="submit"
                  className="min-h-11 rounded-field border border-line-strong bg-marble px-4 text-sm font-medium text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey-soft"
                >
                  {t.logout}
                </button>
              </form>
            </div>
          )}
          <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
            <span className="text-sm text-ink-2">{t.language}</span>
            <LanguageSwitch tone="light" className="w-32" />
          </div>

          {home && <ul className="mt-3">{sheetLink(home)}</ul>}
          {groups.map((g) => (
            <div key={g.key} className="mt-4">
              <p className="pb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-2">
                {g.title}
              </p>
              <ul className="grid grid-cols-2 gap-2">{g.items.map(sheetLink)}</ul>
            </div>
          ))}
        </div>
      )}
      <nav
        aria-label={t.mainNav}
        className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-marble pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="mx-auto flex max-w-md items-stretch">
          {items.map(tab)}
          <li className="flex flex-1">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-controls="onyx-more-sheet"
              className={tabClass(moreOpen || moreActive)}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
              <span>{t.more}</span>
            </button>
          </li>
        </ul>
      </nav>
    </>
  );
}
