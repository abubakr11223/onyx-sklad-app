// Бот директора — запросы на изменение, которые не подтвердили за 2 часа:
// статус EXPIRED, кнопки снимаются, запросившему — сообщение.
//
// Cron раз в 15 минут (vercel.json). Дополнительно истечение проверяется при
// каждом нажатии кнопки (src/lib/bot-changes.ts), поэтому опоздание cron не
// даёт выполнить просроченный запрос. Повторный вызов безопасен (условный UPDATE).
// Безопасность: `Authorization: Bearer ${CRON_SECRET}` (lib/cron-auth).
import { db } from "@/lib/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { expireDueChanges } from "@/lib/bot-changes";
import { telegramOutbox } from "@/lib/director-bot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req, "cron/bot-changes")) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const expired = await expireDueChanges({ db, outbox: telegramOutbox() });
  if (expired > 0) console.info(`[cron/bot-changes] expired=${expired}`);
  return Response.json({ ok: true, expired });
}
