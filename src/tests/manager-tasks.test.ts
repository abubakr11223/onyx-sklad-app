// Тендер ТЗ T-11 — задачи менеджеров: область видимости (менеджер — свои,
// владелец — все), окна вкладок по Ташкенту, валидатор формы, сетка
// календаря, курсор, запись (TASK_CREATE / TASK_DONE, право на задачу).
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  canManageTask,
  countTaskTabs,
  createTask,
  deleteTask,
  encodeTaskCursor,
  listTasks,
  monthGrid,
  parseMonth,
  parseTaskCursor,
  setTaskDone,
  shiftMonth,
  taskDueInputs,
  taskListWhere,
  taskScopeWhere,
  taskTabWhere,
  updateTask,
  validateTaskInput,
} from "@/lib/manager-tasks";
import { taskBackPath, withResult } from "@/app/zadachi/task-form-state";

// 2026-12-11 14:00 Ташкент (UTC+5).
const NOW = new Date("2026-12-11T09:00:00.000Z");
const owner = { canSeeAllClients: true, actorId: "o1" };
const mgr = { canSeeAllClients: false, actorId: "m1" };

describe("область видимости и право на задачу", () => {
  it("владелец — все, менеджер — назначенные ему, без сессии — ничего", () => {
    expect(taskScopeWhere(owner)).toEqual({});
    expect(taskScopeWhere(mgr)).toEqual({ assigneeId: "m1" });
    expect(taskScopeWhere({ canSeeAllClients: false, actorId: null })).toEqual({ assigneeId: "__no_actor__" });
  });

  it("править: владелец, исполнитель или автор", () => {
    const t = { assigneeId: "m1", createdById: "o1" };
    expect(canManageTask(t, owner)).toBe(true);
    expect(canManageTask(t, mgr)).toBe(true);
    expect(canManageTask(t, { canSeeAllClients: false, actorId: "m2" })).toBe(false);
    expect(canManageTask(t, { canSeeAllClients: false, actorId: null })).toBe(false);
  });

  it("фильтр по исполнителю — только у владельца", () => {
    const w = taskListWhere({ actor: mgr, tab: "all", now: NOW, assigneeId: "m2" });
    expect(JSON.stringify(w)).not.toContain("m2");
    const o = taskListWhere({ actor: owner, tab: "all", now: NOW, assigneeId: "m2" });
    expect(o).toEqual({ AND: [{ doneAt: null }, { assigneeId: "m2" }] });
  });
});

describe("вкладки — окна по Ташкенту", () => {
  const dayStart = new Date("2026-12-11T00:00:00.000+05:00");
  it("Сегодня: открытые, срок в пределах ташкентского дня", () => {
    expect(taskTabWhere("today", NOW)).toEqual({
      doneAt: null,
      dueAt: { gte: dayStart, lt: new Date("2026-12-12T00:00:00.000+05:00") },
    });
  });
  it("Просрочено: открытые, срок раньше «сейчас»", () => {
    expect(taskTabWhere("overdue", NOW)).toEqual({ doneAt: null, dueAt: { lt: NOW } });
  });
  it("Неделя: 7 календарных дней от начала сегодня", () => {
    expect(taskTabWhere("week", NOW)).toEqual({
      doneAt: null,
      dueAt: { gte: dayStart, lt: new Date("2026-12-18T00:00:00.000+05:00") },
    });
  });
  it("около полуночи по UTC день — ташкентский", () => {
    // 2026-12-11 20:30 UTC = 2026-12-12 01:30 Ташкент.
    const late = new Date("2026-12-11T20:30:00.000Z");
    const w = taskTabWhere("today", late) as { dueAt: { gte: Date } };
    expect(w.dueAt.gte).toEqual(new Date("2026-12-12T00:00:00.000+05:00"));
  });
  it("счётчики вкладок — тем же where, что список", async () => {
    const count = vi.fn(async () => 1);
    const db = { managerTask: { count } } as unknown as PrismaClient;
    const c = await countTaskTabs(db, { actor: mgr, now: NOW });
    expect(c).toEqual({ today: 1, overdue: 1, week: 1, all: 1 });
    expect(count.mock.calls[1]).toEqual([{ where: taskListWhere({ actor: mgr, tab: "overdue", now: NOW }) }]);
  });
});

