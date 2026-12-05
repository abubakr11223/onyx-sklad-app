// «Сотрудники» (OWN-03) — управление аккаунтами. ТОЛЬКО OWNER (canManageAccounts).
// Server component, force-dynamic. Ролевой гейт (defense-in-depth, как
// /karta-sklada / /istoriya): нет права → <NoAccess/>. Все мутации — server
// actions (accounts/actions.ts), которые ПОВТОРНО проверяют право на сервере.
//
// U2-C — экран-список: имя, роль, статус (+ предупреждение про Telegram у
// складчика). Тап по строке → карточка /accounts/[id] со всеми действиями
// (роль, логин, пароль, телефон, Telegram, закупочная цена, деактивация).
// Здесь остаются: здоровье Telegram, заявки на доступ и «Новый аккаунт».

import Link from "next/link";
import type { Metadata } from "next";
import { PhoneIcon, ChevronDownIcon, DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import common from "@/i18n/common";
import accountsDict from "@/i18n/accounts";
import { roleLabel } from "@/lib/role-labels";
import { isWarehouseRole } from "@/lib/permissions";
import type { Role } from "@/lib/permissions";
import { CREATABLE_ROLES, MIN_PASSWORD_LENGTH } from "@/lib/accounts";
import {
  createAccount,
  approveTelegramRequest,
  rejectTelegramRequest,
} from "./actions";
import { mapFlashCode, mapOkFlash } from "@/lib/form-errors";
import {
  isDemoWarehouseAccount,
  telegramIdMatchesOwner,
} from "@/lib/photo-requests";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Field, { inputClass } from "@/components/ui/Field";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: accountsDict[await getLocale()].metaTitle };
}

