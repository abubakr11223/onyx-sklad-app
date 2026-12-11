"use client";

// F1 — общее для частей оболочки (боковое меню, нижняя панель, верхняя
// панель, лист профиля): центры роли на текущем языке и аватар.

import { useMemo } from "react";
import { usePathname } from "next/navigation";
import { hubPlacement, roleHubs, type RoleHub } from "@/components/nav-items";
import { activeHub, type HubKey, type HubPlacement } from "@/lib/hubs";
import { useLocale } from "@/lib/i18n/client";
import type { Capabilities, Role } from "@/lib/permissions";

export type ShellUser = {
  name: string;
  role: Role;
  /** Название настраиваемой роли; пусто — показываем подпись базовой. */
  roleName?: string | null;
};

/** Центры роли, раскладка и активный центр для текущего адреса. */
export function useRoleHubs(
  caps: Capabilities,
  role: Role | null | undefined,
): { hubs: RoleHub[]; placement: HubPlacement[]; active: HubKey | null; pathname: string } {
  const locale = useLocale();
  const pathname = usePathname() ?? "/";
  const hubs = useMemo(() => roleHubs(caps, locale, role), [caps, locale, role]);
  const placement = useMemo(() => hubPlacement(hubs), [hubs]);
  return { hubs, placement, active: activeHub(pathname, placement), pathname };
}

/** Инициалы: «Бек Алиев» → «БА», «Ali» → «A». */
export function initials(name: string): string {
  const parts = name
    .replace(/["«»]/g, "")
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w));
  return parts
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

/** Круглый аватар с инициалами (как контакт iOS). */
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      className="grid shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#b5ac9f] to-[#8f867a] font-semibold text-white dark:from-[#5a5148] dark:to-[#4a423a]"
    >
      {initials(name) || "·"}
    </span>
  );
}
