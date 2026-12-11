// ТЗ №20 H (§9.2) — «Бот»: состояние вебхука Telegram для владельца.
// Показывает, куда Telegram шлёт обновления, какие типы и последнюю ошибку.
// Если нет callback_query — кнопка «Менеджер связался» не дойдёт до сайта;
// здесь же это можно исправить одной кнопкой. Токен бота не показывается.
import type { Metadata } from "next";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection } from "@/components/ui/List";
import { FORM_MAIN, RichRow } from "@/app/_ui-office/ios";
import { getRealSessionUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import { db } from "@/lib/db";
import { maskTelegramId } from "@/lib/public-lead";
import { getWebhookInfo } from "@/lib/telegram";
import { isOurWebhookUrl, missingUpdates, webhookNeedsMove } from "@/lib/telegram-bot-setup";
import { publicBaseUrl } from "@/lib/domains";
import { formatTashkentDateTime } from "@/lib/datetime";
import { roleLabel } from "@/lib/role-labels";
import { getLocale } from "@/lib/i18n/server";
import accountsDict from "@/i18n/accounts";
import { appHosts } from "./hosts";
import { fixBotUpdates, moveBotWebhook } from "./actions";
import NoAccess from "@/components/NoAccess";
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
  // T-14 — canManageAccounts: право владельца, ролью не выдаётся (OWNER_ONLY).
  if (!me || !capabilitiesForUser(me).canManageAccounts) {
    return (
      <main className={FORM_MAIN}>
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
  const primaryHost = new URL(publicBaseUrl()).host;
  const canMove = w ? webhookNeedsMove(w.url, publicBaseUrl(), appHosts()) : false;
  let host = "";
  try {
    host = w?.url ? new URL(w.url).host + new URL(w.url).pathname : "";
  } catch {
    host = "";
  }

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={b.title} subtitle={b.intro} />

      {sp.ok && OK[sp.ok] && (
        <Alert variant="success" className="mb-4">
          {OK[sp.ok]}
        </Alert>
      )}
      {sp.err && (
        <Alert variant="danger" className="mb-4">
          {ERR[sp.err] ?? accountsDict[locale].errorFallback}
        </Alert>
      )}

      {!w ? (
        <Alert variant="danger" className="mb-6">
          {b.stateFailed}
          {info.ok ? "" : ` (${info.error.slice(0, 80)})`}.
        </Alert>
      ) : (
        <ListSection>
          <RichRow
            header={b.webhookUrl}
            title={<span className="break-all">{host || b.notSet}</span>}
            after={
              host ? (
                <Badge variant={ours ? "success" : "warning"}>{ours ? b.thisSite : b.notThisSite}</Badge>
              ) : undefined
            }
          />
          <RichRow
            header={b.updateTypes}
            title={
              <span className="break-words text-[15px]">
                {w.allowed_updates && w.allowed_updates.length > 0 ? w.allowed_updates.join(", ") : b.allDefault}
              </span>
            }
          />
          <ListRow
            title={b.buttonPresses}
            after={
              missing.includes("callback_query") ? (
                <Badge variant="warning">{b.notArriving}</Badge>
              ) : (
                <Badge variant="success">{b.arriving}</Badge>
              )
            }
          />
          <ListRow title={b.queue} after={w.pending_update_count ?? 0} />
          <RichRow
            header={b.lastError}
            title={
              <span className="break-words text-[15px]">
                {w.last_error_message
                  ? `${w.last_error_message}${w.last_error_date ? ` · ${formatTashkentDateTime(new Date(w.last_error_date * 1000))}` : ""}`
                  : b.none}
              </span>
            }
          />
        </ListSection>
      )}

      {canMove && (
        <section className="mb-6">
          <p className="mb-3 px-4 text-[15px] text-ink-2">{b.moveHint(primaryHost)}</p>
          <form action={moveBotWebhook}>
            <SubmitButton size="lg" className="w-full">
              {b.moveButton(primaryHost)}
            </SubmitButton>
          </form>
        </section>
      )}

      {w && missing.length > 0 && ours && (
        <section className="mb-6">
          <p className="mb-3 px-4 text-[15px] text-ink-2">{b.missingTypes(missing.join(", "))}</p>
          <form action={fixBotUpdates}>
            <SubmitButton size="lg" className="w-full">
              {b.enableButtons}
            </SubmitButton>
          </form>
        </section>
      )}

      <ListSection title={b.recipients} footer={b.recipientsHint}>
        {staff.map((u) => (
          <ListRow
            key={u.id}
            href={`/accounts/${u.id}`}
            title={<span className={u.isActive ? "" : "text-ink-2"}>{u.name}</span>}
            subtitle={
              // Значки — под именем: рядом с ним они ломали имя по словам.
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>{roleLabel(u.role === "OWNER" ? "OWNER" : "MANAGER", locale)}</span>
                {!u.isActive && <Badge variant="neutral">{b.disabled}</Badge>}
                {u.telegramId ? (
                  <Badge variant="success">Telegram {maskTelegramId(u.telegramId)}</Badge>
                ) : (
                  <Badge variant="warning">{accountsDict[locale].tgNotLinked}</Badge>
                )}
              </span>
            }
          />
        ))}
      </ListSection>
    </main>
  );
}
