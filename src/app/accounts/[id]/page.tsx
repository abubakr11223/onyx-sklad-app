// U2-C — карточка сотрудника (/accounts/[id]): все действия, которые раньше
// жили в раскрывашке «Изменить» на длинной странице списка. ТОЛЬКО OWNER с
// реальной сессией (как /accounts). Мутации — те же server actions; формы шлют
// `back=/accounts/<id>`, и action возвращает сюда же с ?ok= / ?error=.
// Своя карточка владельца — «Мой аккаунт» (логин, пароль, Telegram).

import type { ReactNode } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChevronDownIcon, PhoneIcon, SendIcon } from "@/components/ui/Icons";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import common from "@/i18n/common";
import accountsDict from "@/i18n/accounts";
import { roleLabel } from "@/lib/role-labels";
import { capabilitiesForUser, isWarehouseRole } from "@/lib/permissions";
import type { Role } from "@/lib/permissions";
import { MIN_PASSWORD_LENGTH, TOGGLEABLE_ROLES, isToggleableRole } from "@/lib/accounts";
import {
  deleteAccount,
  reactivateAccount,
  changeRole,
  resetPassword,
  changePhone,
  changeEmail,
  changeTelegramId,
  unlinkTelegram,
  setCanSeePurchasePrice,
  setCanWriteOff,
} from "../actions";
import { policyRequiresTwoFactor, readTwoFactorPolicy } from "@/lib/two-factor";
import twoFactorDict from "@/i18n/two-factor";
import { setEmployeeTwoFactor } from "../two-factor-actions";
import TwoFactorToggle from "@/components/TwoFactorToggle";
import { listActiveRoles } from "@/lib/role-editor";
import { assignRole } from "../roles/actions";
import customRoles from "@/i18n/custom-roles";
import { mapFlashCode, mapOkFlash } from "@/lib/form-errors";
import { isDemoWarehouseAccount, telegramIdMatchesOwner } from "@/lib/photo-requests";
import NoAccess from "@/components/NoAccess";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import PageHeader from "@/components/ui/PageHeader";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { ListRow, ListSection } from "@/components/ui/List";
import {
  FORM_MAIN,
  FormRow,
  FormSection,
  RichRow,
  SelectChevrons,
  Toggle,
  rowInputClass,
  rowInputWideClass,
  rowSelectClass,
} from "@/app/_ui-office/ios";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: accountsDict[await getLocale()].metaTitle };
}


