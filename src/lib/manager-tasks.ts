// Тендер ТЗ T-11 (§4.7.3) — задачи менеджеров и календарь (/zadachi).
//
// Кто что видит (как клиенты, canSeeAllClients):
//   • владелец — все задачи, может назначить любому менеджеру (или себе);
//   • менеджер — только задачи, назначенные ему; ставит задачи только себе.
// Править / отметить / удалить задачу может владелец, исполнитель или автор.
//
// Вкладки (Ташкент, UTC+5 без перехода на летнее время):
//   • «Сегодня»    — открытые со сроком сегодня;
//   • «Просрочено» — открытые, срок уже прошёл (сегодняшняя на 09:00 в 14:00
//                    — и «сегодня», и «просрочено»: это нормально);
//   • «Неделя»     — открытые со сроком от начала сегодня до конца 7-го дня;
//   • «Все»        — все, свежие сроки сверху.
// Журнал: TASK_CREATE при создании, TASK_DONE при отметке «выполнено».
// Напоминание в Telegram — src/lib/task-reminders.ts (поле remindedAt).

import type { Prisma, PrismaClient } from "@prisma/client";
import { todayTashkentISO } from "@/lib/datetime";
import { clientVisibleWhere } from "@/lib/clients";
import { createOnce } from "@/lib/mutation-once";
import type { Locale } from "@/lib/i18n/locale";
import zadachi from "@/i18n/zadachi";

type Db = PrismaClient;

export const TASK_TABS = ["today", "overdue", "week", "all"] as const;
export type TaskTab = (typeof TASK_TABS)[number];

export function isTaskTab(v: unknown): v is TaskTab {
  return typeof v === "string" && (TASK_TABS as readonly string[]).includes(v);
}

export const TASK_PAGE_SIZE = 50;
export const TASK_CREATE_MUTATION_KIND = "TASK_CREATE";
/** Время по умолчанию, если в форме указали только дату. */
export const DEFAULT_DUE_TIME = "18:00";

