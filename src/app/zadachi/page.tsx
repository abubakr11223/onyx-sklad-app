// Тендер ТЗ T-11 (§4.7.3) — «Задачи»: вкладки «Сегодня / Просрочено /
// Неделя / Все» и месячный календарь. Владелец видит все задачи (фильтр по
// исполнителю), менеджер — свои. Данные и правила — src/lib/manager-tasks.ts.

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { todayTashkentISO } from "@/lib/datetime";
import {
  TASK_TABS,
  countTaskTabs,
  isTaskTab,
  isYmd,
  listTaskAssignees,
  listTasks,
  listTasksInRange,
  monthGrid,
  monthRange,
  parseMonth,
  parseTaskStatus,
  TASK_STATUSES,
  shiftMonth,
  taskYmd,
  type TaskListItem,
  type TaskStatus,
  type TaskTab,
} from "@/lib/manager-tasks";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import EmptyState from "@/components/ui/EmptyState";
import PageHeader from "@/components/ui/PageHeader";
import Tabs from "@/components/ui/Tabs";
import { ListSection } from "@/components/ui/List";
import { buttonClass } from "@/components/ui/Button";
import FilterSelect from "@/app/_ui-office/FilterSelect";
import { MoreLink, SearchBar } from "@/app/_ui-office/ios";
import common from "@/i18n/common";
import zadachi from "@/i18n/zadachi";
import { TaskRow } from "./TaskRows";
import ScrollTabs from "./ScrollTabs";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: zadachi[await getLocale()].metaTitle };
}

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

const MAIN = "max-w-[760px] p-4 pb-12 md:p-6 xl:p-8";

export default async function ZadachiPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  if (!caps.canSeeClients) {
    return (
      <main className={MAIN}>
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const locale = await getLocale();
  const t = zadachi[locale];
  const c = common[locale];
  const now = new Date();
  const actorId = await currentActorId();
  const actor = { canSeeAllClients: caps.canSeeAllClients, actorId };

  const rawTab = first(sp.tab);
  const view: TaskTab | "calendar" =
    rawTab === "calendar" ? "calendar" : isTaskTab(rawTab) ? rawTab : "today";
  const assigneeId = caps.canSeeAllClients ? first(sp.assignee) : "";
  const q = first(sp.q).slice(0, 100);
  const status = parseTaskStatus(first(sp.status));
  const okCode = first(sp.ok);
  const errCode = first(sp.err);
  const okText = (t.ok as Record<string, string>)[okCode];
  const errText = (t.errors as Record<string, string>)[errCode];

  const [counts, assignees] = await Promise.all([
    countTaskTabs(db, {
      actor,
      now,
      assigneeId: assigneeId || undefined,
      q: q || undefined,
    }),
    caps.canSeeAllClients ? listTaskAssignees(db) : Promise.resolve([]),
  ]);

  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = {
      tab: view === "today" ? undefined : view,
      assignee: assigneeId || undefined,
      q: view === "calendar" ? undefined : q || undefined,
      status: view === "all" && status !== "open" ? status : undefined,
      ...over,
    };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return `/zadachi${s ? `?${s}` : ""}`;
  };
  // Куда вернуться после «выполнено»: тот же экран (без курсора страницы).
  const back = href(
    view === "calendar"
      ? { month: first(sp.month) || undefined, day: first(sp.day) || undefined }
      : {},
  );

  return (
    <main className={MAIN}>
      <PageHeader
        title={t.title}
        actions={
          <Link href="/zadachi/new" className={buttonClass("primary", "md")}>
            {t.addTask}
          </Link>
        }
      />

      {okText && (
        <Alert variant="success" className="mb-4">
          {okText}
        </Alert>
      )}
      {errText && (
        <Alert variant="danger" className="mb-4">
          {errText}
        </Alert>
      )}

      <div className="mb-4">
        <ScrollTabs key={view}>
          <Tabs
            label={t.tabsLabel}
            items={[
              ...TASK_TABS.map((tab) => ({
                href: href({ tab: tab === "today" ? undefined : tab }),
                label: t.tabs[tab],
                active: view === tab,
                count: tab === "all" ? null : counts[tab],
              })),
              {
                href: href({ tab: "calendar" }),
                label: t.tabs.calendar,
                active: view === "calendar",
              },
            ]}
          />
        </ScrollTabs>
      </div>

      {view !== "calendar" ? (
        // GET-форма: поиск + меню фильтров (выбор сразу применяется).
        <form role="search" className="mb-5 flex flex-col gap-3">
          {view !== "today" && <input type="hidden" name="tab" value={view} />}
          <SearchBar
            id="q"
            defaultValue={q}
            placeholder={t.searchPlaceholder}
            label={c.search}
            submitLabel={t.find}
          />
          {(view === "all" ||
            (caps.canSeeAllClients && assignees.length > 0)) && (
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
              {view === "all" && (
                <FilterSelect
                  id="status"
                  name="status"
                  label={t.status}
                  defaultValue={status}
                  active={status !== "open"}
                >
                  {TASK_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {t.statuses[st]}
                    </option>
                  ))}
                </FilterSelect>
              )}
              {caps.canSeeAllClients && assignees.length > 0 && (
                <AssigneeSelect
                  assignees={assignees}
                  assigneeId={assigneeId}
                  label={t.assignee}
                  allLabel={t.allAssignees}
                />
              )}
            </div>
          )}
        </form>
      ) : (
        caps.canSeeAllClients &&
        assignees.length > 0 && (
          <form className="mb-5 flex gap-2">
            <input type="hidden" name="tab" value="calendar" />
            {first(sp.month) && (
              <input type="hidden" name="month" value={first(sp.month)} />
            )}
            <AssigneeSelect
              assignees={assignees}
              assigneeId={assigneeId}
              label={t.assignee}
              allLabel={t.allAssignees}
            />
          </form>
        )
      )}

      {view === "calendar" ? (
        <CalendarView
          sp={sp}
          now={now}
          actor={actor}
          assigneeId={assigneeId}
          locale={locale}
          href={href}
          back={back}
        />
      ) : (
        <TabList
          tab={view}
          cursor={first(sp.after) || null}
          now={now}
          actor={actor}
          assigneeId={assigneeId}
          q={q}
          status={status}
          locale={locale}
          href={href}
          back={back}
          showMore={c.showMore}
        />
      )}
    </main>
  );
}