describe("validateTaskInput", () => {
  it("менеджер ставит задачу только себе (assigneeId из формы игнорируется)", () => {
    const r = validateTaskInput(
      { title: "Позвонить", dueDate: "2026-12-12", dueTime: "10:30", assigneeId: "m2" },
      { canAssignOthers: false, actorId: "m1" },
    );
    expect(r.ok && r.data).toEqual({
      title: "Позвонить",
      comment: null,
      dueAt: new Date("2026-12-12T10:30:00.000+05:00"),
      assigneeId: "m1",
      clientId: null,
    });
  });

  it("владелец назначает любому; без времени — 18:00", () => {
    const r = validateTaskInput(
      { title: "Встреча", dueDate: "2026-12-12", assigneeId: "m2", clientId: "c1" },
      { canAssignOthers: true, actorId: "o1" },
    );
    expect(r.ok && [r.data.assigneeId, r.data.clientId, r.data.dueAt]).toEqual([
      "m2",
      "c1",
      new Date("2026-12-12T18:00:00.000+05:00"),
    ]);
  });

  it("пустой заголовок, неверные дата и время — ошибки полей", () => {
    const r = validateTaskInput({ title: " ", dueDate: "2026-02-30", dueTime: "25:00" }, { canAssignOthers: false, actorId: "m1" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["dueDate", "dueTime", "title"]);
    const noDate = validateTaskInput({ title: "x" }, { canAssignOthers: false, actorId: "m1", locale: "uz" });
    expect(!noDate.ok && noDate.errors.dueDate).toBe("Sanani kiriting");
  });

  it("значения формы правки — обратно в Ташкент", () => {
    expect(taskDueInputs(new Date("2026-12-12T10:30:00.000+05:00"))).toEqual({ date: "2026-12-12", time: "10:30" });
  });
});

describe("календарь", () => {
  it("месяц из ?month, мусор → текущий", () => {
    expect(parseMonth("2026-02", NOW)).toBe("2026-02");
    expect(parseMonth("2026-13", NOW)).toBe("2026-12");
    expect(parseMonth(null, NOW)).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("сетка с понедельника: декабрь 2026 начинается во вторник", () => {
    const g = monthGrid("2026-12");
    expect(g[0]).toEqual([null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(g.every((w) => w.length === 7)).toBe(true);
    expect(g.flat().filter(Boolean)).toHaveLength(31);
    // Февраль 2027 (с понедельника, 28 дней) — ровно 4 недели.
    expect(monthGrid("2027-02")).toHaveLength(4);
  });
});

describe("поиск и статус во «Все»", () => {
  it("поиск — название, комментарий, имя клиента; пустой запрос не фильтрует", () => {
    const w = taskListWhere({ actor: mgr, tab: "today", now: NOW, q: "  плита " });
    expect(JSON.stringify(w)).toContain('"contains":"плита"');
    expect(JSON.stringify(w)).toContain('"client":{"is":{"name"');
    expect(JSON.stringify(w)).toContain('"assigneeId":"m1"');
    const empty = taskListWhere({ actor: mgr, tab: "today", now: NOW, q: "   " });
    expect(JSON.stringify(empty)).not.toContain("contains");
  });

  it("«Все»: по умолчанию открытые, срок по возрастанию (просроченные сверху)", async () => {
    const findMany = vi.fn(async () => []);
    const db = { managerTask: { findMany } } as unknown as PrismaClient;
    await listTasks(db, { actor: mgr, tab: "all", now: NOW });
    const call = (findMany.mock.calls[0] as unknown as [{ where: unknown; orderBy: unknown }])[0];
    expect(JSON.stringify(call.where)).toContain('{"doneAt":null}');
    expect(call.orderBy).toEqual([{ dueAt: "asc" }, { id: "asc" }]);
  });

  it("«Все» → выполненные: свежие сверху, курсор вниз", async () => {
    const findMany = vi.fn(async () => []);
    const db = { managerTask: { findMany } } as unknown as PrismaClient;
    const cursor = encodeTaskCursor({ dueAt: NOW, id: "t9" });
    await listTasks(db, { actor: mgr, tab: "all", now: NOW, status: "done", cursor });
    const call = (findMany.mock.calls[0] as unknown as [{ where: unknown; orderBy: unknown }])[0];
    const json = JSON.stringify(call.where);
    expect(json).toContain('{"doneAt":{"not":null}}');
    expect(json).toContain('"lt":"t9"');
    expect(call.orderBy).toEqual([{ dueAt: "desc" }, { id: "desc" }]);
  });

  it("статус влияет только на «Все»", () => {
    const w = taskListWhere({ actor: mgr, tab: "week", now: NOW, status: "done" });
    expect(JSON.stringify(w)).not.toContain('"not":null');
  });
});

describe("курсор и адреса возврата", () => {
  it("курсор туда-обратно; мусор → null", () => {
    const c = { dueAt: new Date("2026-12-12T05:30:00.000Z"), id: "ck1" };
    expect(parseTaskCursor(encodeTaskCursor(c))).toEqual(c);
    expect(parseTaskCursor("garbage")).toBe(null);
    expect(parseTaskCursor("notadate_x")).toBe(null);
  });

  it("назад — только в «Задачи» или карточку клиента", () => {
    expect(taskBackPath("/zadachi?tab=week")).toBe("/zadachi?tab=week");
    expect(taskBackPath("/klienty/ck123")).toBe("/klienty/ck123");
    expect(taskBackPath("//evil.com")).toBe("/zadachi");
    expect(taskBackPath("https://evil.com")).toBe("/zadachi");
    expect(taskBackPath("/accounts")).toBe("/zadachi");
    expect(withResult("/zadachi?tab=week&ok=x", "ok", "done")).toBe("/zadachi?tab=week&ok=done");
  });
});

// ───────────────────────── запись ─────────────────────────

function fakeDb(opts: { task?: Record<string, unknown> | null; clientVisible?: number; assigneeOk?: boolean } = {}) {
  const audit: { action: string; entityId: string }[] = [];
  const creates: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  let doneAt: Date | null = (opts.task?.doneAt as Date | null) ?? null;
  const managerTask = {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      creates.push(data);
      return { id: "t-new" };
    }),
    findUnique: vi.fn(async () => (opts.task === undefined ? null : opts.task)),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      updates.push(data);
      return {};
    }),
    updateMany: vi.fn(async ({ where, data }: { where: { doneAt: unknown }; data: { doneAt: Date | null } }) => {
      const wantOpen = where.doneAt === null;
      if (wantOpen !== (doneAt === null)) return { count: 0 };
      doneAt = data.doneAt;
      return { count: 1 };
    }),
    deleteMany: vi.fn(async () => ({ count: 1 })),
  };
  const auditLog = {
    create: vi.fn(async ({ data }: { data: { action: string; entityId: string } }) => {
      audit.push(data);
      return {};
    }),
  };
  const db = {
    managerTask,
    auditLog,
    user: { findFirst: vi.fn(async () => (opts.assigneeOk === false ? null : { id: "u" })) },
    client: { count: vi.fn(async () => opts.clientVisible ?? 1) },
    mutationReceipt: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})) },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({ managerTask, auditLog, mutationReceipt: db_receipt })),
  };
  const db_receipt = db.mutationReceipt;
  return { db: db as unknown as PrismaClient, audit, creates, updates, raw: db };
}

