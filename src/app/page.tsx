// Главная (U1-B): 2–4 задачи роли со счётчиком — каждая ведёт в список,
// отфильтрованный ровно до этого набора (src/lib/home-tasks.ts). Разделы
// меню здесь больше не дублируются: они в боковом меню и в «Ещё».
// Блок «Заканчивается» — владелец и зав. складом (canSetMinStock), как был.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import { db } from "@/lib/db";
import { homeRoleOf, loadHomeTasks, type HomeTask } from "@/lib/home-tasks";
import { formatCurrencySummaryLine } from "@/lib/debts-ui";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import {
  formatStockQty,
  formatThreshold,
  loadLowStock,
  type LowStockItem,
} from "@/lib/min-stock";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import home from "@/i18n/home";

export const dynamic = "force-dynamic";

// Заголовок вкладки на языке интерфейса — образец для остальных страниц
// (docs/i18n.md): `export const metadata` → `generateMetadata` + getLocale().
export async function generateMetadata(): Promise<Metadata> {
  return { title: home[await getLocale()].metaTitle };
}

/** Подпись и вторая строка плитки. */
function taskTexts(
  t: HomeTask,
  locale: Locale,
  isManager: boolean,
): { label: string; sub: string | null } {
  const m = home[locale];
  if (t.key === "reservationsExpiring") {
    return {
      label: isManager ? m.myReservationsExpiring : m.task.reservationsExpiring,
      sub: m.reservationsHint,
    };
  }
  if (t.key === "debts") {
    const money = formatCurrencySummaryLine(t.money ?? [], locale);
    return { label: m.task.debts, sub: money ?? m.noDebts };
  }
  if (t.key === "salesToday") {
    // Q1 — сумма за сегодня (та же выборка, что итог истории продаж),
    // тем же видом, что «Долги» рядом; валюты раздельно, без продаж — пусто.
    return { label: m.task.salesToday, sub: formatCurrencySummaryLine(t.money ?? [], locale) };
  }
  return { label: m.task[t.key], sub: null };
}

export default async function Home() {
  const [caps, user, locale] = await Promise.all([
    getCapabilities(),
    getCurrentUser(),
    getLocale(),
  ]);
  // ТЗ №20 L (§13.2) — главная партнёра — каталог (без складских разделов).
  if (user?.role === "PARTNER") redirect("/katalog");
  const m = home[locale];
  const isManager = homeRoleOf(caps) === "manager";
  // ТЗ №20 C — блок «Заканчивается»: владелец и зав. складом (canSetMinStock).
  // Сбой расчёта не роняет главную — блок просто не показывается.
  const [tasks, lowStock] = await Promise.all([
    loadHomeTasks(db, { caps, actorId: user?.id ?? null }),
    caps.canSetMinStock
      ? loadLowStock(db).catch((e): LowStockItem[] => {
          console.warn("[home] loadLowStock:", e);
          return [];
        })
      : Promise.resolve([] as LowStockItem[]),
  ]);

  return (
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-8">
        <h1 className="text-display font-semibold text-ink">{m.title}</h1>
      </header>

      {tasks.length > 0 && (
        <section aria-labelledby="home-tasks" className="mb-8">
          <h2 id="home-tasks" className="sr-only">
            {m.tasksTitle}
          </h2>
          <ul className="grid max-w-5xl gap-3 sm:grid-cols-2">
            {tasks.map((t) => {
              const { label, sub } = taskTexts(t, locale, isManager);
              const attention = t.count > 0 && t.key === "needsCheck";
              return (
                <li key={t.key}>
                  <Link
                    href={t.href}
                    data-task={t.key}
                    className="flex min-h-[72px] items-center gap-4 rounded-card border border-line bg-marble px-4 py-3 transition-colors duration-150 hover:border-line-strong focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey-soft"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-semibold text-ink">{label}</span>
                      {sub && (
                        <span
                          className={
                            "tnum mt-0.5 block text-sm " +
                            (t.key === "debts" && t.count > 0 ? "text-carnelian" : "text-ink-2")
                          }
                        >
                          {sub}
                        </span>
                      )}
                    </span>
                    <span
                      data-count
                      className={
                        "tnum shrink-0 text-[28px] font-medium leading-9 " +
                        (t.count === 0
                          ? "text-ink-3"
                          : attention
                            ? "text-amber"
                            : "text-ink")
                      }
                    >
                      {t.count}
                    </span>
                    <svg
                      viewBox="0 0 24 24"
                      width="18"
                      height="18"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="shrink-0 text-ink-2"
                    >
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {lowStock.length > 0 && (
        <Card className="mb-8">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-ink">{m.lowStockTitle}</h2>
            <Badge variant="warning">{m.lowStockBadge}</Badge>
          </div>
          <p className="mt-1 text-sm text-ink-2">{m.lowStockHint}</p>
          <div className="onyx-table-wrap mt-3">
          <table className="onyx-table">
            <thead>
              <tr>
                <th className="py-2 pl-3 pr-2 font-medium">{m.colType}</th>
                <th className="py-2 pr-2 text-right font-medium">{m.colRemainder}</th>
                <th className="py-2 pr-3 text-right font-medium">{m.colThreshold}</th>
              </tr>
            </thead>
            <tbody>
              {lowStock.map((item) => (
                <tr key={item.stoneTypeId}>
                  <td className="py-2 pl-3 pr-2">
                    <Link
                      href={`/kamen/${item.stoneTypeId}`}
                      className="font-medium text-ink hover:text-gold-deep hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                    >
                      {item.name}
                    </Link>
                  </td>
                  <td className="tnum py-2 pr-2 text-right font-semibold text-warning">
                    {formatStockQty(item.free, item.threshold.unit, locale)}
                  </td>
                  <td className="tnum py-2 pr-3 text-right text-ink-2">
                    {formatThreshold(item.threshold, locale)}
                    {item.threshold.unit === "SLABS" ? ` ${m.slabsUnit}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
      )}

    </main>
  );
}