type Actor = { canSeeAllClients: boolean; actorId: string | null };

function AssigneeSelect({
  assignees,
  assigneeId,
  label,
  allLabel,
}: {
  assignees: { id: string; name: string }[];
  assigneeId: string;
  label: string;
  allLabel: string;
}) {
  return (
    <FilterSelect
      id="assignee"
      name="assignee"
      label={label}
      defaultValue={assigneeId}
      active={Boolean(assigneeId)}
    >
      <option value="">{allLabel}</option>
      {assignees.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </FilterSelect>
  );
}
type Href = (over: Record<string, string | undefined>) => string;

async function TabList({
  tab,
  cursor,
  now,
  actor,
  assigneeId,
  q,
  status,
  locale,
  href,
  back,
  showMore,
}: {
  tab: TaskTab;
  cursor: string | null;
  now: Date;
  actor: Actor;
  assigneeId: string;
  q: string;
  status: TaskStatus;
  locale: "ru" | "uz";
  href: Href;
  back: string;
  showMore: string;
}) {
  const t = zadachi[locale];
  const page = await listTasks(db, {
    actor,
    tab,
    now,
    assigneeId: assigneeId || undefined,
    q: q || undefined,
    status,
    cursor,
  });
  if (page.items.length === 0) {
    const filtered = Boolean(
      q || assigneeId || (tab === "all" && status !== "open"),
    );
    return filtered ? (
      <EmptyState
        title={t.nothingFound}
        action={
          <Link
            href={href({
              q: undefined,
              assignee: undefined,
              status: undefined,
              after: undefined,
            })}
            className={buttonClass("secondary", "md")}
          >
            {t.resetFilters}
          </Link>
        }
      />
    ) : (
      <EmptyState
        title={tab === "all" ? t.emptyTitle.all : t.emptyTitle[tab]}
        action={
          <Link href="/zadachi/new" className={buttonClass("secondary", "md")}>
            {t.addTask}
          </Link>
        }
      />
    );
  }
  return (
    <>
      <ListSection>
        {page.items.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            now={now}
            locale={locale}
            back={back}
            showAssignee={actor.canSeeAllClients}
          />
        ))}
      </ListSection>
      {page.nextCursor && (
        <MoreLink href={href({ after: page.nextCursor })}>{showMore}</MoreLink>
      )}
    </>
  );
}

