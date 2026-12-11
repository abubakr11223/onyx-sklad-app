// Тендер ТЗ T-11 — напоминание о задаче в Telegram: ровно один раз, к сроку,
// безопасно при запуске каждые 15 минут и при параллельных вызовах.
import { describe, expect, it, vi } from "vitest";
import {
  TASK_REMIND_LEAD_MS,
  TASK_REMIND_WINDOW_MS,
  runTaskReminders,
  taskReminderText,
  type DueTask,
  type TaskReminderStore,
} from "@/lib/task-reminders";

const NOW = new Date("2026-12-11T09:00:00.000Z"); // 14:00 Ташкент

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

/** Память вместо БД: remindedAt по id, CAS как у prisma updateMany. */
function memoryStore(tasks: DueTask[]) {
  const reminded = new Map<string, Date | null>(tasks.map((t) => [t.id, null]));
  const loadArgs: [Date, Date][] = [];
  const store: TaskReminderStore = {
    async loadDue(from, to) {
      loadArgs.push([from, to]);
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
  return { store, reminded, loadArgs };
}

const okSend = () => vi.fn(async () => ({ ok: true as const, messageId: 1 }));

describe("runTaskReminders", () => {
  it("окно: сроки за последние сутки и в ближайшие 15 минут", async () => {
    const { store, loadArgs } = memoryStore([]);
    await runTaskReminders({ store, sendMessage: okSend(), now: NOW, baseUrl: "https://x.uz" });
    expect(loadArgs[0]).toEqual([
      new Date(NOW.getTime() - TASK_REMIND_WINDOW_MS),
      new Date(NOW.getTime() + TASK_REMIND_LEAD_MS),
    ]);
  });

  it("одно сообщение исполнителю; повторный запуск ничего не шлёт", async () => {
    const { store } = memoryStore([task()]);
    const send = okSend();
    const a = await runTaskReminders({ store, sendMessage: send, now: NOW, baseUrl: "https://x.uz" });
    const b = await runTaskReminders({ store, sendMessage: send, now: new Date(NOW.getTime() + 15 * 60_000), baseUrl: "https://x.uz" });
    expect(a).toMatchObject({ due: 1, sent: 1, failed: 0 });
    expect(b).toMatchObject({ due: 0, sent: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    const [chat, text] = send.mock.calls[0] as unknown as [string, string];
    expect(chat).toBe("555");
    expect(text).toContain("Позвонить Тимуру");
    expect(text).toContain("сегодня, 14:10");
    expect(text).toContain("Клиент: Тимур");
    expect(text).toContain("https://x.uz/zadachi/t1");
  });

  it("параллельные запуски: CAS — сообщение уходит один раз", async () => {
    const { store } = memoryStore([task()]);
    const send = okSend();
    await Promise.all([
      runTaskReminders({ store, sendMessage: send, now: NOW, baseUrl: "" }),
      runTaskReminders({ store, sendMessage: send, now: NOW, baseUrl: "" }),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("ошибка Telegram — захват откатывается, следующий запуск пробует снова", async () => {
    const { store, reminded } = memoryStore([task()]);
    const fail = vi.fn(async () => ({ ok: false as const, error: "http_403" }));
    const a = await runTaskReminders({ store, sendMessage: fail, now: NOW, baseUrl: "" });
    expect(a).toMatchObject({ sent: 0, failed: 1 });
    expect(reminded.get("t1")).toBe(null);
    const send = okSend();
    const b = await runTaskReminders({ store, sendMessage: send, now: NOW, baseUrl: "" });
    expect(b.sent).toBe(1);
  });

  it("исполнитель без Telegram или неактивен — отмечаем без отправки (без спама каждые 15 минут)", async () => {
    const { store, reminded } = memoryStore([
      task({ id: "a", assignee: { id: "m1", name: "M", telegramId: null, isActive: true } }),
      task({ id: "b", assignee: { id: "m2", name: "M2", telegramId: "1", isActive: false } }),
    ]);
    const send = okSend();
    const s = await runTaskReminders({ store, sendMessage: send, now: NOW, baseUrl: "" });
    expect(s).toMatchObject({ due: 2, sent: 0, skippedUnlinked: 2 });
    expect(send).not.toHaveBeenCalled();
    expect(reminded.get("a")).toEqual(NOW);
  });

  it("текст на языке исполнителя (uz — без кириллицы, кроме названия)", () => {
    const text = taskReminderText(task({ title: "Call", clientName: null }), NOW, "https://x.uz", "uz");
    expect(text).toBe("Vazifa: Call\nMuddat: bugun, 14:10\nhttps://x.uz/zadachi/t1");
    const other = taskReminderText(task({ dueAt: new Date("2026-12-12T05:00:00.000Z") }), NOW, "", "ru");
    expect(other).toContain("12.12, 10:00");
  });
});