const valid = (over: Partial<Parameters<typeof validateTaskInput>[0]> = {}, actor = mgr) => {
  const r = validateTaskInput(
    { title: "Позвонить", dueDate: "2026-12-12", dueTime: "10:00", ...over },
    { canAssignOthers: actor.canSeeAllClients, actorId: actor.actorId! },
  );
  if (!r.ok) throw new Error("invalid");
  return r.data;
};

describe("createTask", () => {
  it("создаёт задачу + TASK_CREATE; будущий срок — remindedAt пуст", async () => {
    const { db, audit, creates } = fakeDb();
    const r = await createTask(db, { data: valid(), actor: { ...mgr, actorId: "m1" }, now: NOW, mutationId: null });
    expect(r).toEqual({ ok: true, id: "t-new" });
    expect(creates[0]).toMatchObject({ title: "Позвонить", assigneeId: "m1", createdById: "m1", remindedAt: null });
    expect(audit.map((a) => [a.action, a.entityId])).toEqual([["TASK_CREATE", "t-new"]]);
  });

  it("срок уже прошёл — напоминание не нужно (remindedAt = сейчас)", async () => {
    const { db, creates } = fakeDb();
    await createTask(db, { data: valid({ dueDate: "2026-12-10" }), actor: { ...mgr, actorId: "m1" }, now: NOW, mutationId: null });
    expect(creates[0].remindedAt).toEqual(NOW);
  });

  it("клиент не виден автору / исполнитель не менеджер — отказ без записи", async () => {
    const a = fakeDb({ clientVisible: 0 });
    expect(
      await createTask(a.db, { data: valid({ clientId: "c9" }), actor: { ...mgr, actorId: "m1" }, now: NOW, mutationId: null }),
    ).toEqual({ ok: false, reason: "bad_client" });
    expect(a.creates).toHaveLength(0);
    const b = fakeDb({ assigneeOk: false });
    expect(
      await createTask(b.db, { data: valid({ assigneeId: "x" }, owner), actor: { ...owner, actorId: "o1" }, now: NOW, mutationId: null }),
    ).toEqual({ ok: false, reason: "bad_assignee" });
  });
});