// Коды ошибок/успеха из query (server actions редиректят сюда) → баннер на
// языке интерфейса (src/i18n/accounts.ts: errors / ok).

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  // ⚠️ XAVFSIZLIK GATE'i — ПЕРВЫМ делом. ТОЛЬКО реальная сессия (getRealSessionUser),
  // а НЕ demo-shim. Демо-роль `onyx_demo_role=OWNER` больше НЕ открывает эту страницу.
  const me = await getRealSessionUser();
  if (!me || me.role !== "OWNER") {
    return (
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const locale = await getLocale();
  const m = accountsDict[locale];
  const c = common[locale];
  // Unknown codes never silent (structural — form-errors mapFlash*).
  const okMsg = mapOkFlash(sp.ok, m.ok, m.okFallback);
  const errMsg = mapFlashCode(
    sp.error,
    { ...m.errors, password: m.errorPassword(MIN_PASSWORD_LENGTH) },
    m.errorFallback,
  );

  const users = await db.user.findMany({
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      phone: true,
      telegramId: true,
      canSeePurchasePrice: true,
    },
  });

  // W11-A — warehouse Telegram health (who gets photo tasks).
  const ownerTelegramIds = users
    .filter((u) => u.role === "OWNER" && u.telegramId)
    .map((u) => u.telegramId);
  // Зав. складом тоже получает фото-задания — панель здоровья Telegram
  // обязана его учитывать, иначе «все привязаны» будет ложью.
  const warehouseRows = users.filter((u) => isWarehouseRole(u.role));
  const activeWarehouse = warehouseRows.filter((u) => u.isActive);
  const linkedWarehouse = activeWarehouse.filter((u) => u.telegramId);
  const demoLinkedWarehouse = linkedWarehouse.filter((u) =>
    isDemoWarehouseAccount(u),
  );
  const ownerChatOnWarehouse = linkedWarehouse.filter((u) =>
    telegramIdMatchesOwner(u.telegramId, ownerTelegramIds),
  );
  // Кого чинить — ссылками на карточки (там «Отвязать Telegram»).
  const fixRows = ownerChatOnWarehouse.length > 0 ? ownerChatOnWarehouse : demoLinkedWarehouse;

  // Onboarding — заявки на доступ через Telegram (PENDING): человек нажал /start
  // и поделился контактом, но телефон не привязан ни к одному аккаунту.
  const tgRequests = await db.telegramAccessRequest.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      username: true,
      phone: true,
      telegramId: true,
    },
  });

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h1 className="text-display font-semibold text-ink">{m.title}</h1>
        {/* ТЗ №20 L — партнёров (тип, закреплённый менеджер) ведут в «Партнёрах». */}
        <nav className="flex gap-4 text-sm">
          <Link
            href="/partnery"
            className="flex min-h-11 items-center text-honey-ink hover:underline desk:min-h-9"
          >
            {m.linkPartners}
          </Link>
          <Link
            href="/accounts/bot"
            className="flex min-h-11 items-center text-honey-ink hover:underline desk:min-h-9"
          >
            {m.linkBot}
          </Link>
        </nav>
      </header>

      {okMsg && (
        <Alert variant="success" className="mb-4">
          {okMsg}
        </Alert>
      )}
      {errMsg && (
        <Alert variant="danger" className="mb-4">
          {errMsg}
        </Alert>
      )}

      {/* W11-A — кто получает фотозапросы в Telegram: одна строка, тревога —
          только когда что-то не так (со ссылками на карточки). */}
      {linkedWarehouse.length === 0 ? (
        <Alert variant="danger" title={m.tgPanelTitle} className="mb-4">
          {m.tgPanelNobody}
        </Alert>
      ) : fixRows.length > 0 ? (
        <Alert variant="danger" title={m.tgPanelTitle} className="mb-4">
          <p>
            {ownerChatOnWarehouse.length > 0 ? (
              <>
                {m.ownerChatBefore}
                <strong>{m.ownerChatStrong}</strong>
                {m.ownerChatAfter}
              </>
            ) : (
              m.demoTgLeft
            )}
          </p>
          <p className="mt-1">
            {m.fixWho}{" "}
            {fixRows.map((u, i) => (
              <span key={u.id}>
                {i > 0 && ", "}
                <Link href={`/accounts/${u.id}`} className="font-semibold underline">
                  {u.name}
                </Link>
              </span>
            ))}
          </p>
        </Alert>
      ) : (
        <p className="mb-4 text-sm text-ink-2">
          {m.tgPanelSummary(linkedWarehouse.length, activeWarehouse.length)}
        </p>
      )}

      {/* ── Заявки на доступ через Telegram (onboarding) ── */}
      {tgRequests.length > 0 && (
        <Card className="mb-4 border-honey">
          <h2 className="mb-1 text-base font-semibold text-ink">
            {m.tgRequestsTitle}
          </h2>
          <p className="mb-4 text-sm text-ink-2">
            <strong className="text-ink">{m.tgRequestsWarn}</strong>
          </p>
          <ul className="space-y-3">
            {tgRequests.map((r) => (
              <li
                key={r.id}
                className="rounded-card border border-line bg-marble p-3"
              >
                <p className="font-semibold text-ink">
                  {r.name ?? m.noName}
                  {r.username && (
                    <span className="ml-2 text-sm font-normal text-ink-2">
                      @{r.username}
                    </span>
                  )}
                </p>
                <p className="tnum text-sm text-ink-2">
                  {r.phone ? <><PhoneIcon className="mr-1 inline align-[-2px]" />{r.phone}</> : m.phoneNotShared}
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
                  <form
                    action={approveTelegramRequest}
                    className="flex flex-wrap items-end gap-2"
                  >
                    <input type="hidden" name="requestId" value={r.id} />
                    <input
                      name="name"
                      defaultValue={r.name ?? ""}
                      placeholder={c.name}
                      required
                      aria-label={m.staffNameAria}
                      className={`${inputClass} sm:max-w-[10rem]`}
                    />
                    <select
                      name="role"
                      defaultValue="WAREHOUSE"
                      aria-label={m.roleLabel}
                      className={inputClass}
                    >
                      {CREATABLE_ROLES.map((rr) => (
                        <option key={rr} value={rr}>
                          {roleLabel(rr as Role, locale)}
                        </option>
                      ))}
                    </select>
                    <SubmitButton size="md">
                      {m.approve}
                    </SubmitButton>
                  </form>
                  <form action={rejectTelegramRequest}>
                    <input type="hidden" name="requestId" value={r.id} />
                    <SubmitButton variant="danger" size="md">
                      {m.reject}
                    </SubmitButton>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* ── Список сотрудников: строка = ссылка на карточку ── */}
      <ul className="overflow-hidden rounded-card border border-line bg-marble">
        {users.map((u) => {
          const isSelf = u.id === me.id;
          // Предупреждение — только складским ролям: им идут фотозапросы
          // (без телефона Telegram тоже не привяжется — подробно в карточке).
          const warn =
            isWarehouseRole(u.role) && u.isActive && !u.telegramId
              ? m.tgNotLinkedWarehouse
              : null;
          return (
            <li key={u.id} className="border-b border-line last:border-b-0">
              <Link
                href={`/accounts/${u.id}`}
                className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-stone-100 desk:min-h-12"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">
                    {u.name}
                    {isSelf && (
                      <span className="ml-2 text-xs font-normal text-ink-2">
                        {m.thisIsYou}
                      </span>
                    )}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Badge variant="neutral">{roleLabel(u.role as Role, locale)}</Badge>
                    {u.isActive ? (
                      <Badge variant="success">{m.active}</Badge>
                    ) : (
                      <Badge variant="warning">{m.deactivated}</Badge>
                    )}
                  </p>
                  {warn && <p className="mt-1 text-sm text-warning">{warn}</p>}
                </div>
                <ChevronDownIcon aria-hidden className="shrink-0 -rotate-90 text-ink-2" />
              </Link>
            </li>
          );
        })}
      </ul>

      {/* ── Новый аккаунт: свёрнут, раскрывается по тапу ── */}
      <details className="mt-6">
        <summary className={`${summaryClass} ${buttonClass("secondary", "md")} w-fit`}>
          {m.newAccount}
          <DisclosureChevron />
        </summary>
        <Card className="mt-3">
          <form action={createAccount} className="flex flex-col gap-4">
            <Field id="name" name="name" label={c.name} placeholder={m.namePlaceholder} required />
            <Field
              id="new-email"
              name="email"
              type="email"
              label={m.loginLabel}
              autoComplete="off"
              required
            />
            <Field
              id="new-password"
              name="password"
              type="password"
              label={m.passwordLabel}
              hint={m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
            />
            <Field id="new-role" name="role" label={m.roleLabel}>
              <select
                id="new-role"
                name="role"
                defaultValue="MANAGER"
                className={inputClass}
              >
                {CREATABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r as Role, locale)}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              id="new-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              label={c.phone}
              hint={m.phoneHint}
              autoComplete="off"
            />
            <SubmitButton size="lg" className="w-full desk:w-auto desk:self-start">
              {m.createAccount}
            </SubmitButton>
          </form>
        </Card>
      </details>
    </main>
  );
}
