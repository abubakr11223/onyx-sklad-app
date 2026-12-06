// F1 — страница центра роли (/hub/<центр>): куда ведёт вкладка нижней
// панели, если в центре больше одного раздела (src/lib/hubs.ts). Список iOS:
// сверху — задачи этого центра со счётчиком (те же запросы, что на главной,
// src/lib/home-tasks.ts — ничего нового в базу), ниже — разделы центра
// с описанием. Существующие адреса разделов не меняются.
//
// Только навигация: доступ к самим разделам проверяют их страницы.

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import { db } from "@/lib/db";
import { loadHomeTasks, homeRoleOf, type HomeTask } from "@/lib/home-tasks";
import { isHubKey, sectionOf } from "@/lib/hubs";
import { roleHubs } from "@/components/nav-items";
import { ListRow, ListSection, RowIcon } from "@/components/ui/List";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import NoAccess from "@/components/NoAccess";
import { getLocale } from "@/lib/i18n/server";
import hubsDict from "@/i18n/hubs";
import home from "@/i18n/home";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ hub: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ hub }, locale] = await Promise.all([params, getLocale()]);
  if (!isHubKey(hub)) return {};
  return { title: `${hubsDict[locale].hubs[hub].title} — Onyx` };
}

export default async function HubPage({ params }: Props) {
  const { hub: key } = await params;
  if (!isHubKey(key)) notFound();
  if (key === "today") redirect("/");

  const [caps, user, locale] = await Promise.all([
    getCapabilities(),
    getCurrentUser(),
    getLocale(),
  ]);
  const hub = roleHubs(caps, locale, user?.role ?? null).find((h) => h.key === key);
  if (!user || !hub) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  // Задачи центра: плитки главной, чей список лежит в разделе этого центра.
  // «Продажи сегодня» — сумма, а не дело: на странице центра не нужна.
  const sectionHrefs = hub.sections.map((s) => s.href);
  const tasks: HomeTask[] = homeRoleOf(caps)
    ? (
        await loadHomeTasks(db, { caps, actorId: user.id }).catch((e): HomeTask[] => {
          console.warn("[hub] loadHomeTasks:", e);
          return [];
        })
      ).filter(
        (t) =>
          t.key !== "salesToday" &&
          t.count > 0 &&
          sectionOf(t.href.split("?")[0], sectionHrefs) != null,
      )
    : [];
  const m = home[locale];
  const t = hubsDict[locale];
  // F2-C — главное действие центра (как «Новая продажа» на «Сегодня»):
  // одна большая кнопка, только если раздел есть у роли.
  const has = (href: string) => hub.sections.some((s) => s.href === href);
  const mainAction =
    key === "priemka" && has("/priemka")
      ? { href: "/priemka", label: m.acceptBatch }
      : key === "prodazhi" && has("/prodazha")
        ? { href: "/prodazha", label: m.newSale }
        : null;

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader title={hub.title} />

      {mainAction && (
        <div className="mb-8">
          <Link href={mainAction.href} className={buttonClass("primary", "lg", "w-full")}>
            {mainAction.label}
          </Link>
        </div>
      )}

      {tasks.length > 0 && (
        <ListSection id="hub-tasks" title={hubsDict[locale].hubs.today.title}>
          {tasks.map((task) => {
            const section = hub.sections.find((s) => s.href === sectionOf(task.href.split("?")[0], sectionHrefs));
            const Icon = section?.Icon;
            return (
              <ListRow
                key={task.key}
                href={task.href}
                media={Icon ? <RowIcon><Icon /></RowIcon> : undefined}
                title={task.key === "reservationsExpiring" && homeRoleOf(caps) === "manager" ? m.myReservationsExpiring : m.task[task.key]}
                after={<span className="font-semibold text-ink">{task.count}</span>}
                subtitle={task.key === "reservationsExpiring" ? m.reservationsHint : undefined}
              />
            );
          })}
        </ListSection>
      )}

      {hub.sections.length === 0 ? (
        <EmptyState title={t.sectionsTitle} />
      ) : (
        <ListSection id="hub-sections" title={t.sectionsTitle}>
          {hub.sections.map((s) => (
            <ListRow
              key={s.href}
              href={s.href}
              external={s.external}
              media={
                <RowIcon tone="ink">
                  <s.Icon />
                </RowIcon>
              }
              title={s.label}
              subtitle={s.description}
            />
          ))}
        </ListSection>
      )}
    </main>
  );
}