describe("setTaskDone / updateTask / deleteTask", () => {
  const task = { id: "t1", assigneeId: "m1", createdById: "o1", clientId: null, dueAt: new Date("2026-12-12T05:00:00Z"), doneAt: null, title: "Позвонить" };

  it("выполнено: один TASK_DONE даже при двойном тапе; вернуть — без журнала", async () => {
    const { db, audit } = fakeDb({ task });
    expect(await setTaskDone(db, { taskId: "t1", done: true, actor: mgr, now: NOW })).toEqual({ ok: true, changed: true });
    expect(await setTaskDone(db, { taskId: "t1", done: true, actor: mgr, now: NOW })).toEqual({ ok: true, changed: false });
    expect(audit.map((a) => a.action)).toEqual(["TASK_DONE"]);
    expect(await setTaskDone(db, { taskId: "t1", done: false, actor: mgr, now: NOW })).toEqual({ ok: true, changed: true });
    expect(audit).toHaveLength(1);
  });

  it("чужая задача другому менеджеру — forbidden", async () => {
    const other = { canSeeAllClients: false, actorId: "m2" };
    const { db, raw } = fakeDb({ task });
    expect(await setTaskDone(db, { taskId: "t1", done: true, actor: other, now: NOW })).toEqual({ ok: false, reason: "forbidden" });
    expect(await deleteTask(db, { taskId: "t1", actor: other })).toEqual({ ok: false, reason: "forbidden" });
    expect(raw.managerTask.deleteMany).not.toHaveBeenCalled();
    expect(await deleteTask(db, { taskId: "t1", actor: owner })).toEqual({ ok: true });
  });

  it("перенос срока сбрасывает напоминание; тот же срок — не трогает", async () => {
    const a = fakeDb({ task });
    await updateTask(a.db, { taskId: "t1", data: valid({ dueDate: "2026-12-13" }), actor: mgr, now: NOW });
    expect(a.updates[0]).toMatchObject({ remindedAt: null });
    const b = fakeDb({ task });
    await updateTask(b.db, { taskId: "t1", data: { ...valid(), dueAt: task.dueAt }, actor: mgr, now: NOW });
    expect(b.updates[0]).not.toHaveProperty("remindedAt");
  });

  it("нет задачи — not_found", async () => {
    const { db } = fakeDb();
    expect(await deleteTask(db, { taskId: "zz", actor: owner })).toEqual({ ok: false, reason: "not_found" });
  });
});
