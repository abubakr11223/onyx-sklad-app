// «Сотрудники» (OWN-03) — управление аккаунтами. ТОЛЬКО OWNER (canManageAccounts).
// Server component, force-dynamic. Ролевой гейт (defense-in-depth, как
// /karta-sklada / /istoriya): нет права → <NoAccess/>. Все мутации — server
// actions (accounts/actions.ts), которые ПОВТОРНО проверяют право на сервере.
//
// Список: имя, логин (email), роль (RU), статус. Действия: создать (MANAGER/
// WAREHOUSE), сменить роль (MANAGER↔WAREHOUSE), сбросить пароль, деактивировать
// (soft). OWNER — корневой аккаунт: его нельзя удалить/сменить роль; сам владелец
// может сменить СВОЙ пароль (после seed-дефолта).

import { PhoneIcon, SendIcon, DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import common from "@/i18n/common";
import accountsDict from "@/i18n/accounts";
import { roleLabel } from "@/lib/role-labels";
import { isWarehouseRole } from "@/lib/permissions";
import type { Role } from "@/lib/permissions";
import {
  CREATABLE_ROLES,
  MIN_PASSWORD_LENGTH,
  TOGGLEABLE_ROLES,
  isToggleableRole,
} from "@/lib/accounts";
import {
  createAccount,
  deleteAccount,
  reactivateAccount,
  changeRole,
  resetPassword,
  changePhone,
  changeEmail,
  changeTelegramId,
  unlinkTelegram,
  setCanSeePurchasePrice,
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
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";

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
  // Владелец сам есть в списке — его логин нужен для префилла блока «Мой аккаунт».
  const meRow = users.find((u) => u.id === me.id);

  // W11-A — warehouse Telegram health (who gets photo tasks).
  const ownerTelegramIds = users
    .filter((u) => u.role === "OWNER" && u.telegramId)
    .map((u) => u.telegramId);
  // Зав. складом тоже получает фото-задания — панель здоровья Telegram
  // обязана его учитывать, иначе «все привязаны» будет ложью.
  const warehouseRows = users.filter((u) => isWarehouseRole(u.role));
  const linkedWarehouse = warehouseRows.filter(
    (u) => u.isActive && u.telegramId,
  );
  const demoLinkedWarehouse = linkedWarehouse.filter((u) =>
    isDemoWarehouseAccount(u),
  );
  const ownerChatOnWarehouse = linkedWarehouse.filter((u) =>
    telegramIdMatchesOwner(u.telegramId, ownerTelegramIds),
  );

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
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-6">
        <h1 className="text-display font-semibold text-ink">
          {m.title}
        </h1>
        {/* ТЗ №20 L — партнёров (тип, закреплённый менеджер) ведут в «Партнёрах». */}
        <p className="mt-1 text-sm text-ink-2">
          {m.introPartnersBefore}
          <a href="/partnery" className="font-semibold text-gold-deep underline">
            {m.introPartnersLink}
          </a>
          {m.introBotBefore}
          <a href="/accounts/bot" className="font-semibold text-gold-deep underline">
            {m.introBotLink}
          </a>
          {m.introEnd}
        </p>
      </header>

      {/* W11-A — who receives photo tasks in Telegram (self-correcting panel). */}
      <Card className="mb-6 border-honey">
        <h2 className="mb-1 text-base font-semibold text-ink">
          {m.tgPanelTitle}
        </h2>
        <p className="mb-3 text-sm text-ink-2">
          {m.tgPanelHint}
        </p>
        {linkedWarehouse.length === 0 ? (
          <Alert variant="danger">
            {m.tgPanelNobody}
          </Alert>
        ) : (
          <ul className="space-y-2">
            {warehouseRows.map((u) => {
              const demo = isDemoWarehouseAccount(u);
              const linked = Boolean(u.telegramId);
              const isOwnerChat = telegramIdMatchesOwner(
                u.telegramId,
                ownerTelegramIds,
              );
              return (
                <li
                  key={`tg-health-${u.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-field border border-line bg-ink/[0.02] px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-ink">{u.name}</span>
                    {demo && (
                      <span className="ml-1.5 font-semibold text-warning">
                        {m.demoTag}
                      </span>
                    )}
                    {!u.isActive && (
                      <span className="ml-1.5 text-ink-2">{m.inactiveTag}</span>
                    )}
                    <p className="tnum text-ink-2">
                      {linked ? (
                        <>
                          TG: {u.telegramId}
                          {isOwnerChat && (
                            <span className="ml-1 font-semibold text-danger">
                              {m.yourPersonalTg}
                            </span>
                          )}
                          {demo && linked && !isOwnerChat && (
                            <span className="ml-1 text-warning">
                              {m.checkNotYours}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-warning">{m.tgNotLinked}</span>
                      )}
                    </p>
                  </div>
                  {linked && u.isActive && (
                    <form action={unlinkTelegram}>
                      <input type="hidden" name="userId" value={u.id} />
                      <input type="hidden" name="next" value="/accounts" />
                      <Button type="submit" variant="danger" size="sm">
                        {m.unlinkTg}
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {(demoLinkedWarehouse.length > 0 ||
          ownerChatOnWarehouse.length > 0) && (
          <Alert variant="danger" className="mt-3">
            {ownerChatOnWarehouse.length > 0 ? (
              <>
                {m.ownerChatBefore}<strong>{m.ownerChatStrong}</strong>{m.ownerChatAfter}
              </>
            ) : (
              <>
                {m.demoTgLeft}
              </>
            )}
          </Alert>
        )}
      </Card>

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

      {/* ── Мой аккаунт: владелец сам меняет свой логин и пароль (без разработчика) ── */}
      <Card className="mb-6">
        <h2 className="mb-4 text-base font-semibold text-ink">
          {m.myAccount}
        </h2>
        <div className="flex flex-col gap-3">
          <form action={changeEmail} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="userId" value={me.id} />
            <input
              type="email"
              name="email"
              defaultValue={meRow?.email ?? ""}
              placeholder="my@example.com"
              autoComplete="off"
              aria-label={m.myLoginAria}
              className={`${inputClass} sm:max-w-xs`}
              required
            />
            <Button type="submit" variant="secondary" size="sm">
              {m.saveLogin}
            </Button>
          </form>
          <form action={resetPassword} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="userId" value={me.id} />
            <input
              type="password"
              name="password"
              placeholder={m.newPasswordPlaceholder(MIN_PASSWORD_LENGTH)}
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
              aria-label={m.myNewPasswordAria}
              className={`${inputClass} sm:max-w-xs`}
            />
            <Button type="submit" variant="secondary" size="sm">
              {m.changePassword}
            </Button>
          </form>
          {/* Мой Telegram ID — владелец может привязать/отвязать TG на свой
              аккаунт. Полезно, если TG был привязан для тестов и фотозапросы
              приходят владельцу — очистить, и они будут идти только складчикам. */}
          <form action={changeTelegramId} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="userId" value={me.id} />
            <input
              type="text"
              name="telegramId"
              inputMode="numeric"
              pattern="[0-9]*"
              defaultValue={meRow?.telegramId ?? ""}
              placeholder={m.myTgPlaceholder}
              autoComplete="off"
              aria-label={m.myTgAria}
              className={`${inputClass} sm:max-w-xs`}
            />
            <Button type="submit" variant="secondary" size="sm">
              {m.saveTgId}
            </Button>
          </form>
          {meRow?.telegramId ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-ink-2">
                {m.myTgLinked(meRow.telegramId)}
              </p>
              <form action={unlinkTelegram}>
                <input type="hidden" name="userId" value={me.id} />
                <input type="hidden" name="next" value="/accounts" />
                <Button type="submit" variant="danger" size="sm">
                  {m.unlinkMyTg}
                </Button>
              </form>
            </div>
          ) : null}
        </div>
      </Card>

      {/* ── Создать аккаунт ── */}
      {/* ТЗ №21 А4 — форма в колонке до 760 px, кнопка по ширине текста. */}
      <Card className="mb-6 max-w-[760px]">
        <h2 className="mb-4 text-base font-semibold text-ink">
          {m.newAccount}
        </h2>
        <form action={createAccount} className="flex flex-col gap-4">
          <Field id="name" name="name" label={c.name} placeholder={m.namePlaceholder} required />
          <Field
            id="new-email"
            name="email"
            type="email"
            label={m.loginLabel}
            placeholder="dilshod@example.com"
            autoComplete="off"
            required
          />
          <Field
            id="new-password"
            name="password"
            type="password"
            label={m.passwordLabel}
            placeholder={m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}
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
            placeholder="+998 90 123 45 67"
            hint={m.phoneHint}
            autoComplete="off"
          />
          <Button type="submit" className="self-start">
            {m.createAccount}
          </Button>
        </form>
      </Card>

      {/* ── Заявки на доступ через Telegram (onboarding) ── */}
      {tgRequests.length > 0 && (
        <Card className="mb-6 border-honey">
          <h2 className="mb-1 text-base font-semibold text-ink">
            {m.tgRequestsTitle}
          </h2>
          <p className="mb-4 text-sm text-ink-2">
            {m.tgRequestsHint}{" "}
            <strong className="text-ink">
              {m.tgRequestsWarn}
            </strong>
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
                    <Button type="submit" size="sm">
                      {m.approve}
                    </Button>
                  </form>
                  <form action={rejectTelegramRequest}>
                    <input type="hidden" name="requestId" value={r.id} />
                    <Button type="submit" variant="danger" size="sm">
                      {m.reject}
                    </Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* ── Список аккаунтов ── */}
      <ul className="space-y-3">
        {users.map((u) => {
          const isOwner = u.role === "OWNER";
          const isSelf = u.id === me?.id;
          // Смена роли (2026-08-12): ролей стало три — менеджер, складчик и
          // зав. складом, поэтому бинарного тумблера больше нет, здесь выбор.
          // PARTNER не входит: у него отдельный флоу заявок.
          const isRoleToggleable = isToggleableRole(u.role);
          // Деактивация / сброс пароля — для любого НЕ-владельца (вкл. PARTNER,
          // A1): владелец должен уметь управлять созданными им партнёр-аккаунтами.
          const isManageable = !isOwner;

          return (
            <li key={u.id}>
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      {u.name}
                      {isSelf && (
                        <span className="ml-2 text-xs font-normal text-ink-2">
                          {m.thisIsYou}
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-ink-2">
                      {u.email ?? m.noLogin}
                    </p>
                    <p className="text-sm">
                      {u.phone ? (
                        <span className="tnum text-ink-2"><PhoneIcon className="mr-1 inline align-[-2px]" />{u.phone}</span>
                      ) : isWarehouseRole(u.role) ? (
                        <span className="text-warning">
                          {m.noPhoneWarehouse}
                        </span>
                      ) : (
                        <span className="text-ink-2">{m.noPhone}</span>
                      )}
                    </p>
                    <p className="text-sm">
                      {u.telegramId ? (
                        <span className="tnum text-ink-2">
                          <SendIcon className="mr-1 inline align-[-2px]" />TG ID: {u.telegramId}
                          {isWarehouseRole(u.role) &&
                            isDemoWarehouseAccount(u) && (
                              <span className="ml-1 font-semibold text-warning">
                                {m.demoTag}
                              </span>
                            )}
                          {isWarehouseRole(u.role) &&
                            telegramIdMatchesOwner(
                              u.telegramId,
                              ownerTelegramIds,
                            ) && (
                              <span className="ml-1 font-semibold text-danger">
                                {m.yourChat}
                              </span>
                            )}
                        </span>
                      ) : isWarehouseRole(u.role) ? (
                        <span className="text-warning">
                          {m.tgNotLinkedWarehouse}
                        </span>
                      ) : (
                        <span className="text-ink-2">
                          {m.tgNotLinkedOther}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="neutral">{roleLabel(u.role as Role, locale)}</Badge>
                    {u.isActive ? (
                      <Badge variant="success">{m.active}</Badge>
                    ) : (
                      <Badge variant="warning">{m.deactivated}</Badge>
                    )}
                  </div>
                </div>
                {/* Действия — только для активных не-владельцев. Свой аккаунт
                    (владелец) управляется в блоке «Мой аккаунт» вверху. */}
                {/* ТЗ №21 А4 — формы сотрудника свёрнуты, открываются
                    по «Изменить». Состав действий прежний. */}
                {u.isActive && isManageable && (
                  <details className="mt-3 border-t border-line pt-3">
                    <summary className={`${summaryClass} min-h-11 w-fit text-sm font-medium text-honey-ink md:min-h-9`}>
                      {c.edit}
                      <DisclosureChevron />
                    </summary>
                  <div className="mt-3 flex flex-col gap-3">
                    {/* W11-A one-click unlink on every linked non-owner card. */}
                    {u.telegramId && (
                      <form action={unlinkTelegram}>
                        <input type="hidden" name="userId" value={u.id} />
                        <input type="hidden" name="next" value="/accounts" />
                        <Button type="submit" variant="danger" size="sm">
                          {m.unlinkTg}
                        </Button>
                      </form>
                    )}
                    {/* Смена роли — выбор из складско-менеджерских ролей.
                        Зав. складом отличается от складчика одним правом:
                        менять количество партии. */}
                    {isRoleToggleable && (
                      <form
                        action={changeRole}
                        className="flex flex-wrap items-end gap-2"
                      >
                        <input type="hidden" name="userId" value={u.id} />
                        <label className="sr-only" htmlFor={`role-${u.id}`}>
                          {m.roleLabel}
                        </label>
                        <select
                          id={`role-${u.id}`}
                          name="role"
                          defaultValue={u.role}
                          className={inputClass + " w-auto"}
                        >
                          {TOGGLEABLE_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {roleLabel(r as Role, locale)}
                            </option>
                          ))}
                        </select>
                        <Button type="submit" variant="secondary" size="sm">
                          {m.changeRole}
                        </Button>
                      </form>
                    )}

                    {/* Логин (email) — владелец правит любой не-владельческий. */}
                    <form
                      action={changeEmail}
                      className="flex flex-wrap items-end gap-2"
                    >
                      <input type="hidden" name="userId" value={u.id} />
                      <input
                        type="email"
                        name="email"
                        defaultValue={u.email ?? ""}
                        placeholder="dilshod@example.com"
                        autoComplete="off"
                        required
                        aria-label={m.loginAria(u.name)}
                        className={`${inputClass} sm:max-w-xs`}
                      />
                      <Button type="submit" variant="secondary" size="sm">
                        {m.saveLogin}
                      </Button>
                    </form>

                    {/* Сброс пароля сотрудника (если забыл). */}
                    <form
                      action={resetPassword}
                      className="flex flex-wrap items-end gap-2"
                    >
                      <input type="hidden" name="userId" value={u.id} />
                      <input
                        type="password"
                        name="password"
                        placeholder={m.newPasswordPlaceholder(MIN_PASSWORD_LENGTH)}
                        autoComplete="new-password"
                        minLength={MIN_PASSWORD_LENGTH}
                        required
                        aria-label={m.newPasswordAria(u.name)}
                        className={`${inputClass} sm:max-w-xs`}
                      />
                      <Button type="submit" variant="secondary" size="sm">
                        {m.setPassword}
                      </Button>
                    </form>

                    {/* Телефон — по нему складчик привязывает Telegram (/start).
                        Пусто + сохранить → телефон очищается. */}
                    {isManageable && (
                      <form
                        action={changePhone}
                        className="flex flex-wrap items-end gap-2"
                      >
                        <input type="hidden" name="userId" value={u.id} />
                        <input
                          type="tel"
                          name="phone"
                          inputMode="tel"
                          defaultValue={u.phone ?? ""}
                          placeholder="+998 90 123 45 67"
                          autoComplete="off"
                          aria-label={m.phoneAria(u.name)}
                          className={`${inputClass} sm:max-w-xs`}
                        />
                        <Button type="submit" variant="secondary" size="sm">
                          {m.savePhone}
                        </Button>
                      </form>
                    )}

                    {/* Telegram ID — вручную. Пусто + сохранить → отвязать.
                        Если введённый ID уже занят другим аккаунтом — у того
                        аккаунта TG очищается автоматически (одна привязка —
                        один аккаунт). Полезно: перевесить складчика на нужный
                        аккаунт без повторного /start. */}
                    {isManageable && (
                      <form
                        action={changeTelegramId}
                        className="flex flex-wrap items-end gap-2"
                      >
                        <input type="hidden" name="userId" value={u.id} />
                        <input
                          type="text"
                          name="telegramId"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          defaultValue={u.telegramId ?? ""}
                          placeholder={m.tgIdPlaceholder}
                          autoComplete="off"
                          aria-label={m.tgIdAria(u.name)}
                          className={`${inputClass} sm:max-w-xs`}
                        />
                        <Button type="submit" variant="secondary" size="sm">
                          {m.saveTgId}
                        </Button>
                      </form>
                    )}

                    {/* §5.8: canSeePurchasePrice — менеджер закупочную/маржу
                        видит только если OWNER явно разрешил. Checkbox +
                        сохранить (server action). Сейчас: да/нет в подписи. */}
                    {isManageable && (
                      <form
                        action={setCanSeePurchasePrice}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <input type="hidden" name="userId" value={u.id} />
                        {/* Tartib muhim: checked bo'lsa birinchi "true",
                            aks holda faqat yashirin "false" ketadi. */}
                        <label className="flex items-center gap-2 text-sm text-ink">
                          <input
                            type="checkbox"
                            name="value"
                            value="true"
                            defaultChecked={u.canSeePurchasePrice}
                            aria-label={m.purchaseAria(u.name)}
                            className="size-4 accent-gold-deep"
                          />
                          <span>
                            {m.purchaseLabel}
                            <span className="ml-1 text-ink-2">
                              {u.canSeePurchasePrice ? m.purchaseNowYes : m.purchaseNowNo}
                            </span>
                          </span>
                        </label>
                        <input type="hidden" name="value" value="false" />
                        <Button type="submit" variant="secondary" size="sm">
                          {c.save}
                        </Button>
                      </form>
                    )}

                    {/* Деактивация — только для не-владельцев и не себя.
                        W3-T3: двухшаговое подтверждение (как шаг подтверждения
                        в «Разбить»): сначала раскрыть, затем подтвердить.
                        Server action без confirm=yes всё равно откажет. */}
                    {isManageable && !isSelf && (
                      <details className="rounded-field border border-danger/30 bg-danger/[0.04] p-3">
                        <summary className={`${summaryClass} text-sm font-semibold text-danger`}>
                          {m.deactivate}
                          <DisclosureChevron />
                        </summary>
                        <p className="mt-2 text-sm text-ink-2">
                          {m.deactivateBefore}<b>{u.name}</b>{m.deactivateAfter}
                        </p>
                        <form action={deleteAccount} className="mt-2">
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="confirm" value="yes" />
                          <Button type="submit" variant="danger" size="sm">
                            {m.deactivateConfirm(u.name)}
                          </Button>
                        </form>
                      </details>
                    )}
                  </div>
                  </details>
                )}

                {/* W3-T3 — деактивированный аккаунт можно вернуть: вход снова
                    откроется по прежнему логину и паролю. */}
                {!u.isActive && isManageable && (
                  <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
                    <form action={reactivateAccount}>
                      <input type="hidden" name="userId" value={u.id} />
                      <Button type="submit" variant="secondary" size="sm">
                        {m.activate}
                      </Button>
                    </form>
                  </div>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
