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
import { PhoneIcon, ChevronDownIcon, SendIcon } from "@/components/ui/Icons";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import common from "@/i18n/common";
import accountsDict from "@/i18n/accounts";
import { roleLabel } from "@/lib/role-labels";
import { capabilitiesForUser, isWarehouseRole } from "@/lib/permissions";
import type { Role } from "@/lib/permissions";
import { CREATABLE_ROLES, MIN_PASSWORD_LENGTH } from "@/lib/accounts";
import {
  createAccount,
  approveTelegramRequest,
  rejectTelegramRequest,
} from "./actions";
import {
  TWO_FACTOR_POLICIES,
  policyRequiresTwoFactor,
  readTwoFactorPolicy,
} from "@/lib/two-factor";
import twoFactorDict from "@/i18n/two-factor";
import AccountsTabs from "./roles/AccountsTabs";
import InfoHint from "@/components/InfoHint";
import { setTwoFactorPolicyAction } from "./two-factor-actions";
import { mapFlashCode, mapOkFlash } from "@/lib/form-errors";
import {
  isDemoWarehouseAccount,
  telegramIdMatchesOwner,
} from "@/lib/photo-requests";
import NoAccess from "@/components/NoAccess";
import { inputClass } from "@/components/ui/Field";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection, RowIcon, sectionTitleClass } from "@/components/ui/List";
import { LIST_BLOCK } from "@/components/ui/ios";
import {
  Avatar,
  FORM_MAIN,
  FormRow,
  FormSection,
  RichRow,
  SearchBar,
  SelectChevrons,
  rowInputClass,
  rowInputWideClass,
  rowSelectClass,
} from "@/app/_ui-office/ios";

export const dynamic = "force-dynamic";

/** С какого числа сотрудников над списком появляется поиск. */
const SEARCH_FROM = 8;

export async function generateMetadata(): Promise<Metadata> {
  return { title: accountsDict[await getLocale()].metaTitle };
}

