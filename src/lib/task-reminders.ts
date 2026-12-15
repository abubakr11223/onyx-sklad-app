// Тендер ТЗ T-11 — напоминание о задаче в Telegram исполнителю, ОДИН раз.
//
// Cron /api/cron/task-reminders раз в 15 минут. Задача попадает в рассылку,
// когда она открыта (doneAt = null), напоминание ещё не отправлено
// (remindedAt = null) и срок наступит в ближайшие LEAD_MS (15 мин) — так
// сообщение приходит к сроку, а не до 15 минут позже. Слишком старые сроки
// (больше WINDOW_MS назад — cron лежал сутки) не рассылаем пачкой.
//
// Идемпотентность (повторный/параллельный запуск):
//   • перед отправкой — условный UPDATE remindedAt: null → now (CAS); второй
//     запуск получит count = 0 и ничего не пошлёт;
//   • Telegram ответил ошибкой — захват откатываем (remindedAt = null),
//     следующий запуск попробует снова;
//   • исполнитель без Telegram или неактивен — отмечаем «напомнено» без
//     отправки (иначе каждые 15 минут одна и та же попытка).
// Перенос срока (updateTask) сбрасывает remindedAt — о новом сроке напомним.
//
// Логика не трогает prisma напрямую — только через TaskReminderStore
// (unit-тесты: src/tests/task-reminders.test.ts).

import type { PrismaClient } from "@prisma/client";
import type { SendResult } from "@/lib/telegram";
import type { InAppNotify } from "@/lib/notifications";
import { userLocale, type Locale } from "@/lib/i18n/locale";
import { todayTashkentISO } from "@/lib/datetime";
import { tashkentHm, taskYmd } from "@/lib/manager-tasks";
import zadachi from "@/i18n/zadachi";

export const TASK_REMIND_LEAD_MS = 15 * 60_000;
export const TASK_REMIND_WINDOW_MS = 24 * 3600_000;
const BATCH = 200;

export interface DueTask {
  id: string;
  title: string;
  dueAt: Date;
  clientName: string | null;
  assignee: {
    id: string;
    name: string;
    telegramId: string | null;
    isActive: boolean;
    locale?: Locale | null;
  };
}

export interface TaskReminderStore {
  /** Открытые, без напоминания, dueAt в [from, to]. */
  loadDue(from: Date, to: Date): Promise<DueTask[]>;
  /** CAS remindedAt: null → at. true — захватили мы. */
  claim(taskId: string, at: Date): Promise<boolean>;
  /** Откат захвата (отправка не удалась). */
  release(taskId: string, at: Date): Promise<void>;
}

export type SendFn = (chatId: string, text: string) => Promise<SendResult>;

export interface TaskReminderStats {
  due: number;
  sent: number;
  skippedUnlinked: number;
  failed: number;
}

/** «сегодня, 14:30» / «12.12, 14:30» — на языке получателя. */
export function taskWhen(dueAt: Date, now: Date, locale: Locale): string {
  const hm = tashkentHm(dueAt);
  const ymd = taskYmd(dueAt);
  if (ymd === todayTashkentISO(now)) return zadachi[locale].todayAt(hm);
  const [, mm, dd] = ymd.split("-");
  return `${dd}.${mm}, ${hm}`;
}

export function taskReminderText(task: DueTask, now: Date, baseUrl: string, locale: Locale): string {
  const t = zadachi[locale];
  const lines = [t.tgReminder(task.title, taskWhen(task.dueAt, now, locale))];
  if (task.clientName) lines.push(t.tgClient(task.clientName));
  lines.push(`${baseUrl}/zadachi/${encodeURIComponent(task.id)}`);
  return lines.join("\n");
}

export async function runTaskReminders(deps: {
  store: TaskReminderStore;
  sendMessage: SendFn;
  now: Date;
  baseUrl: string;
  /** В приложение — исполнителю, с Telegram или без. */
  notify?: InAppNotify;
}): Promise<TaskReminderStats> {
  const { store, now } = deps;
  const stats: TaskReminderStats = { due: 0, sent: 0, skippedUnlinked: 0, failed: 0 };
  const due = await store.loadDue(
    new Date(now.getTime() - TASK_REMIND_WINDOW_MS),
    new Date(now.getTime() + TASK_REMIND_LEAD_MS),
  );
  stats.due = due.length;
  for (const task of due) {
    if (!(await store.claim(task.id, now))) continue;
    const a = task.assignee;
    // Колокольчик — один раз на срок (ключ со сроком: перенос — новое напоминание;
    // откат захвата после сбоя Telegram дубля не даст).
    if (a.isActive && deps.notify) {
      try {
        await deps.notify([a.id], {
          kind: "TASK_DUE",
          params: { title: task.title, dueAt: task.dueAt.toISOString(), client: task.clientName },
          href: `/zadachi/${encodeURIComponent(task.id)}`,
          dedupeKey: `task-due:${task.id}:${task.dueAt.toISOString()}`,
        });
      } catch (e) {
        console.warn(`[task-reminders] ${task.id}: в приложение не записано:`, e);
      }
    }
    if (!a.isActive || !a.telegramId) {
      stats.skippedUnlinked += 1;
      continue;
    }
    const locale = userLocale({ locale: a.locale ?? null });
    let res: SendResult;
    try {
      res = await deps.sendMessage(a.telegramId, taskReminderText(task, now, deps.baseUrl, locale));
    } catch (e) {
      res = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    if (res.ok) {
      stats.sent += 1;
    } else {
      stats.failed += 1;
      console.warn(`[task-reminders] ${task.id}: ${res.error}`);
      await store.release(task.id, now);
    }
  }
  return stats;
}

export function prismaTaskReminderStore(db: PrismaClient): TaskReminderStore {
  return {
    async loadDue(from, to) {
      const rows = await db.managerTask.findMany({
        where: { doneAt: null, remindedAt: null, dueAt: { gte: from, lte: to } },
        orderBy: [{ dueAt: "asc" }, { id: "asc" }],
        take: BATCH,
        select: {
          id: true,
          title: true,
          dueAt: true,
          client: { select: { name: true } },
          assignee: {
            select: { id: true, name: true, telegramId: true, isActive: true, locale: true },
          },
        },
      });
      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        dueAt: r.dueAt,
        clientName: r.client?.name ?? null,
        assignee: r.assignee,
      }));
    },
    async claim(taskId, at) {
      const res = await db.managerTask.updateMany({
        where: { id: taskId, remindedAt: null, doneAt: null },
        data: { remindedAt: at },
      });
      return res.count === 1;
    },
    async release(taskId, at) {
      await db.managerTask.updateMany({
        where: { id: taskId, remindedAt: at },
        data: { remindedAt: null },
      });
    },
  };
}