// ───────────────────────── Даты (Ташкент) ─────────────────────────

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isYmd(v: string): boolean {
  const m = YMD_RE.exec(v);
  if (!m) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Начало ташкентского дня YYYY-MM-DD как мгновение. */
export function tashkentDayStart(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000+05:00`);
}

/** YYYY-MM-DD + n дней (календарно). */
export function addDaysYmd(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Дата и время из формы (Ташкент) → мгновение. */
export function tashkentDateTime(ymd: string, hm: string): Date {
  return new Date(`${ymd}T${hm}:00.000+05:00`);
}

/** Мгновение → значения <input type="date"> / <input type="time"> (Ташкент). */
export function taskDueInputs(d: Date): { date: string; time: string } {
  const shifted = new Date(d.getTime() + 5 * 3600_000);
  return { date: shifted.toISOString().slice(0, 10), time: shifted.toISOString().slice(11, 16) };
}

/** «14:30» по Ташкенту. */
export function tashkentHm(d: Date): string {
  return taskDueInputs(d).time;
}

/** Окно вкладки: [from, to) по сроку + только открытые. «Все» — без окна. */
export function taskTabWhere(tab: TaskTab, now: Date): Prisma.ManagerTaskWhereInput {
  const today = todayTashkentISO(now);
  const start = tashkentDayStart(today);
  switch (tab) {
    case "today":
      return { doneAt: null, dueAt: { gte: start, lt: tashkentDayStart(addDaysYmd(today, 1)) } };
    case "overdue":
      return { doneAt: null, dueAt: { lt: now } };
    case "week":
      return { doneAt: null, dueAt: { gte: start, lt: tashkentDayStart(addDaysYmd(today, 7)) } };
    case "all":
      return {};
  }
}

/** Статус во вкладке «Все»: открытые (по умолчанию) или выполненные. */
export const TASK_STATUSES = ["open", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export function parseTaskStatus(v: unknown): TaskStatus {
  return v === "done" ? "done" : "open";
}

function taskStatusWhere(tab: TaskTab, status: TaskStatus | undefined): Prisma.ManagerTaskWhereInput {
  if (tab !== "all") return {};
  return status === "done" ? { doneAt: { not: null } } : { doneAt: null };
}

/**
 * Порядок: открытые — ближайший срок первым (просроченные сверху);
 * выполненные («Все» → «Выполненные») — свежие сверху.
 */
function tabOrderDesc(tab: TaskTab, status: TaskStatus | undefined): boolean {
  return tab === "all" && status === "done";
}

/** Поиск по названию, комментарию и имени клиента (без регистра). */
export function taskSearchWhere(q: string | undefined): Prisma.ManagerTaskWhereInput {
  const s = (q ?? "").trim().slice(0, 100);
  if (!s) return {};
  return {
    OR: [
      { title: { contains: s, mode: "insensitive" } },
      { comment: { contains: s, mode: "insensitive" } },
      { client: { is: { name: { contains: s, mode: "insensitive" } } } },
    ],
  };
}

// ───────────────────────── Область видимости ─────────────────────────

export type TaskActor = { canSeeAllClients: boolean; actorId: string | null };

/** Владелец — все; менеджер — назначенные ему; без сессии — ничего. */
export function taskScopeWhere(a: TaskActor): Prisma.ManagerTaskWhereInput {
  if (a.canSeeAllClients) return {};
  return { assigneeId: a.actorId ?? "__no_actor__" };
}

/** Править/отметить/удалить: владелец, исполнитель или автор. */
export function canManageTask(
  task: { assigneeId: string; createdById: string },
  a: TaskActor,
): boolean {
  if (a.canSeeAllClients) return true;
  if (!a.actorId) return false;
  return task.assigneeId === a.actorId || task.createdById === a.actorId;
}

// ───────────────────────── Календарь ─────────────────────────

/** ?month=YYYY-MM → тот же месяц; мусор → текущий (Ташкент). */
export function parseMonth(raw: string | null | undefined, now: Date): string {
  const s = (raw ?? "").trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return s;
  return todayTashkentISO(now).slice(0, 7);
}

export function shiftMonth(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Границы месяца как мгновения: [начало 1-го, начало 1-го следующего). */
export function monthRange(ym: string): { start: Date; end: Date } {
  return { start: tashkentDayStart(`${ym}-01`), end: tashkentDayStart(`${shiftMonth(ym, 1)}-01`) };
}

/**
 * Сетка месяца: недели с понедельника, дни YYYY-MM-DD; клетки вне месяца —
 * null. 4–6 строк по 7.
 */
export function monthGrid(ym: string): (string | null)[][] {
  const first = `${ym}-01`;
  const dow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // пн = 0
  const next = `${shiftMonth(ym, 1)}-01`;
  const days: (string | null)[] = Array.from({ length: dow }, () => null);
  for (let d = first; d < next; d = addDaysYmd(d, 1)) days.push(d);
  while (days.length % 7 !== 0) days.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return weeks;
}

/** День задачи по Ташкенту (для раскладки по клеткам календаря). */
export function taskYmd(d: Date): string {
  return taskDueInputs(d).date;
}

// ───────────────────────── Валидатор формы ─────────────────────────

export type TaskFormInput = {
  title?: string;
  comment?: string;
  dueDate?: string;
  dueTime?: string;
  assigneeId?: string;
  clientId?: string;
};

export type ValidTask = {
  title: string;
  comment: string | null;
  dueAt: Date;
  assigneeId: string;
  clientId: string | null;
};

export function validateTaskInput(
  input: TaskFormInput,
  ctx: { canAssignOthers: boolean; actorId: string; locale?: Locale },
): { ok: true; data: ValidTask } | { ok: false; errors: Record<string, string> } {
  const t = zadachi[ctx.locale ?? "ru"].v;
  const errors: Record<string, string> = {};

  const title = (input.title ?? "").trim().replace(/\s+/g, " ");
  if (!title) errors.title = t.titleRequired;
  else if (title.length > 200) errors.title = t.titleLong;

  const comment = (input.comment ?? "").trim().slice(0, 2000) || null;

  const date = (input.dueDate ?? "").trim();
  const timeRaw = (input.dueTime ?? "").trim();
  if (!date) errors.dueDate = t.dateRequired;
  else if (!isYmd(date)) errors.dueDate = t.dateInvalid;
  const time = timeRaw || DEFAULT_DUE_TIME;
  if (!HM_RE.test(time)) errors.dueTime = t.timeInvalid;

  // Менеджер ставит задачи только себе (поле из формы игнорируется).
  const wanted = (input.assigneeId ?? "").trim();
  const assigneeId = ctx.canAssignOthers && wanted ? wanted : ctx.actorId;

  const clientId = (input.clientId ?? "").trim() || null;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: { title, comment, dueAt: tashkentDateTime(date, time), assigneeId, clientId },
  };
}

// ───────────────────────── Список ─────────────────────────

export type TaskListItem = {
  id: string;
  title: string;
  comment: string | null;
  dueAt: Date;
  doneAt: Date | null;
  overdue: boolean;
  assigneeId: string;
  assigneeName: string;
  createdById: string;
  clientId: string | null;
  clientName: string | null;
};

const taskSelect = {
  id: true,
  title: true,
  comment: true,
  dueAt: true,
  doneAt: true,
  assigneeId: true,
  createdById: true,
  clientId: true,
  assignee: { select: { name: true } },
  client: { select: { name: true } },
} satisfies Prisma.ManagerTaskSelect;

type TaskRow = Prisma.ManagerTaskGetPayload<{ select: typeof taskSelect }>;

function mapTask(r: TaskRow, now: Date): TaskListItem {
  return {
    id: r.id,
    title: r.title,
    comment: r.comment,
    dueAt: r.dueAt,
    doneAt: r.doneAt,
    overdue: r.doneAt == null && r.dueAt.getTime() < now.getTime(),
    assigneeId: r.assigneeId,
    assigneeName: r.assignee.name,
    createdById: r.createdById,
    clientId: r.clientId,
    clientName: r.client?.name ?? null,
  };
}

/** Курсор `${dueAt ISO}_${id}`; id — cuid без «_». */
export function encodeTaskCursor(c: { dueAt: Date; id: string }): string {
  return `${c.dueAt.toISOString()}_${c.id}`;
}

export function parseTaskCursor(raw: string | null | undefined): { dueAt: Date; id: string } | null {
  if (!raw) return null;
  const i = raw.lastIndexOf("_");
  if (i <= 0) return null;
  const dueAt = new Date(raw.slice(0, i));
  const id = raw.slice(i + 1);
  if (Number.isNaN(dueAt.getTime()) || !id) return null;
  return { dueAt, id };
}

export function taskListWhere(args: {
  actor: TaskActor;
  tab: TaskTab;
  now: Date;
  assigneeId?: string;
  clientId?: string;
  status?: TaskStatus;
  q?: string;
  cursor?: { dueAt: Date; id: string } | null;
}): Prisma.ManagerTaskWhereInput {
  const and: Prisma.ManagerTaskWhereInput[] = [
    taskScopeWhere(args.actor),
    taskTabWhere(args.tab, args.now),
    taskStatusWhere(args.tab, args.status),
    taskSearchWhere(args.q),
  ];
  if (args.assigneeId && args.actor.canSeeAllClients) and.push({ assigneeId: args.assigneeId });
  if (args.clientId) and.push({ clientId: args.clientId });
  if (args.cursor) {
    const desc = tabOrderDesc(args.tab, args.status);
    const op = desc ? "lt" : "gt";
    and.push({
      OR: [
        { dueAt: { [op]: args.cursor.dueAt } },
        { dueAt: args.cursor.dueAt, id: { [op]: args.cursor.id } },
      ],
    });
  }
  return { AND: and.filter((w) => Object.keys(w).length > 0) };
}

export async function listTasks(
  db: Db,
  args: {
    actor: TaskActor;
    tab: TaskTab;
    now: Date;
    assigneeId?: string;
    clientId?: string;
    status?: TaskStatus;
    q?: string;
    cursor?: string | null;
    take?: number;
  },
): Promise<{ items: TaskListItem[]; nextCursor: string | null }> {
  const take = Math.min(200, Math.max(1, args.take ?? TASK_PAGE_SIZE));
  if (args.cursor && !parseTaskCursor(args.cursor)) return { items: [], nextCursor: null };
  const dir = tabOrderDesc(args.tab, args.status) ? "desc" : "asc";
  const rows = await db.managerTask.findMany({
    where: taskListWhere({ ...args, cursor: parseTaskCursor(args.cursor) }),
    orderBy: [{ dueAt: dir }, { id: dir }],
    take: take + 1,
    select: taskSelect,
  });
  const page = rows.slice(0, take);
  const last = page.at(-1);
  return {
    items: page.map((r) => mapTask(r, args.now)),
    nextCursor: rows.length > take && last ? encodeTaskCursor(last) : null,
  };
}

/** Задачи месяца для календаря (все — и открытые, и выполненные). */
export async function listTasksInRange(
  db: Db,
  args: { actor: TaskActor; start: Date; end: Date; now: Date; assigneeId?: string },
): Promise<TaskListItem[]> {
  const and: Prisma.ManagerTaskWhereInput[] = [
    taskScopeWhere(args.actor),
    { dueAt: { gte: args.start, lt: args.end } },
  ];
  if (args.assigneeId && args.actor.canSeeAllClients) and.push({ assigneeId: args.assigneeId });
  const rows = await db.managerTask.findMany({
    where: { AND: and.filter((w) => Object.keys(w).length > 0) },
    orderBy: [{ dueAt: "asc" }, { id: "asc" }],
    take: 1000,
    select: taskSelect,
  });
  return rows.map((r) => mapTask(r, args.now));
}

/** Счётчики вкладок (одна выборка на вкладку, только count). */
export async function countTaskTabs(
  db: Db,
  args: { actor: TaskActor; now: Date; assigneeId?: string; status?: TaskStatus; q?: string },
): Promise<Record<TaskTab, number>> {
  const counts = await Promise.all(
    TASK_TABS.map((tab) => db.managerTask.count({ where: taskListWhere({ ...args, tab }) })),
  );
  return Object.fromEntries(TASK_TABS.map((tab, i) => [tab, counts[i]])) as Record<TaskTab, number>;
}

/** Просроченные открытые задачи (главная менеджера, сводка). */
export function overdueTasksWhere(actor: TaskActor, now: Date): Prisma.ManagerTaskWhereInput {
  return taskListWhere({ actor, tab: "overdue", now });
}

export async function countOverdueTasks(db: Db, args: { actor: TaskActor; now: Date }): Promise<number> {
  return db.managerTask.count({ where: overdueTasksWhere(args.actor, args.now) });
}

/** Кому владелец может назначить задачу: активные менеджеры и владельцы. */
export async function listTaskAssignees(db: Db): Promise<{ id: string; name: string }[]> {
  return db.user.findMany({
    where: { isActive: true, role: { in: ["MANAGER", "OWNER"] } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
    take: 200,
  });
}

// ───────────────────────── Запись ─────────────────────────

export type TaskWriteError = "not_found" | "forbidden" | "bad_assignee" | "bad_client";

/** Исполнитель — активный менеджер/владелец; клиент — существует и виден автору. */
async function checkRefs(
  db: Db,
  data: ValidTask,
  actor: TaskActor,
  prevClientId: string | null = null,
): Promise<TaskWriteError | null> {
  const assignee = await db.user.findFirst({
    where: { id: data.assigneeId, isActive: true, role: { in: ["MANAGER", "OWNER"] } },
    select: { id: true },
  });
  if (!assignee) return "bad_assignee";
  // Клиента, которого привязал владелец, менеджер может не видеть — при
  // правке проверяем только НОВУЮ привязку.
  if (data.clientId && data.clientId !== prevClientId) {
    const n = await db.client.count({
      where: { AND: [{ id: data.clientId }, clientVisibleWhere(actor)] },
    });
    if (n === 0) return "bad_client";
  }
  return null;
}

export async function createTask(
  db: Db,
  args: { data: ValidTask; actor: TaskActor & { actorId: string }; now: Date; mutationId: string | null },
): Promise<{ ok: true; id: string } | { ok: false; reason: TaskWriteError }> {
  const bad = await checkRefs(db, args.data, args.actor);
  if (bad) return { ok: false, reason: bad };
  const d = args.data;
  const { id } = await createOnce(
    db,
    {
      mutationId: args.mutationId,
      kind: TASK_CREATE_MUTATION_KIND,
      entityType: "ManagerTask",
      userId: args.actor.actorId,
    },
    async (tx) => {
      const row = await tx.managerTask.create({
        data: {
          title: d.title,
          comment: d.comment,
          dueAt: d.dueAt,
          assigneeId: d.assigneeId,
          createdById: args.actor.actorId,
          clientId: d.clientId,
          // Срок уже прошёл в момент создания — напоминать не о чем.
          remindedAt: d.dueAt.getTime() <= args.now.getTime() ? args.now : null,
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          userId: args.actor.actorId,
          action: "TASK_CREATE",
          entityType: "ManagerTask",
          entityId: row.id,
          payload: {
            title: d.title,
            dueAt: d.dueAt.toISOString(),
            assigneeId: d.assigneeId,
            clientId: d.clientId,
          },
        },
      });
      return row.id;
    },
  );
  return { ok: true, id };
}

async function loadOwned(db: Db, taskId: string, actor: TaskActor) {
  const task = await db.managerTask.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      assigneeId: true,
      createdById: true,
      clientId: true,
      dueAt: true,
      doneAt: true,
      title: true,
    },
  });
  if (!task) return { error: "not_found" as const };
  if (!canManageTask(task, actor)) return { error: "forbidden" as const };
  return { task };
}

export async function updateTask(
  db: Db,
  args: { taskId: string; data: ValidTask; actor: TaskActor; now: Date },
): Promise<{ ok: true } | { ok: false; reason: TaskWriteError }> {
  const got = await loadOwned(db, args.taskId, args.actor);
  if ("error" in got) return { ok: false, reason: got.error! };
  const bad = await checkRefs(db, args.data, args.actor, got.task.clientId);
  if (bad) return { ok: false, reason: bad };
  const d = args.data;
  const dueChanged = got.task.dueAt.getTime() !== d.dueAt.getTime();
  await db.managerTask.update({
    where: { id: got.task.id },
    data: {
      title: d.title,
      comment: d.comment,
      dueAt: d.dueAt,
      assigneeId: d.assigneeId,
      clientId: d.clientId,
      // Новый срок — новое напоминание (если срок ещё впереди).
      ...(dueChanged ? { remindedAt: d.dueAt.getTime() <= args.now.getTime() ? args.now : null } : {}),
    },
  });
  return { ok: true };
}

/** Выполнено / вернуть в работу. TASK_DONE пишется только при «выполнено». */
export async function setTaskDone(
  db: Db,
  args: { taskId: string; done: boolean; actor: TaskActor; now: Date },
): Promise<{ ok: true; changed: boolean } | { ok: false; reason: TaskWriteError }> {
  const got = await loadOwned(db, args.taskId, args.actor);
  if ("error" in got) return { ok: false, reason: got.error! };
  if (args.done) {
    // CAS: двойной тап не пишет два TASK_DONE.
    const res = await db.managerTask.updateMany({
      where: { id: got.task.id, doneAt: null },
      data: { doneAt: args.now },
    });
    if (res.count === 0) return { ok: true, changed: false };
    await db.auditLog.create({
      data: {
        userId: args.actor.actorId,
        action: "TASK_DONE",
        entityType: "ManagerTask",
        entityId: got.task.id,
        payload: { title: got.task.title },
      },
    });
    return { ok: true, changed: true };
  }
  const res = await db.managerTask.updateMany({
    where: { id: got.task.id, doneAt: { not: null } },
    data: { doneAt: null },
  });
  return { ok: true, changed: res.count > 0 };
}

export async function deleteTask(
  db: Db,
  args: { taskId: string; actor: TaskActor },
): Promise<{ ok: true } | { ok: false; reason: TaskWriteError }> {
  const got = await loadOwned(db, args.taskId, args.actor);
  if ("error" in got) return { ok: false, reason: got.error! };
  await db.managerTask.deleteMany({ where: { id: got.task.id } });
  return { ok: true };
}

/** Одна задача для формы правки (с проверкой права). */
export async function getTaskForEdit(
  db: Db,
  args: { taskId: string; actor: TaskActor; now: Date },
): Promise<TaskListItem | null> {
  const row = await db.managerTask.findUnique({ where: { id: args.taskId }, select: taskSelect });
  if (!row || !canManageTask(row, args.actor)) return null;
  return mapTask(row, args.now);
}

/** Блок «Задачи» карточки клиента: открытые задачи клиента (ближайшие первыми). */
export async function listClientOpenTasks(
  db: Db,
  args: { actor: TaskActor; clientId: string; now: Date; take?: number },
): Promise<TaskListItem[]> {
  const rows = await db.managerTask.findMany({
    where: { AND: [taskScopeWhere(args.actor), { clientId: args.clientId, doneAt: null }] },
    orderBy: [{ dueAt: "asc" }, { id: "asc" }],
    take: Math.min(50, Math.max(1, args.take ?? 20)),
    select: taskSelect,
  });
  return rows.map((r) => mapTask(r, args.now));
}