async function CalendarView({
  sp,
  now,
  actor,
  assigneeId,
  locale,
  href,
  back,
}: {
  sp: SP;
  now: Date;
  actor: Actor;
  assigneeId: string;
  locale: "ru" | "uz";
  href: Href;
  back: string;
}) {
  const t = zadachi[locale];
  const month = parseMonth(first(sp.month), now);
  const today = todayTashkentISO(now);
  const dayRaw = first(sp.day);
  const day =
    isYmd(dayRaw) && dayRaw.startsWith(month)
      ? dayRaw
      : today.startsWith(month)
        ? today
        : null;
  const { start, end } = monthRange(month);
  const tasks = await listTasksInRange(db, {
    actor,
    start,
    end,
    now,
    assigneeId: assigneeId || undefined,
  });
  const byDay = new Map<string, TaskListItem[]>();
  for (const task of tasks) {
    const k = taskYmd(task.dueAt);
    byDay.set(k, [...(byDay.get(k) ?? []), task]);
  }
  const [y, m] = month.split("-").map(Number);
  const weeks = monthGrid(month);
  const dayTasks = day ? (byDay.get(day) ?? []) : [];
  const dayLabel = day
    ? `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`
    : "";
  const navBtn =
    "grid size-11 place-items-center rounded-full text-honey-ink active:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40";

  return (
    <>
      <section
        className="mb-6 rounded-card bg-marble p-3 md:p-4"
        aria-label={`${t.months[m - 1]} ${y}`}
      >
        <div className="mb-2 flex items-center justify-between">
          <Link
            href={href({ tab: "calendar", month: shiftMonth(month, -1) })}
            className={navBtn}
            aria-label={t.prevMonth}
          >
            <svg
              viewBox="0 0 24 24"
              width={22}
              height={22}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </Link>
          <h2 className="text-[17px] font-semibold text-ink">
            {t.months[m - 1]} {y}
          </h2>
          <Link
            href={href({ tab: "calendar", month: shiftMonth(month, 1) })}
            className={navBtn}
            aria-label={t.nextMonth}
          >
            <svg
              viewBox="0 0 24 24"
              width={22}
              height={22}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </Link>
        </div>
        <table className="w-full table-fixed border-collapse text-center">
          <thead>
            <tr>
              {t.weekdays.map((w) => (
                <th
                  key={w}
                  scope="col"
                  className="pb-1 text-[13px] font-medium text-ink-2"
                >
                  {w}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week, wi) => (
              <tr key={wi}>
                {week.map((d, di) => {
                  if (!d) return <td key={di} />;
                  const list = byDay.get(d) ?? [];
                  const open = list.filter((x) => x.doneAt == null);
                  const overdue = open.some((x) => x.overdue);
                  const selected = d === day;
                  const isToday = d === today;
                  return (
                    <td key={d} className="p-0.5">
                      <Link
                        href={href({ tab: "calendar", month, day: d })}
                        aria-current={selected ? "date" : undefined}
                        aria-label={`${d.slice(8, 10)}.${d.slice(5, 7)}${list.length ? ` — ${t.tasksCount(list.length)}` : ""}`}
                        className={[
                          "flex min-h-12 flex-col items-center justify-center rounded-field text-[15px] leading-5 tnum md:min-h-14",
                          "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 active:opacity-60",
                          selected
                            ? "bg-honey font-semibold text-on-gold"
                            : isToday
                              ? "font-semibold text-honey-ink"
                              : "text-ink",
                        ].join(" ")}
                      >
                        <span>{Number(d.slice(8, 10))}</span>
                        {/* Число открытых задач дня; все выполнены — общее число серым. */}
                        <span
                          aria-hidden="true"
                          className={[
                            "mt-0.5 min-h-4 text-[11px] font-semibold leading-4 tnum",
                            list.length === 0
                              ? "invisible"
                              : selected
                                ? "text-on-gold"
                                : overdue
                                  ? "text-carnelian"
                                  : open.length > 0
                                    ? "text-honey-ink"
                                    : "text-ink-3",
                          ].join(" ")}
                        >
                          {open.length || list.length}
                        </span>
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {day &&
        (dayTasks.length === 0 ? (
          <EmptyState
            title={t.noDayTasks}
            action={
              <Link
                href={`/zadachi/new?date=${day}`}
                className={buttonClass("secondary", "md")}
              >
                {t.addTask}
              </Link>
            }
          />
        ) : (
          <ListSection
            title={t.dayTasks(dayLabel)}
            titleAfter={
              <Link
                href={`/zadachi/new?date=${day}`}
                className="text-honey-ink"
              >
                {t.addTaskShort}
              </Link>
            }
          >
            {dayTasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                now={now}
                locale={locale}
                back={back}
                showAssignee={actor.canSeeAllClients}
              />
            ))}
          </ListSection>
        ))}
    </>
  );
}
