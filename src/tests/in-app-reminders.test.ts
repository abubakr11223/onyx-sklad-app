// Напоминания cron'ов (задачи, долги, брони, мало на складе) → колокольчик:
// тем же людям, что бот, но и без Telegram; повторный запуск cron'а и откат
// захвата после сбоя Telegram дублей в приложении не дают.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { InAppNotify, NotifyInput } from "@/lib/notifications";
import { runTaskReminders, type DueTask, type TaskReminderStore } from "@/lib/task-reminders";
import {
  runDebtReminders,
  type ReminderDebt,
  type ReminderPerson,
  type ReminderStore,
} from "@/lib/debt-reminders";
import {
  runReservationReminders,
  type ReservationReminderItem,
  type ReservationReminderStore,
} from "@/lib/reservation-reminders";
import { checkMinStock } from "@/lib/min-stock";
import { endOfTashkentCalendarDay } from "@/lib/debts";

/** Колокольчик в памяти: уникальность (userId, dedupeKey), как индекс в БД. */
function memoryNotify() {
  const rows: (NotifyInput & { userId: string })[] = [];
  const notify = vi.fn<InAppNotify>(async (ids, input) => {
    const out: { id: string; userId: string }[] = [];
    for (const id of new Set(ids)) {
      if (!id) continue;
      if (input.dedupeKey && rows.some((r) => r.userId === id && r.dedupeKey === input.dedupeKey)) continue;
      rows.push({ ...input, userId: id });
      out.push({ id: String(rows.length), userId: id });
    }
    return out;
  });
  return { notify, rows };
}

const ok = () => vi.fn(async () => ({ ok: true as const, messageId: 1 }));
const fail = () => vi.fn(async () => ({ ok: false as const, error: "Telegram down" }));

afterEach(() => vi.restoreAllMocks());

// ───────────────────────── Задачи ─────────────────────────

const NOW = new Date("2026-12-11T09:00:00.000Z");

function taskStore(tasks: DueTask[]): TaskReminderStore {
  const reminded = new Map<string, Date | null>(tasks.map((t) => [t.id, null]));
  return {
    async loadDue(from, to) {
      return tasks.filter((t) => reminded.get(t.id) == null && t.dueAt >= from && t.dueAt <= to);
    },
    async claim(id, at) {
      if (reminded.get(id) != null) return false;
      reminded.set(id, at);
      return true;
    },
    async release(id, at) {
      if (reminded.get(id)?.getTime() === at.getTime()) reminded.set(id, null);
    },
  };
}

function task(over: Partial<DueTask> = {}): DueTask {
  return {
    id: "t1",
    title: "Позвонить Тимуру",
    dueAt: new Date("2026-12-11T09:10:00.000Z"),
    clientName: "Тимур",
    assignee: { id: "m1", name: "Менеджер", telegramId: "555", isActive: true, locale: "ru" },
    ...over,
  };
}

