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

import NextLink from "next/link";
import { Tabbar, TabbarLink, ToolbarPane } from "konsta/react";
import { HUB_ICONS } from "@/components/shell/hub-icons";
import { useRoleHubs, type ShellUser } from "@/components/shell/shared";
import { useLocale } from "@/lib/i18n/client";
import hubsDict from "@/i18n/hubs";
import type { Capabilities } from "@/lib/permissions";

export default function BottomTabBar({ caps, user }: { caps: Capabilities; user: ShellUser }) {
  const locale = useLocale();
  const { hubs, active } = useRoleHubs(caps, user.role);
  const tabs = hubs.filter((h) => h.tab && h.href);

  return (
    <nav aria-label={hubsDict[locale].hubNav} className="onyx-shell-chrome md:hidden">
      <Tabbar labels icons className="fixed! bottom-0 left-0 z-40">
        <ToolbarPane>
          {tabs.map((h) => {
            const on = h.key === active;
            const Icon = HUB_ICONS[h.key];
            return (
              <TabbarLink
                key={h.key}
                component={NextLink}
                linkProps={{ href: h.href }}
                active={on}
                aria-current={on ? "page" : undefined}
                className="min-w-0 flex-1 px-1!"
                colors={{ textActiveIos: "text-honey-ink", textIos: "text-ink" }}
                icon={<Icon active={on} />}
                label={<span className="block max-w-full truncate">{h.label}</span>}
              />
            );
          })}
        </ToolbarPane>
      </Tabbar>
    </nav>
  );
}
