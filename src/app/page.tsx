// Главная «Сегодня» (U1-B → F2-C, вид прототипа p3 ios-home).
//
// Сверху — дата заголовком секции и блок профиля (имя, роль; у владельца и
// менеджера — продажи и сумма за сегодня, у владельца — долги), под ним одна
// большая кнопка главного действия роли. Дальше — задачи роли
// (src/lib/home-tasks.ts): заголовок секции с числом и первые строки самого
// списка (src/app/_home/home-preview.ts). Число = число строк в списке, куда
// ведёт ссылка. Задачи без строк (0, «Требует проверки») — одним списком
// с числом справа, чтобы ни одна не пропала.
// Блок «Заканчивается» — владелец и зав. складом (canSetMinStock), как был.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import { db } from "@/lib/db";
import { homeRoleOf, loadHomeTasks, type HomeTask, type HomeTaskKey } from "@/lib/home-tasks";
import { formatCurrencySummaryLine } from "@/lib/debts-ui";
import MoneyLines from "@/components/ui/MoneyLines";
import PageHeader from "@/components/ui/PageHeader";
import SearchLauncher from "@/components/shell/SearchLauncher";
import { QR_ROLES } from "@/lib/hubs";
import { ListRow, ListSection } from "@/components/ui/List";
import { buttonClass } from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import { Avatar } from "@/components/shell/shared";
import hubsDict from "@/i18n/hubs";
import {
  formatStockQty,
  formatThreshold,
  loadLowStock,
  type LowStockItem,
} from "@/lib/min-stock";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import { roleLabel } from "@/lib/role-labels";
import home from "@/i18n/home";
import {
  loadHomePreviews,
  loadSalesToday,
  longToday,
  type PreviewRow,
} from "@/app/_home/home-preview";

export const dynamic = "force-dynamic";

// Заголовок вкладки на языке интерфейса — образец для остальных страниц
// (docs/i18n.md): `export const metadata` → `generateMetadata` + getLocale().
export async function generateMetadata(): Promise<Metadata> {
  return { title: home[await getLocale()].metaTitle };
}

/** Подпись задачи. */
function taskLabel(key: HomeTaskKey, locale: Locale, isManager: boolean): string {
  const m = home[locale];
  if (key === "reservationsExpiring" && isManager) return m.myReservationsExpiring;
  return m.task[key];
}