describe("задачи → колокольчик", () => {
  it("исполнителю без Telegram — тоже; повторный cron — без дубля", async () => {
    const { notify, rows } = memoryNotify();
    const store = taskStore([task({ assignee: { id: "m2", name: "Б", telegramId: null, isActive: true } })]);
    await runTaskReminders({ store, sendMessage: ok(), now: NOW, baseUrl: "", notify });
    await runTaskReminders({ store, sendMessage: ok(), now: NOW, baseUrl: "", notify });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: "m2",
      kind: "TASK_DUE",
      href: "/zadachi/t1",
      dedupeKey: "task-due:t1:2026-12-11T09:10:00.000Z",
    });
  });

  it("Telegram упал (захват откатили) — следующий cron снова пишет, но строка одна", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { notify, rows } = memoryNotify();
    const store = taskStore([task()]);
    await runTaskReminders({ store, sendMessage: fail(), now: NOW, baseUrl: "", notify });
    await runTaskReminders({ store, sendMessage: ok(), now: NOW, baseUrl: "", notify });
    expect(notify).toHaveBeenCalledTimes(2);
    expect(rows).toHaveLength(1);
  });

  it("отключённому исполнителю — нет; сбой колокольчика не мешает Telegram", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { notify, rows } = memoryNotify();
    await runTaskReminders({
      store: taskStore([task({ assignee: { id: "x", name: "X", telegramId: "1", isActive: false } })]),
      sendMessage: ok(),
      now: NOW,
      baseUrl: "",
      notify,
    });
    expect(rows).toEqual([]);
    const send = ok();
    const r = await runTaskReminders({
      store: taskStore([task()]),
      sendMessage: send,
      now: NOW,
      baseUrl: "",
      notify: vi.fn(async () => Promise.reject(new Error("db down"))),
    });
    expect(r.sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

// ───────────────────────── Долги ─────────────────────────

const manager: ReminderPerson = { id: "m1", name: "Алишер", telegramId: "100", isActive: true };
const ownerNoBot: ReminderPerson = { id: "o1", name: "Владелец", telegramId: null, isActive: true };
const at9 = (ymd: string) => new Date(`${ymd}T09:00:00+05:00`);

class DebtStore implements ReminderStore {
  summaryYmd: string | null = null;
  constructor(public debts: ReminderDebt[], public owners: ReminderPerson[]) {}
  private get(id: string) {
    return this.debts.find((d) => d.id === id)!;
  }
  async loadActiveDebts() {
    return this.debts.map((d) => ({ ...d }));
  }
  async loadOwners() {
    return this.owners;
  }
  async claimTomorrow(id: string, dueDate: Date) {
    const d = this.get(id);
    if (d.remindedDueAt?.getTime() === dueDate.getTime()) return false;
    d.remindedDueAt = dueDate;
    return true;
  }
  async releaseTomorrow(id: string, dueDate: Date, prev: Date | null) {
    const d = this.get(id);
    if (d.remindedDueAt?.getTime() === dueDate.getTime()) d.remindedDueAt = prev;
  }
  async setOverdueDay(id: string, from: number, to: number) {
    const d = this.get(id);
    if (d.overdueRemindDay !== from) return false;
    d.overdueRemindDay = to;
    return true;
  }
  async claimSummary(ymd: string) {
    if (this.summaryYmd === ymd) return false;
    this.summaryYmd = ymd;
    return true;
  }
  async releaseSummary(ymd: string) {
    if (this.summaryYmd === ymd) this.summaryYmd = null;
  }
}

function debt(over: Partial<ReminderDebt> = {}): ReminderDebt {
  return {
    id: "d1",
    amount: "200",
    repaidAmount: null,
    currency: "USD",
    dueDate: endOfTashkentCalendarDay("2026-10-25"),
    remindedDueAt: null,
    overdueRemindDay: 0,
    customerName: "Тимур",
    soldAt: new Date("2026-10-21T10:00:00+05:00"),
    manager,
    ...over,
  };
}

describe("долги → колокольчик", () => {
  it("«завтра срок» — менеджеру; сводка — владельцу без бота; повтор в тот же день — без дублей", async () => {
    const { notify, rows } = memoryNotify();
    const store = new DebtStore([debt()], [ownerNoBot]);
    const run = () =>
      runDebtReminders({ store, sendMessage: ok(), now: at9("2026-10-24"), baseUrl: "", notify });
    await run();
    await run();
    expect(rows.map((r) => [r.kind, r.userId])).toEqual([
      ["DEBT_TOMORROW", "m1"],
      ["DEBT_SUMMARY", "o1"],
    ]);
    expect(rows[0].href).toMatch(/^\//);
    expect(rows[1]).toMatchObject({ dedupeKey: "debt-summary:2026-10-24", params: { overdue: 0 }, href: "/dolzhniki" });
  });

  it("просрочка — менеджеру и владельцу, по одной на порог", async () => {
    const { notify, rows } = memoryNotify();
    const store = new DebtStore([debt({ remindedDueAt: endOfTashkentCalendarDay("2026-10-25") })], [ownerNoBot]);
    await runDebtReminders({ store, sendMessage: ok(), now: at9("2026-10-26"), baseUrl: "", notify });
    await runDebtReminders({ store, sendMessage: ok(), now: at9("2026-10-27"), baseUrl: "", notify });
    const overdue = rows.filter((r) => r.kind === "DEBT_OVERDUE");
    expect(overdue.map((r) => r.userId).sort()).toEqual(["m1", "o1"]);
    expect(overdue[0].params).toMatchObject({ days: 1, customer: "Тимур" });
    const summaries = rows.filter((r) => r.kind === "DEBT_SUMMARY");
    expect(summaries.map((r) => r.dedupeKey)).toEqual(["debt-summary:2026-10-26", "debt-summary:2026-10-27"]);
    expect(summaries[0]).toMatchObject({ params: { overdue: 1 }, href: "/dolzhniki?overdue=1" });
  });
});

// ───────────────────────── Брони ─────────────────────────

const RUN = new Date("2026-12-05T08:00:00+05:00");

class ResStore implements ReservationReminderStore {
  constructor(public items: ReservationReminderItem[]) {}
  async loadExpiring(now: Date, until: Date) {
    return this.items.filter((r) => r.expiresAt > now && r.expiresAt <= until).map((r) => ({ ...r }));
  }
  async claim(id: string, expiresAt: Date) {
    const r = this.items.find((x) => x.id === id)!;
    if (r.remindedExpiresAt?.getTime() === expiresAt.getTime()) return false;
    r.remindedExpiresAt = expiresAt;
    return true;
  }
  async release(id: string, expiresAt: Date, prev: Date | null) {
    const r = this.items.find((x) => x.id === id)!;
    if (r.remindedExpiresAt?.getTime() === expiresAt.getTime()) r.remindedExpiresAt = prev;
  }
}

function reservation(over: Partial<ReservationReminderItem> = {}): ReservationReminderItem {
  return {
    id: "r1",
    expiresAt: new Date("2026-12-06T14:00:00+05:00"),
    remindedExpiresAt: null,
    customerName: "Тимур",
    stoneName: "Травертин Classic",
    code: "ONX-AB12CD",
    slabLabel: "Плита №2",
    pieceKind: null,
    qtySlabs: null,
    qtyAreaM2: null,
    manager: { id: "m1", name: "Алишер", telegramId: null, isActive: true, locale: "ru" },
    ...over,
  };
}

describe("брони → колокольчик", () => {
  it("менеджеру без бота — одна строка на бронь и срок, сколько бы cron ни шёл", async () => {
    const { notify, rows } = memoryNotify();
    const store = new ResStore([reservation(), reservation({ id: "r2" })]);
    await runReservationReminders({ store, sendMessage: ok(), now: RUN, baseUrl: "", notify });
    await runReservationReminders({ store, sendMessage: ok(), now: RUN, baseUrl: "", notify });
    expect(rows.map((r) => r.dedupeKey)).toEqual([
      "reservation-expiring:r1:2026-12-06T09:00:00.000Z",
      "reservation-expiring:r2:2026-12-06T09:00:00.000Z",
    ]);
    expect(rows[0]).toMatchObject({
      userId: "m1",
      kind: "RESERVATION_EXPIRING",
      href: "/bron?expiring=1",
      params: { stone: "Травертин Classic · Плита №2", code: "ONX-AB12CD", customer: "Тимур" },
    });
  });

  it("продлили бронь — новое уведомление; отключённому менеджеру — нет", async () => {
    const { notify, rows } = memoryNotify();
    const store = new ResStore([reservation()]);
    await runReservationReminders({ store, sendMessage: ok(), now: RUN, baseUrl: "", notify });
    store.items[0].expiresAt = new Date("2026-12-06T18:00:00+05:00");
    await runReservationReminders({ store, sendMessage: ok(), now: RUN, baseUrl: "", notify });
    expect(rows).toHaveLength(2);
    const off = memoryNotify();
    await runReservationReminders({
      store: new ResStore([reservation({ manager: { id: "x", name: "X", telegramId: "1", isActive: false } })]),
      sendMessage: ok(),
      now: RUN,
      baseUrl: "",
      notify: off.notify,
    });
    expect(off.rows).toEqual([]);
  });
});

// ───────────────────────── Мало на складе ─────────────────────────

describe("мало на складе → колокольчик", () => {
  function fake(owners: { id: string; telegramId: string | null }[]) {
    const t = { id: "st1", name: "Травертин", minStockQty: 10, minStockUnit: "SLABS", lowStockAlertedAt: null as Date | null };
    const userFind = vi.fn(async () => owners);
    const db = {
      stoneType: {
        findMany: vi.fn(async () => [{ ...t }]),
        updateMany: vi.fn(async ({ where, data }: { where: { lowStockAlertedAt: null | object }; data: { lowStockAlertedAt: Date | null } }) => {
          if ((where.lowStockAlertedAt === null) !== (t.lowStockAlertedAt === null)) return { count: 0 };
          t.lowStockAlertedAt = data.lowStockAlertedAt;
          return { count: 1 };
        }),
      },
      user: { findMany: userFind },
    } as unknown as PrismaClient;
    return { db, userFind };
  }

  it("всем активным владельцам; Telegram — только привязанным; повтор — без нового", async () => {
    const { db, userFind } = fake([
      { id: "o1", telegramId: "111" },
      { id: "o2", telegramId: null },
    ]);
    const { notify, rows } = memoryNotify();
    const send = ok();
    const deps = {
      sendMessage: send,
      notify,
      loadLevels: async (xs: readonly string[]) => new Map(xs.map((id) => [id, { slabs: 4, areaM2: 0 }])),
      now: new Date("2026-11-03T10:00:00Z"),
    };
    await checkMinStock(db, ["st1"], deps);
    await checkMinStock(db, ["st1"], deps);
    expect(userFind).toHaveBeenCalledWith(
      expect.objectContaining({ where: { role: "OWNER", isActive: true } }),
    );
    expect(rows.map((r) => r.userId)).toEqual(["o1", "o2"]);
    expect(rows[0]).toMatchObject({ kind: "LOW_STOCK", href: "/kamen/st1", params: { qty: 4, threshold: 10 } });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("111", expect.any(String));
  });
});
