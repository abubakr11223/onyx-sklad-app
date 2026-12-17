"use client";

// Боковое меню планшета и десктопа (от 768px) — боковая панель iPad
// (split view, F1): травертин, крупный заголовок «Onyx», ячейка профиля,
// затем центры роли (src/lib/hubs.ts) — у каждого заголовок и белый
// inset-список его разделов. Активная строка — тон мёда. «Управление»
// владельца — отдельной группой внизу (на телефоне — в листе профиля).
// Телефон использует BottomTabBar — здесь `hidden md:flex`.
//
// Строки 44px на касании (iPad), компактнее с мышью (`desk:`).
//
// ⚠️ R2 — навигация КОСМЕТИЧНА: скрывает ссылки, недоступные роли. Реальная
// защита — login-gate (proxy) + гейты страниц/server-action'ов.
// Capabilities приходят пропом с СЕРВЕРА (layout): первый рендер уже верный.

import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import { ListRow, ListSection } from "@/components/ui/List";
import { merge } from "@/components/ui/ios";
import { HUB_ICONS } from "@/components/shell/hub-icons";
import CountBadge from "@/components/shell/CountBadge";
import { EMPTY_SHELL_COUNTS, sectionBadge, type ShellCounts } from "@/lib/shell-counts";
import { Avatar, useRoleHubs, type ShellUser } from "@/components/shell/shared";
import { INSTANT_NAV_ATTR } from "@/lib/instant-nav";
import { pathInSection, sectionOf } from "@/lib/hubs";
import { roleLabel } from "@/lib/role-labels";
import { useLocale } from "@/lib/i18n/client";
import navDict from "@/i18n/nav";
import type { Capabilities } from "@/lib/permissions";

export default function Nav({
  caps,
  user,
  onOpenProfile,
  pendingPath = null,
  counts = EMPTY_SHELL_COUNTS,
}: {
  caps: Capabilities;
  user: ShellUser;
  /** Бейджи «ждущей работы» у пунктов меню. */
  counts?: ShellCounts;
  /** Куда только что нажали — подсветить сразу, не дожидаясь сервера. */
  pendingPath?: string | null;
  /** Открыть лист профиля (язык, тема, выход). */
  onOpenProfile?: () => void;
}) {
  const locale = useLocale();
  const t = navDict[locale];
  const { hubs, pathname: routePath } = useRoleHubs(caps, user.role);
  const pathname = pendingPath ?? routePath;
  // Активная строка — самый длинный раздел, в котором лежит адрес.
  const allSections = hubs.flatMap((x) => x.sections.map((s) => s.href));
  const current = sectionOf(pathname, allSections);
  const today = hubs.find((x) => x.key === "today");
  const asideRef = useSidebarScrollMemory();

  return (
    <aside
      ref={asideRef}
      className={merge(
        "onyx-shell-chrome fixed inset-y-0 left-0 z-30 hidden w-[var(--onyx-sidebar-w)] flex-col",
        "overflow-y-auto overscroll-contain border-r border-line/70 bg-travertine pb-[max(1.5rem,env(safe-area-inset-bottom))] md:flex",
      )}
    >
      <div className="px-4 pb-3 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <Link
          href="/"
          title={t.homeTitle}
          className="inline-block rounded-field text-[28px] font-bold tracking-tight text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
        >
          Onyx
        </Link>
      </div>

      <nav aria-label={t.mainNav} className="px-3" {...{ [INSTANT_NAV_ATTR]: "" }}>
        {/* Профиль — открывает лист (язык, оформление, выход). */}
        <ListSection as="div" className="mb-5">
          <ListRow
            onClick={onOpenProfile}
            media={<Avatar name={user.name} size={40} />}
            title={<span className="font-semibold">{user.name}</span>}
            subtitle={user.roleName || roleLabel(user.role, locale)}
            chevron
            className="desk:min-h-11"
          />
        </ListSection>

        {today?.href && (
          <ListSection as="div" className="mb-5">
            <SidebarRow
              href={today.href}
              label={today.label}
              icon={HUB_ICONS.today}
              active={pathname === "/"}
            />
          </ListSection>
        )}

        {hubs
          .filter((x) => x.key !== "today" && x.sections.length > 0)
          .map((hub) => (
            <ListSection
              key={hub.key}
              as="div"
              className="mb-5"
              title={
                hub.sections.length > 1 && hub.href ? (
                  <Link
                    href={hub.href}
                    aria-current={pathname === hub.href ? "page" : undefined}
                    className={merge(
                      "rounded-md hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40",
                      pathname === hub.href && "text-honey-ink",
                    )}
                  >
                    {hub.label}
                  </Link>
                ) : (
                  hub.label
                )
              }
            >
              {hub.sections.map((s) => (
                <SidebarRow
                  key={s.href}
                  href={s.href}
                  label={s.label}
                  icon={s.Icon}
                  external={s.external}
                  badge={sectionBadge(counts, s.href)}
                  active={current === s.href || (current == null && pathInSection(pathname, s.href))}
                />
              ))}
            </ListSection>
          ))}
      </nav>
    </aside>
  );
}

/** Прокрутка меню переживает и полную загрузку страницы (вкладка браузера). */
const SIDEBAR_SCROLL_KEY = "onyx-sidebar-scroll";

/**
 * Правка 31 — меню не прыгает наверх. Переходы внутри приложения его не
 * пересоздают; а после полной загрузки (новая версия сайта, ссылка из
 * Telegram в той же вкладке) прокрутка возвращается из sessionStorage.
 */
function useSidebarScrollMemory() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      const saved = Number(sessionStorage.getItem(SIDEBAR_SCROLL_KEY));
      if (saved > 0) el.scrollTop = saved;
    } catch {
      /* приватный режим — без памяти */
    }
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        try {
          sessionStorage.setItem(SIDEBAR_SCROLL_KEY, String(Math.round(el.scrollTop)));
        } catch {
          /* ignore */
        }
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return ref;
}

function SidebarRow({
  href,
  label,
  icon: Icon,
  active,
  external,
  badge = 0,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement> & { active?: boolean }>;
  active: boolean;
  external?: boolean;
  badge?: number;
}) {
  return (
    <ListRow
      href={href}
      external={external}
      title={label}
      active={active}
      aria-current={active ? "page" : undefined}
      chevron={false}
      after={badge > 0 ? <CountBadge n={badge} /> : undefined}
      media={<Icon width={22} height={22} className="text-honey-ink" />}
      dense
    />
  );
}
