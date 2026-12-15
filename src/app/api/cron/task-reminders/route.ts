// Тендер ТЗ T-11 — напоминания о задачах менеджеров в Telegram.
//
// Cron раз в 15 минут (vercel.json → crons: "*/15 * * * *"). Каждая задача
// напоминает исполнителю ОДИН раз, к сроку (remindedAt, CAS в
// src/lib/task-reminders.ts) — повторный или параллельный вызов безопасен.
//
// Безопасность: `Authorization: Bearer ${CRON_SECRET}` (lib/cron-auth, как у
// /api/cron/debt-reminders). Нет секрета / не совпал → 401, база не трогается.
import { db } from "@/lib/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { prismaTaskReminderStore, runTaskReminders } from "@/lib/task-reminders";
import { publicBaseUrl } from "@/lib/qr";
import { sendMessage } from "@/lib/telegram";
import { inAppNotifier } from "@/lib/notifications";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** База ссылок: APP_BASE_URL (как у debt-reminders), иначе домен приложения. */
function baseUrl(): string {
  const raw = (process.env.APP_BASE_URL ?? "").trim();
  return (/^https?:\/\/\S+$/i.test(raw) ? raw : publicBaseUrl()).replace(/\/+$/, "");
}

export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req, "cron/task-reminders")) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const stats = await runTaskReminders({
    store: prismaTaskReminderStore(db),
    sendMessage: (chatId, text) => sendMessage(chatId, text),
    now: new Date(),
    baseUrl: baseUrl(),
    notify: inAppNotifier(db),
  });
  console.info(`[cron/task-reminders] ${JSON.stringify(stats)}`);
  return Response.json({ ok: true, ...stats });
}
