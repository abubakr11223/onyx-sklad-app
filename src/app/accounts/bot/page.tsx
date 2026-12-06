// ТЗ №20 H (§9.2) — «Бот»: состояние вебхука Telegram для владельца.
// Показывает, куда Telegram шлёт обновления, какие типы и последнюю ошибку.
// Если нет callback_query — кнопка «Менеджер связался» не дойдёт до сайта;
// здесь же это можно исправить одной кнопкой. Токен бота не показывается.
import type { Metadata } from "next";
import Link from "next/link";
import { getRealSessionUser } from "@/lib/session";
import { db } from "@/lib/db";
import { maskTelegramId } from "@/lib/public-lead";
import { getWebhookInfo } from "@/lib/telegram";
import { isOurWebhookUrl, missingUpdates } from "@/lib/telegram-bot-setup";
import { formatTashkentDateTime } from "@/lib/datetime";
import { roleLabel } from "@/lib/role-labels";
import { getLocale } from "@/lib/i18n/server";
import accountsDict from "@/i18n/accounts";
import { appHosts } from "./hosts";
import { fixBotUpdates } from "./actions";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import SubmitButton from "@/components/ui/SubmitButton";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: accountsDict[await getLocale()].bot.metaTitle };
}

export default async function BotPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const me = await getRealSessionUser();
  if (!me || me.role !== "OWNER") {
    return (
      <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const locale = await getLocale();
  const b = accountsDict[locale].bot;
  const ERR: Record<string, string> = b.errors;
  const OK: Record<string, string> = b.ok;
  const [info, staff] = await Promise.all([
    getWebhookInfo(),
    // Кому уходят уведомления о заявках и кто может нажать «Менеджер связался».
    db.user.findMany({
      where: { role: { in: ["OWNER", "MANAGER"] } },
      orderBy: [{ isActive: "desc" }, { role: "asc" }, { name: "asc" }],
      select: { id: true, name: true, role: true, isActive: true, telegramId: true },
    }),
  ]);
  const w = info.ok ? info.result : null;
  const missing = w ? missingUpdates(w.allowed_updates) : [];
  const ours = w ? isOurWebhookUrl(w.url, appHosts()) : false;
  let host = "";
  try {
    host = w?.url ? new URL(w.url).host + new URL(w.url).pathname : "";
  } catch {
    host = "";
  }

  return (
    <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
      <p className="text-sm">
        <Link href="/accounts" className="text-gold-deep underline">
          {b.back}
        </Link>
      </p>
      <h1 className="mt-1 text-display font-semibold text-ink">{b.title}</h1>
      <p className="mt-1 text-sm text-ink-2">
        {b.intro}
      </p>

      {sp.ok && OK[sp.ok] && (
        <Alert variant="success" className="mt-4">
          {OK[sp.ok]}
        </Alert>
      )}
      {sp.err && (
        <Alert variant="danger" className="mt-4">
          {ERR[sp.err] ?? accountsDict[locale].errorFallback}
        </Alert>
      )}

      <Card className="mt-4">
        {!w ? (
          <p className="text-sm text-danger">
            {b.stateFailed}{info.ok ? "" : ` (${info.error.slice(0, 80)})`}.
          </p>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-ink-2">{b.webhookUrl}</dt>
            <dd className="break-all text-ink">
              {host || b.notSet}{" "}
              {host && <Badge variant={ours ? "success" : "warning"}>{ours ? b.thisSite : b.notThisSite}</Badge>}
            </dd>
            <dt className="text-ink-2">{b.updateTypes}</dt>
            <dd className="text-ink">
              {w.allowed_updates && w.allowed_updates.length > 0 ? w.allowed_updates.join(", ") : b.allDefault}
            </dd>
            <dt className="text-ink-2">{b.buttonPresses}</dt>
            <dd>
              {missing.includes("callback_query") ? (
                <Badge variant="warning">{b.notArriving}</Badge>
              ) : (
                <Badge variant="success">{b.arriving}</Badge>
              )}
            </dd>
            <dt className="text-ink-2">{b.queue}</dt>
            <dd className="tnum text-ink">{w.pending_update_count ?? 0}</dd>
            <dt className="text-ink-2">{b.lastError}</dt>
            <dd className="text-ink">
              {w.last_error_message
                ? `${w.last_error_message}${w.last_error_date ? ` · ${formatTashkentDateTime(new Date(w.last_error_date * 1000))}` : ""}`
                : b.none}
            </dd>
          </dl>
        )}
      </Card>

      <Card className="mt-4">
        <h2 className="text-base font-semibold text-ink">{b.recipients}</h2>
        <p className="mt-1 text-sm text-ink-2">
          {b.recipientsHint}
        </p>
        <ul className="mt-3 divide-y divide-line rounded-card border border-line text-sm">
          {staff.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
              <span className="text-ink">
                {u.name} <span className="text-ink-2">· {roleLabel(u.role === "OWNER" ? "OWNER" : "MANAGER", locale).toLowerCase()}</span>
              </span>
              <span className="flex flex-wrap gap-1.5">
                {!u.isActive && <Badge variant="neutral">{b.disabled}</Badge>}
                {u.telegramId ? (
                  <Badge variant="success">Telegram {maskTelegramId(u.telegramId)}</Badge>
                ) : (
                  <Badge variant="warning">{accountsDict[locale].tgNotLinked}</Badge>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      {w && missing.length > 0 && ours && (
        <Card className="mt-4">
          <p className="text-sm text-ink-2">
            {b.missingTypes(missing.join(", "))}
          </p>
          <form action={fixBotUpdates} className="mt-3">
            <SubmitButton>{b.enableButtons}</SubmitButton>
          </form>
        </Card>
      )}
    </main>
  );
}
