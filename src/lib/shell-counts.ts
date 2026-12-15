// Числа оболочки (колокольчик и бейджи меню) — чистый модуль без БД:
// его импортируют и клиентские части оболочки, и сервер (src/lib/nav-badges.ts).

/** Пункты меню с бейджем «ждущей работы». */
export const NAV_BADGE_HREFS = ["/fotozapros", "/otgruzki", "/zayavki", "/zadachi"] as const;
export type NavBadgeHref = (typeof NAV_BADGE_HREFS)[number];

export interface ShellCounts {
  unread: number;
  /** href пункта меню → число (только > 0 и только видимые роли). */
  sections: Partial<Record<NavBadgeHref, number>>;
}

export const EMPTY_SHELL_COUNTS: ShellCounts = { unread: 0, sections: {} };

/** Адрес, с которого оболочка берёт числа (GET, JSON ShellCounts). */
export const SHELL_COUNTS_URL = "/api/uvedomleniya/count";

/** «99+» для узкого бейджа. */
export function badgeText(n: number): string {
  return n > 99 ? "99+" : String(n);
}

/** Число на пункте меню (0 — бейджа нет). */
export function sectionBadge(counts: ShellCounts, href: string): number {
  return (counts.sections as Record<string, number | undefined>)[href] ?? 0;
}

/** Сумма бейджей разделов центра — точка на вкладке нижней панели. */
export function hubBadge(counts: ShellCounts, sectionHrefs: readonly string[]): number {
  return sectionHrefs.reduce((s, h) => s + sectionBadge(counts, h), 0);
}

/** Ответ API → ShellCounts (мусор → нули). */
export function parseShellCounts(raw: unknown): ShellCounts {
  if (!raw || typeof raw !== "object") return EMPTY_SHELL_COUNTS;
  const o = raw as { unread?: unknown; sections?: unknown };
  const unread = typeof o.unread === "number" && o.unread > 0 ? Math.floor(o.unread) : 0;
  const sections: ShellCounts["sections"] = {};
  if (o.sections && typeof o.sections === "object") {
    for (const h of NAV_BADGE_HREFS) {
      const v = (o.sections as Record<string, unknown>)[h];
      if (typeof v === "number" && v > 0) sections[h] = Math.floor(v);
    }
  }
  return { unread, sections };
}
