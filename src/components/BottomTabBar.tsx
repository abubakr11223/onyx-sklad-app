"use client";

// Нижняя панель телефона (<768px) — Konsta Tabbar iOS (F1): плавающая
// «стеклянная» капсула над безопасной зоной, вкладки = центры роли
// (src/lib/hubs.ts, p1/hub-doc):
//   кладовщик / зав. складом — Сегодня · Приёмка · Отгрузка · Камни
//   менеджер                 — Сегодня · Камни · Продажи · Клиенты
//   владелец                 — Сегодня · Камни · Продажи · Клиенты · Отчёты
//   партнёр                  — Каталог · Мои заявки
// Активная вкладка — та же иконка с заливкой и мёд текстом (honey-ink).
// Каждый раздел, видимый роли, лежит ровно в одном центре — ничего не
// теряется (страж — src/tests/nav-role-tabs.test.tsx). «Управление»
// владельца — из листа профиля (аватар в верхней панели).
//
// ⚠️ R2 — навигация КОСМЕТИЧНА. Реальная защита — гейты страниц и actions.
//
// Konsta 5.6 (iOS-подсветка вкладок, use-ios-tabbar-highlight.js): по касанию
// сама вызывает link.click() (переход Next.js), а следующий настоящий клик
// пальца только останавливает (stopPropagation), но не отменяет. Браузер
// выполнял его как обычную ссылку — полная перезагрузка на каждое касание
// вкладки: медленно, а в iOS-приложении — «Onyx не открылся». Отменяем этот
// второй клик (blockNativeTabClick).

import { useEffect, useRef } from "react";
import NextLink from "next/link";
import { Tabbar, TabbarLink, ToolbarPane } from "konsta/react";
import { HUB_ICONS } from "@/components/shell/hub-icons";
import CountBadge from "@/components/shell/CountBadge";
import { EMPTY_SHELL_COUNTS, hubBadge, type ShellCounts } from "@/lib/shell-counts";
import { useRoleHubs, type ShellUser } from "@/components/shell/shared";
import { useLocale } from "@/lib/i18n/client";
import hubsDict from "@/i18n/hubs";
import type { Capabilities } from "@/lib/permissions";
import { activeHub } from "@/lib/hubs";
import { INSTANT_NAV_ATTR } from "@/lib/instant-nav";

/** Настоящий клик сразу после программного клика Konsta — дубль, отменить. */
export const DOUBLE_CLICK_WINDOW_MS = 1000;

export function blockNativeTabClick(isTrusted: boolean, now: number, syntheticAt: number): boolean {
  return isTrusted && now - syntheticAt < DOUBLE_CLICK_WINDOW_MS;
}

export default function BottomTabBar({
  caps,
  user,
  pendingPath = null,
  counts = EMPTY_SHELL_COUNTS,
}: {
  caps: Capabilities;
  user: ShellUser;
  /** Бейджи «ждущей работы» — сумма по разделам центра. */
  counts?: ShellCounts;
  /** Куда только что нажали — подсветить сразу, не дожидаясь сервера. */
  pendingPath?: string | null;
}) {
  const locale = useLocale();
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let syntheticAt = -Infinity;
    // Перехват на document (фаза захвата) — раньше, чем Konsta остановит событие.
    const onClick = (e: MouseEvent) => {
      const nav = navRef.current;
      if (!nav || !(e.target instanceof Node) || !nav.contains(e.target)) return;
      const now = performance.now();
      if (!e.isTrusted) {
        syntheticAt = now;
        return;
      }
      if (blockNativeTabClick(true, now, syntheticAt)) {
        e.preventDefault();
        syntheticAt = -Infinity;
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  const { hubs, placement, active: routeActive } = useRoleHubs(caps, user.role);
  const active = pendingPath ? activeHub(pendingPath, placement) : routeActive;
  const tabs = hubs.filter((h) => h.tab && h.href);

  return (
    <nav ref={navRef} aria-label={hubsDict[locale].hubNav} className="onyx-shell-chrome md:hidden" {...{ [INSTANT_NAV_ATTR]: "" }}>
      <Tabbar labels icons className="fixed! bottom-0 left-0 z-40">
        <ToolbarPane>
          {tabs.map((h) => {
            const on = h.key === active;
            const Icon = HUB_ICONS[h.key];
            const n = hubBadge(counts, h.sections.map((s) => s.href));
            return (
              <TabbarLink
                key={h.key}
                component={NextLink}
                linkProps={{ href: h.href, prefetch: true }}
                active={on}
                aria-current={on ? "page" : undefined}
                className="min-w-0 flex-1 px-1!"
                colors={{ textActiveIos: "text-honey-ink", textIos: "text-ink" }}
                icon={
                  <span className="relative inline-block">
                    <Icon active={on} />
                    <CountBadge n={n} className="absolute -right-2.5 -top-1" />
                  </span>
                }
                label={<span className="block max-w-full truncate">{h.label}</span>}
              />
            );
          })}
        </ToolbarPane>
      </Tabbar>
    </nav>
  );
}