// Коды ошибок/успеха из query (server actions редиректят сюда) → баннер на
// языке интерфейса (src/i18n/accounts.ts: errors / ok).

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; q?: string }>;
}) {
  // ⚠️ XAVFSIZLIK GATE'i — ПЕРВЫМ делом. ТОЛЬКО реальная сессия (getRealSessionUser),
  // а НЕ demo-shim. Демо-роль `onyx_demo_role=OWNER` больше НЕ открывает эту страницу.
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
  const m = accountsDict[locale];
  const c = common[locale];
  // Unknown codes never silent (structural — form-errors mapFlash*).
  const tf = twoFactorDict[locale];
  const okMsg = mapOkFlash(sp.ok, { ...m.ok, twofa_policy: tf.policySaved }, m.okFallback);
  const errMsg = mapFlashCode(
    sp.error,
    { ...m.errors, password: m.errorPassword(MIN_PASSWORD_LENGTH) },
    m.errorFallback,
  );
  const twoFactorPolicy = await readTwoFactorPolicy();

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
      roleDefinition: { select: { name: true } }, // T-14 — своя роль
    },
  });

  // Поиск по списку (имя, логин, телефон, роль) — когда сотрудников много.
  const q = (sp.q ?? "").trim().slice(0, 60);
  const needle = q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  const shownUsers = needle
    ? users.filter(
        (u) =>
          u.name.toLowerCase().includes(needle) ||
          (u.email ?? "").toLowerCase().includes(needle) ||
          (digits.length >= 3 && (u.phone ?? "").replace(/\D/g, "").includes(digits)) ||
          (u.roleDefinition?.name ?? roleLabel(u.role as Role, locale)).toLowerCase().includes(needle),
      )
    : users;

  // T-16 — кому код обязателен по политике, но Telegram не привязан (код не придёт).
  const twoFactorUncovered = users.filter(
    (u) => u.isActive && !u.telegramId && policyRequiresTwoFactor(twoFactorPolicy, u.role),
  ).length;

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
    <main className={FORM_MAIN}>
      <PageHeader title={m.title} />
      {/* T-14 — вкладки «Сотрудники | Роли». */}
      <AccountsTabs active="staff" locale={locale} />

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

      {/* ТЗ №20 L — партнёров (тип, закреплённый менеджер) ведут в «Партнёрах». */}
      <ListSection>
        <ListRow
          href="/partnery"
          media={
            <RowIcon tone="ink">
              <PeopleGlyph />
            </RowIcon>
          }
          title={m.linkPartners}
        />
        <ListRow
          href="/accounts/bot"
          media={
            <RowIcon>
              <SendIcon />
            </RowIcon>
          }
          title={m.linkBot}
        />
      </ListSection>

      {/* W11-A — кто получает фотозапросы в Telegram: одна строка, тревога —
          только когда что-то не так (со ссылками на карточки). */}
      {linkedWarehouse.length === 0 ? (
        <Alert variant="danger" title={m.tgPanelTitle} className="mb-6">
          {m.tgPanelNobody}
        </Alert>
      ) : fixRows.length > 0 ? (
        <Alert variant="danger" title={m.tgPanelTitle} className="mb-6">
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
      ) : null}

      {/* ── Заявки на доступ через Telegram (onboarding) ── */}
      {tgRequests.length > 0 && (
        <section className="mb-6">
          <h2 className={sectionTitleClass}>{m.tgRequestsTitle}</h2>
          <p className="mb-2 px-4 text-[13px] font-medium text-ink">{m.tgRequestsWarn}</p>
          <ul className={LIST_BLOCK}>
            {tgRequests.map((r) => (
              <RichRow
                key={r.id}
                media={<Avatar name={r.name ?? r.username ?? "?"} />}
                title={
                  <span className="font-semibold">
                    {r.name ?? m.noName}
                    {r.username && <span className="ml-2 text-[15px] font-normal text-ink-2">@{r.username}</span>}
                  </span>
                }
                subtitle={
                  r.phone ? (
                    <span className="tnum">
                      <PhoneIcon className="mr-1 inline align-[-2px]" />
                      {r.phone}
                    </span>
                  ) : (
                    m.phoneNotShared
                  )
                }
              >
                <form action={approveTelegramRequest} className="mt-3 flex flex-col gap-2">
                  <input type="hidden" name="requestId" value={r.id} />
                  <input
                    name="name"
                    defaultValue={r.name ?? ""}
                    placeholder={c.name}
                    required
                    aria-label={m.staffNameAria}
                    className={inputClass}
                  />
                  <select name="role" defaultValue="WAREHOUSE" aria-label={m.roleLabel} className={inputClass}>
                    {CREATABLE_ROLES.map((rr) => (
                      <option key={rr} value={rr}>
                        {roleLabel(rr as Role, locale)}
                      </option>
                    ))}
                  </select>
                  <SubmitButton size="md">{m.approve}</SubmitButton>
                </form>
                <form action={rejectTelegramRequest} className="mt-2">
                  <input type="hidden" name="requestId" value={r.id} />
                  <SubmitButton variant="danger" size="md" className="w-full">
                    {m.reject}
                  </SubmitButton>
                </form>
              </RichRow>
            ))}
          </ul>
        </section>
      )}

      {/* ── Список сотрудников: строка = ссылка на карточку ── */}
      <section className="mb-6">
        {(users.length > SEARCH_FROM || q) && (
          <form method="get" action="/accounts" className="mb-3">
            <SearchBar defaultValue={q} placeholder={m.searchPlaceholder} label={m.searchPlaceholder} submitLabel={c.search} />
          </form>
        )}
        {shownUsers.length === 0 && (
          <p className="rounded-card bg-marble px-4 py-6 text-center text-ink-2">{m.nothingFound}</p>
        )}
        <ul className={shownUsers.length === 0 ? "hidden" : LIST_BLOCK}>
          {shownUsers.map((u) => {
            const isSelf = u.id === me.id;
            // Предупреждение — только складским ролям: им идут фотозапросы
            // (без телефона Telegram тоже не привяжется — подробно в карточке).
            const warn =
              isWarehouseRole(u.role) && u.isActive && !u.telegramId ? m.tgNotLinkedWarehouse : null;
            return (
              <RichRow
                key={u.id}
                href={`/accounts/${u.id}`}
                media={<Avatar name={u.name} />}
                title={
                  <span className={`font-semibold ${u.isActive ? "" : "text-ink-2"}`}>
                    {u.name}
                    {isSelf && <span className="ml-2 text-[13px] font-normal text-ink-2">{m.thisIsYou}</span>}
                  </span>
                }
                after={!u.isActive ? <Badge variant="warning">{m.deactivated}</Badge> : undefined}
                subtitle={
                  <>
                    {u.roleDefinition?.name ?? roleLabel(u.role as Role, locale)}
                    {u.isActive && <> · {m.active}</>}
                    {warn && <span className="block text-amber">{warn}</span>}
                  </>
                }
              />
            );
          })}
        </ul>
        {linkedWarehouse.length > 0 && fixRows.length === 0 && (
          <p className="px-4 pt-2 text-[13px] text-ink-2">
            {m.tgPanelSummary(linkedWarehouse.length, activeWarehouse.length)}
          </p>
        )}
      </section>

      {/* ── T-16: обязателен ли код из Telegram при входе ── */}
      <form action={setTwoFactorPolicyAction}>
        <FormSection
          title={
            <span className="inline-flex items-center gap-1">
              {tf.policyTitle}
              <InfoHint text={tf.policyFooter} />
            </span>
          }
        >
          {twoFactorUncovered > 0 && (
            <li className="flex min-h-11 items-center px-4">
              <Badge variant="warning">{tf.uncovered(twoFactorUncovered)}</Badge>
            </li>
          )}
          <FormRow label={tf.policyLabel} htmlFor="twofa-policy">
            <select id="twofa-policy" name="policy" defaultValue={twoFactorPolicy} className={rowSelectClass}>
              {TWO_FACTOR_POLICIES.map((p) => (
                <option key={p} value={p}>
                  {tf.policy[p]}
                </option>
              ))}
            </select>
            <SelectChevrons />
          </FormRow>
          <li>
            <SubmitButton variant="ghost" className="w-full rounded-none">
              {tf.policySave}
            </SubmitButton>
          </li>
        </FormSection>
      </form>

      {/* ── Новый аккаунт: строка-раскрывашка, форма — список iOS ── */}
      <details className="group/new mb-6">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-card bg-marble px-4 py-3 text-[17px] font-medium text-honey-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 active:bg-ink/[0.06] [&::-webkit-details-marker]:hidden">
          <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span className="flex-1">{m.newAccount}</span>
          <ChevronDownIcon className="shrink-0 text-ink-2 transition-transform duration-150 group-open/new:rotate-180" />
        </summary>
        <form action={createAccount} className="mt-4">
          <FormSection footer={m.phoneHint}>
            <FormRow label={c.name} htmlFor="name" required>
              <input id="name" name="name" placeholder={m.namePlaceholder} required className={rowInputClass} />
            </FormRow>
            <FormRow label={m.loginLabel} htmlFor="new-email" stacked required>
              <input
                id="new-email"
                name="email"
                type="email"
                autoComplete="off"
                autoCapitalize="none"
                required
                className={rowInputWideClass}
              />
            </FormRow>
            <FormRow
              label={m.passwordLabel}
              htmlFor="new-password"
              stacked
              required
              hint={m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}
            >
              <input
                id="new-password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                className={rowInputWideClass}
              />
            </FormRow>
            <FormRow label={m.roleLabel} htmlFor="new-role">
              <select id="new-role" name="role" defaultValue="MANAGER" className={rowSelectClass}>
                {CREATABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r as Role, locale)}
                  </option>
                ))}
              </select>
              <SelectChevrons />
            </FormRow>
            <FormRow label={c.phone} htmlFor="new-phone">
              <input
                id="new-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                placeholder="+998"
                className={rowInputClass}
              />
            </FormRow>
          </FormSection>
          <SubmitButton size="lg" className="-mt-2 w-full">
            {m.createAccount}
          </SubmitButton>
        </form>
      </details>
    </main>
  );
}

/** Значок «люди» для строки «Партнёры». */
function PeopleGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.5 3.5 5.2" />
    </svg>
  );
}