export default async function AccountCardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  // ⚠️ Тот же гейт, что у /accounts: только реальная OWNER-сессия, не demo-shim.
  const me = await getRealSessionUser();
  // T-14 — canManageAccounts: право владельца, ролью не выдаётся (OWNER_ONLY).
  if (!me || !capabilitiesForUser(me).canManageAccounts) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }

  const { id } = await params;
  const sp = await searchParams;
  const locale = await getLocale();
  const m = accountsDict[locale];
  const c = common[locale];
  const tf = twoFactorDict[locale];
  const cr = customRoles[locale];
  const okMsg = mapOkFlash(sp.ok, { ...m.ok, twofa: tf.saved, customrole: cr.ok.assigned }, m.okFallback);
  const errMsg = mapFlashCode(
    sp.error,
    {
      ...m.errors,
      password: m.errorPassword(MIN_PASSWORD_LENGTH),
      twofa_no_telegram: tf.saveErrors.no_telegram,
      twofa_enforced: tf.saveErrors.enforced,
      ...Object.fromEntries(Object.entries(cr.errors).map(([k, v]) => [`customrole_${k}`, v])),
    },
    m.errorFallback,
  );

  const u = await db.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      phone: true,
      telegramId: true,
      canSeePurchasePrice: true,
      canWriteOff: true,
      twoFactorEnabled: true,
      roleDefinitionId: true,
      roleDefinition: { select: { name: true } },
    },
  });
  if (!u) notFound();
  const [twoFactorPolicy, customRoleList] = await Promise.all([
    readTwoFactorPolicy(),
    isToggleableRole(u.role) ? listActiveRoles() : Promise.resolve([]),
  ]);

  const isSelf = u.id === me.id;
  const isOwner = u.role === "OWNER";
  // Деактивация / сброс пароля — для любого НЕ-владельца (вкл. PARTNER, A1).
  const isManageable = !isOwner;
  // Смена роли — только между складско-менеджерскими ролями (PARTNER — нет).
  const isRoleToggleable = isToggleableRole(u.role);
  const warehouse = isWarehouseRole(u.role);
  const back = `/accounts/${encodeURIComponent(u.id)}`;
  const ownerTelegramIds = warehouse
    ? (
        await db.user.findMany({
          where: { role: "OWNER", telegramId: { not: null } },
          select: { telegramId: true },
        })
      ).map((o) => o.telegramId)
    : [];
  const isOwnerChat = warehouse && telegramIdMatchesOwner(u.telegramId, ownerTelegramIds);
  const demo = warehouse && isDemoWarehouseAccount(u);

  const hidden = (
    <>
      <input type="hidden" name="userId" value={u.id} />
      <input type="hidden" name="back" value={back} />
    </>
  );

  // T-16 — код из Telegram при входе: свой аккаунт или активный не-владелец.
  const twoFactorEnforced = policyRequiresTwoFactor(twoFactorPolicy, u.role);
  const twoFactorOn = u.twoFactorEnabled || (twoFactorEnforced && !!u.telegramId);
  const twoFactorBlock = (isSelf || (u.isActive && isManageable)) && (
    <TwoFactorToggle
      action={setEmployeeTwoFactor}
      hidden={hidden}
      title={tf.policyTitle}
      label={tf.toggleLabel}
      saveLabel={c.save}
      enabled={twoFactorOn}
      locked={(!u.telegramId && !u.twoFactorEnabled) || (twoFactorEnforced && twoFactorOn)}
      hint={!u.telegramId ? tf.employeeFooterNoTg : twoFactorEnforced ? tf.employeeFooterEnforced : null}
    />
  );

  return (
    <main className={FORM_MAIN}>
      <PageHeader
        title={u.name}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Badge variant="neutral">{roleLabel(u.role as Role, locale)}</Badge>
            {u.roleDefinition && <Badge variant="info">{u.roleDefinition.name}</Badge>}
            {u.isActive ? (
              <Badge variant="success">{m.active}</Badge>
            ) : (
              <Badge variant="warning">{m.deactivated}</Badge>
            )}
            {isSelf && <span className="text-[15px] text-ink-2">{m.thisIsYou}</span>}
          </span>
        }
      />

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

      {/* Сводка: логин, телефон, Telegram. */}
      <ListSection>
        <ListRow title={m.loginLabel} after={u.email ?? m.noLogin} />
        <ListRow
          title={c.phone}
          href={u.phone ? `tel:${u.phone.replace(/[^\d+]/g, "")}` : undefined}
          external
          chevron={false}
          after={
            u.phone ? (
              <span className="text-honey-ink">
                <PhoneIcon className="mr-1 inline align-[-2px]" />
                {u.phone}
              </span>
            ) : warehouse ? (
              <span className="text-[15px] text-amber">{m.noPhoneWarehouse}</span>
            ) : (
              m.noPhone
            )
          }
        />
        <RichRow
          title="Telegram"
          after={
            u.telegramId ? (
              <span className="text-[15px]">
                <SendIcon className="mr-1 inline align-[-2px]" />
                {u.telegramId}
              </span>
            ) : undefined
          }
          subtitle={
            u.telegramId ? (
              demo || isOwnerChat ? (
                <span className="font-semibold">
                  {demo && <span className="text-amber">{m.demoTag} </span>}
                  {isOwnerChat && <span className="text-carnelian">{m.yourChat}</span>}
                </span>
              ) : undefined
            ) : warehouse ? (
              <span className="text-amber">{m.tgNotLinkedWarehouse}</span>
            ) : (
              m.tgNotLinkedOther
            )
          }
        />
      </ListSection>

      {/* ── Мой аккаунт: владелец сам меняет свой логин, пароль и Telegram ── */}
      {isSelf && (
        <>
          <form action={changeEmail}>
            {hidden}
            <FormSection title={m.myAccount}>
              <FormRow label={m.loginLabel} htmlFor="my-email" stacked required>
                <input
                  id="my-email"
                  name="email"
                  type="email"
                  defaultValue={u.email ?? ""}
                  autoComplete="off"
                  autoCapitalize="none"
                  required
                  className={rowInputWideClass}
                />
              </FormRow>
              <SaveRow>{m.saveLogin}</SaveRow>
            </FormSection>
          </form>
          <form action={resetPassword}>
            {hidden}
            <FormSection footer={m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}>
              <FormRow label={m.newPasswordLabel} htmlFor="my-password" stacked required>
                <input
                  id="my-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  required
                  className={rowInputWideClass}
                />
              </FormRow>
              <SaveRow>{m.changePassword}</SaveRow>
            </FormSection>
          </form>
          {/* Мой телефон — по нему бот узнаёт владельца («Поделиться номером»). */}
          <form action={changePhone}>
            {hidden}
            <FormSection title={m.sectionContacts}>
              <FormRow label={c.phone} htmlFor="my-phone">
                <input
                  id="my-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  defaultValue={u.phone ?? ""}
                  autoComplete="off"
                  placeholder="+998"
                  className={rowInputClass}
                />
              </FormRow>
              <SaveRow>{m.savePhone}</SaveRow>
            </FormSection>
          </form>
          {/* Мой Telegram ID — если TG был привязан для тестов и фотозапросы
              приходят владельцу: очистить — и они пойдут только складчикам. */}
          <form action={changeTelegramId}>
            {hidden}
            <FormSection footer={m.tgIdHint}>
              <FormRow label={m.tgIdLabel} htmlFor="my-tg">
                <input
                  id="my-tg"
                  name="telegramId"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  defaultValue={u.telegramId ?? ""}
                  autoComplete="off"
                  className={rowInputClass}
                />
              </FormRow>
              <SaveRow>{m.saveTgId}</SaveRow>
            </FormSection>
          </form>
          {u.telegramId && (
            <form action={unlinkTelegram}>
              {hidden}
              <FormSection footer={m.myTgLinked(u.telegramId)}>
                <SaveRow danger>{m.unlinkMyTg}</SaveRow>
              </FormSection>
            </form>
          )}
        </>
      )}

      {twoFactorBlock}

      {isOwner && !isSelf && (
        <p className="mb-6 rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">{m.errors.owner_protected}</p>
      )}

      {/* ── Действия над сотрудником (активный не-владелец) ── */}
      {u.isActive && isManageable && (
        <>
          {isRoleToggleable && (
            <form action={changeRole}>
              {hidden}
              <FormSection title={m.sectionRights}>
                <FormRow label={m.roleLabel} htmlFor="role">
                  <select id="role" name="role" defaultValue={u.role} className={rowSelectClass}>
                    {TOGGLEABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {roleLabel(r as Role, locale)}
                      </option>
                    ))}
                  </select>
                  <SelectChevrons />
                </FormRow>
                <SaveRow>{m.changeRole}</SaveRow>
              </FormSection>
            </form>
          )}
          {/* T-14 — своя роль (базовая роль + переопределения). */}
          {isRoleToggleable && (customRoleList.length > 0 || u.roleDefinitionId) && (
            <form action={assignRole}>
              {hidden}
              <FormSection title={cr.assignTitle}>
                <FormRow label={cr.assignTitle} htmlFor="custom-role">
                  <select
                    id="custom-role"
                    name="roleDefinitionId"
                    defaultValue={u.roleDefinitionId ?? ""}
                    className={rowSelectClass}
                  >
                    <option value="">{cr.assignNone}</option>
                    {customRoleList.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · {roleLabel(r.baseRole as Role, locale)}
                      </option>
                    ))}
                  </select>
                  <SelectChevrons />
                </FormRow>
                <SaveRow>{cr.assignSave}</SaveRow>
              </FormSection>
            </form>
          )}
          {/* §5.8: canSeePurchasePrice — закупочную/маржу менеджер видит, только
              если OWNER явно разрешил. Порядок важен: отмечено → первым "true",
              иначе уходит только скрытое "false". */}
          <form action={setCanSeePurchasePrice}>
            {hidden}
            <FormSection
              title={isRoleToggleable ? undefined : m.sectionRights}
              footer={u.canSeePurchasePrice ? m.purchaseNowYes : m.purchaseNowNo}
            >
              <li className="group/row">
                <label className="flex min-h-11 cursor-pointer items-center gap-3 ps-4">
                  <span className="relative flex min-w-0 flex-1 items-center gap-3 py-2 pe-4 hairline-b">
                    <span className="min-w-0 flex-1 text-[17px] text-ink desk:text-[15px]">{m.purchaseLabel}</span>
                    <Toggle name="value" value="true" defaultChecked={u.canSeePurchasePrice} />
                  </span>
                </label>
                <input type="hidden" name="value" value="false" />
              </li>
              <SaveRow>{c.save}</SaveRow>
            </FormSection>
          </form>
          {/* «Списать»: уменьшать остаток партии с причиной — только тем, кому
              владелец включил (владелец может всегда, партнёр — никогда). */}
          {isRoleToggleable && (
            <form action={setCanWriteOff}>
              {hidden}
              <FormSection footer={m.writeOffFooter}>
                <li className="group/row">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 ps-4">
                    <span className="relative flex min-w-0 flex-1 items-center gap-3 py-2 pe-4 hairline-b">
                      <span className="min-w-0 flex-1 text-[17px] text-ink desk:text-[15px]">{m.writeOffLabel}</span>
                      <Toggle name="value" value="true" defaultChecked={u.canWriteOff} />
                    </span>
                  </label>
                  <input type="hidden" name="value" value="false" />
                </li>
                <SaveRow>{c.save}</SaveRow>
              </FormSection>
            </form>
          )}

          <form action={changeEmail}>
            {hidden}
            <FormSection title={m.sectionAccess}>
              <FormRow label={m.loginLabel} htmlFor="email" stacked required>
                <input
                  id="email"
                  name="email"
                  type="email"
                  defaultValue={u.email ?? ""}
                  autoComplete="off"
                  autoCapitalize="none"
                  required
                  className={rowInputWideClass}
                />
              </FormRow>
              <SaveRow>{m.saveLogin}</SaveRow>
            </FormSection>
          </form>
          <form action={resetPassword}>
            {hidden}
            <FormSection footer={m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}>
              <FormRow label={m.newPasswordLabel} htmlFor="password" stacked required>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  required
                  className={rowInputWideClass}
                />
              </FormRow>
              <SaveRow>{m.setPassword}</SaveRow>
            </FormSection>
          </form>

          {/* Телефон — по нему складчик привязывает Telegram (/start).
              Пусто + сохранить — телефон очищается. */}
          <form action={changePhone}>
            {hidden}
            <FormSection title={m.sectionContacts}>
              <FormRow label={c.phone} htmlFor="phone">
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  defaultValue={u.phone ?? ""}
                  autoComplete="off"
                  placeholder="+998"
                  className={rowInputClass}
                />
              </FormRow>
              <SaveRow>{m.savePhone}</SaveRow>
            </FormSection>
          </form>
          {/* Telegram ID вручную. Пусто + сохранить — отвязать. Занятый ID
              снимается с другого аккаунта (одна привязка — один аккаунт). */}
          <form action={changeTelegramId}>
            {hidden}
            <FormSection footer={m.tgIdHint}>
              <FormRow label={m.tgIdLabel} htmlFor="tg">
                <input
                  id="tg"
                  name="telegramId"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  defaultValue={u.telegramId ?? ""}
                  autoComplete="off"
                  className={rowInputClass}
                />
              </FormRow>
              <SaveRow>{m.saveTgId}</SaveRow>
            </FormSection>
          </form>
          {/* W11-A — отвязка в один тап. */}
          {u.telegramId && (
            <form action={unlinkTelegram}>
              {hidden}
              <FormSection>
                <SaveRow danger>{m.unlinkTg}</SaveRow>
              </FormSection>
            </form>
          )}

          {/* Деактивация — W3-T3: двухшаговое подтверждение; action без
              confirm=yes всё равно откажет. */}
          {!isSelf && (
            <details className="group/off mb-6">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-card bg-marble px-4 py-3 text-[17px] font-medium text-carnelian focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 active:bg-ink/[0.06] [&::-webkit-details-marker]:hidden">
                <span className="flex-1">{m.deactivate}</span>
                <ChevronDownIcon className="shrink-0 text-ink-2 transition-transform duration-150 group-open/off:rotate-180" />
              </summary>
              <div className="mt-3 rounded-card bg-marble p-4">
                <p className="text-[15px] text-ink-2">
                  {m.deactivateBefore}
                  <b className="text-ink">{u.name}</b>
                  {m.deactivateAfter}
                </p>
                <form action={deleteAccount} className="mt-3">
                  {hidden}
                  <input type="hidden" name="confirm" value="yes" />
                  <SubmitButton variant="danger" size="lg" className="w-full">
                    {m.deactivateConfirm(u.name)}
                  </SubmitButton>
                </form>
              </div>
            </details>
          )}
        </>
      )}

      {/* W3-T3 — деактивированный аккаунт можно вернуть (прежний логин и пароль). */}
      {!u.isActive && isManageable && (
        <BottomActionBar>
          <form action={reactivateAccount} className="flex flex-1">
            {hidden}
            <SubmitButton size="lg" className="flex-1">
              {m.activate}
            </SubmitButton>
          </form>
        </BottomActionBar>
      )}
    </main>
  );
}

/** Кнопка сохранения строкой внизу блока формы (как «Сохранить» в Настройках iOS). */
function SaveRow({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return (
    <li>
      <SubmitButton
        variant="ghost"
        className={`w-full rounded-none ${danger ? "text-carnelian active:bg-carnelian/10" : ""}`}
      >
        {children}
      </SubmitButton>
    </li>
  );
}