const AFTER_TONE: Record<NonNullable<PreviewRow["afterTone"]>, string> = {
  honey: "text-honey-ink",
  danger: "text-carnelian",
  muted: "text-ink-2",
};

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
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
  const role = homeRoleOf(caps);
  const isManager = role === "manager";
  const now = new Date();
  // ТЗ №20 C — блок «Заканчивается»: владелец и зав. складом (canSetMinStock).
  // Сбой расчёта не роняет главную — блок просто не показывается.
  const [tasks, lowStock, managerSales] = await Promise.all([
    loadHomeTasks(db, { caps, actorId: user?.id ?? null, now }),
    caps.canSetMinStock
      ? loadLowStock(db).catch((e): LowStockItem[] => {
          console.warn("[home] loadLowStock:", e);
          return [];
        })
      : Promise.resolve([] as LowStockItem[]),
    // p3 — у менеджера в блоке профиля «Продаж сегодня» и сумма (его продажи).
    isManager ? loadSalesToday(db, { caps, actorId: user?.id ?? null, now }) : Promise.resolve(null),
  ]);
  const previews = await loadHomePreviews(db, {
    caps,
    actorId: user?.id ?? null,
    tasks: tasks.filter((t) => t.key !== "salesToday"),
    locale,
    now,
    labels: { showroom: m.showroom, until: m.until, today: m.todayAt, overdue: m.overdue },
  });

  const sales = tasks.find((t) => t.key === "salesToday") ?? managerSales;
  const debts = tasks.find((t) => t.key === "debts");
  const listTasks: HomeTask[] = tasks.filter((t) => t.key !== "salesToday");
  // С превью — своя секция; без строк (0 или выборка без превью) — общий список.
  const withRows = listTasks.filter((t) => t.count > 0 && (previews[t.key]?.length ?? 0) > 0);
  // «Долги» без строк уже видны суммой в блоке профиля.
  const countOnly = listTasks.filter((t) => !withRows.includes(t) && t.key !== "debts");

  const mainAction = caps.canSell
    ? { href: "/prodazha", label: m.newSale }
    : caps.canManageWarehouse
      ? { href: "/priemka", label: m.acceptBatch }
      : null;

  const salesMoney = sales ? formatCurrencySummaryLine(sales.money ?? [], locale) : null;
  const debtsMoney = debts ? formatCurrencySummaryLine(debts.money ?? [], locale) : null;

  return (
    <main className="max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader title={hubsDict[locale].hubs.today.title} />
      {user && QR_ROLES.includes(user.role) && <SearchLauncher />}

      <div className="grid items-start gap-x-8 xl:grid-cols-2">
        <div className="min-w-0">
          {/* Дата — заголовком секции, блок профиля и деньги дня (p3). */}
          <ListSection id="home-me" title={longToday(now, locale)}>
            {user && (
              <ListRow
                media={<Avatar name={user.name} size={44} />}
                title={<span className="font-semibold">{user.name}</span>}
                subtitle={roleLabel(user.role, locale)}
              />
            )}
            {sales && (
              <ListRow
                href={sales.href}
                title={<span data-task="salesToday">{m.task.salesToday}</span>}
                after={<span data-count className="text-ink">{sales.count}</span>}
              />
            )}
            {sales && caps.canSeePrices && (
              <ListRow
                title={m.sum}
                after={<MoneyLines line={salesMoney} className="font-semibold text-ink" />}
              />
            )}
            {debts && (
              <ListRow
                href={debts.href}
                title={<span data-task="debts">{m.debtsTotal}</span>}
                subtitle={debts.count > 0 ? m.debtors(debts.count) : m.noDebts}
                after={
                  <span data-count className={debts.count > 0 ? "text-carnelian" : "text-ink-3"}>
                    <MoneyLines line={debtsMoney} />
                  </span>
                }
              />
            )}
          </ListSection>

          {mainAction && (
            <div className="mb-8">
              <Link href={mainAction.href} className={buttonClass("primary", "lg", "w-full gap-1.5")}>
                <PlusIcon />
                {mainAction.label}
              </Link>
            </div>
          )}

          {lowStock.length > 0 && (
            <ListSection
              id="home-low-stock"
              title={m.lowStockTitle}
              titleAfter={<Badge variant="warning">{m.lowStockBadge}</Badge>}
              footer={m.lowStockHint}
            >
              {lowStock.map((item) => (
                <ListRow
                  key={item.stoneTypeId}
                  href={`/kamen/${item.stoneTypeId}`}
                  title={item.name}
                  subtitle={
                    <span className="tnum">
                      {m.threshold(
                        formatThreshold(item.threshold, locale) +
                          (item.threshold.unit === "SLABS" ? ` ${m.slabsUnit}` : ""),
                      )}
                    </span>
                  }
                  after={
                    <span className="font-semibold text-amber">
                      {formatStockQty(item.free, item.threshold.unit, locale)}
                    </span>
                  }
                />
              ))}
            </ListSection>
          )}
        </div>

        <div className="min-w-0">
          {tasks.length > 0 && <h2 className="sr-only">{m.tasksTitle}</h2>}
          {withRows.map((t) => {
            const rows = previews[t.key] ?? [];
            return (
              <ListSection
                key={t.key}
                id={`home-task-${t.key}`}
                title={<span data-task={t.key}>{taskLabel(t.key, locale, isManager)}</span>}
                titleAfter={
                  <span data-count className={"tnum text-[17px] font-semibold " + (t.key === "needsCheck" ? "text-amber" : "text-ink-2")}>
                    {t.count}
                  </span>
                }
              >
                {rows.map((r) => (
                  <ListRow
                    key={r.id}
                    href={r.href}
                    title={<span className="font-semibold">{r.title}</span>}
                    subtitle={r.subtitle ?? undefined}
                    after={r.after ? <span className={AFTER_TONE[r.afterTone ?? "muted"]}>{r.after}</span> : undefined}
                  />
                ))}
                {t.count > rows.length && (
                  <ListRow href={t.href} tone="honey" title={m.showAll(t.count)} />
                )}
              </ListSection>
            );
          })}

          {countOnly.length > 0 && (
            <ListSection id="home-tasks" title={withRows.length > 0 ? m.allClear : undefined}>
              {countOnly.map((t) => (
                <ListRow
                  key={t.key}
                  href={t.href}
                  title={<span data-task={t.key}>{taskLabel(t.key, locale, isManager)}</span>}
                  subtitle={t.key === "reservationsExpiring" ? m.reservationsHint : undefined}
                  after={
                    <span
                      data-count
                      className={
                        "font-semibold " +
                        (t.count === 0 ? "text-ink-3" : t.key === "needsCheck" ? "text-amber" : "text-ink")
                      }
                    >
                      {t.count}
                    </span>
                  }
                />
              ))}
            </ListSection>
          )}
        </div>
      </div>
    </main>
  );
}
