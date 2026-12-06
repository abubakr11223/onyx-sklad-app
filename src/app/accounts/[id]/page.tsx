// U2-C — карточка сотрудника (/accounts/[id]): все действия, которые раньше
// жили в раскрывашке «Изменить» на длинной странице списка. ТОЛЬКО OWNER с
// реальной сессией (как /accounts). Мутации — те же server actions; формы шлют
// `back=/accounts/<id>`, и action возвращает сюда же с ?ok= / ?error=.
// Своя карточка владельца — «Мой аккаунт» (логин, пароль, Telegram).

import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PhoneIcon, SendIcon, DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import common from "@/i18n/common";
import accountsDict from "@/i18n/accounts";
import { roleLabel } from "@/lib/role-labels";
import { isWarehouseRole } from "@/lib/permissions";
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
} from "../actions";
import { mapFlashCode, mapOkFlash } from "@/lib/form-errors";
import { isDemoWarehouseAccount, telegramIdMatchesOwner } from "@/lib/photo-requests";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Field, { inputClass } from "@/components/ui/Field";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: accountsDict[await getLocale()].metaTitle };
}

/** Поле + кнопка одной формой: кнопка под полем (подсказка поля не сбивает ряд). */
const ROW = "flex flex-col gap-2";

export default async function AccountCardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  // ⚠️ Тот же гейт, что у /accounts: только реальная OWNER-сессия, не demo-shim.
  const me = await getRealSessionUser();
  if (!me || me.role !== "OWNER") {
    return (
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const { id } = await params;
  const sp = await searchParams;
  const locale = await getLocale();
  const m = accountsDict[locale];
  const c = common[locale];
  const okMsg = mapOkFlash(sp.ok, m.ok, m.okFallback);
  const errMsg = mapFlashCode(
    sp.error,
    { ...m.errors, password: m.errorPassword(MIN_PASSWORD_LENGTH) },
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
    },
  });
  if (!u) notFound();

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

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
      <Link
        href="/accounts"
        className="inline-flex min-h-11 items-center text-sm text-honey-ink hover:underline desk:min-h-9"
      >
        {m.backToList}
      </Link>
      <header className="mb-4">
        <h1 className="text-display font-semibold text-ink">
          {u.name}
          {isSelf && (
            <span className="ml-2 text-sm font-normal text-ink-2">{m.thisIsYou}</span>
          )}
        </h1>
        <p className="mt-2 flex flex-wrap items-center gap-1.5">
          <Badge variant="neutral">{roleLabel(u.role as Role, locale)}</Badge>
          {u.isActive ? (
            <Badge variant="success">{m.active}</Badge>
          ) : (
            <Badge variant="warning">{m.deactivated}</Badge>
          )}
        </p>
        <div className="mt-2 space-y-0.5 text-sm text-ink-2">
          <p>{u.email ?? m.noLogin}</p>
          <p>
            {u.phone ? (
              <span className="tnum">
                <PhoneIcon className="mr-1 inline align-[-2px]" />
                {u.phone}
              </span>
            ) : warehouse ? (
              <span className="text-warning">{m.noPhoneWarehouse}</span>
            ) : (
              m.noPhone
            )}
          </p>
          <p>
            {u.telegramId ? (
              <span className="tnum">
                <SendIcon className="mr-1 inline align-[-2px]" />
                TG ID: {u.telegramId}
                {demo && <span className="ml-1 font-semibold text-warning">{m.demoTag}</span>}
                {isOwnerChat && (
                  <span className="ml-1 font-semibold text-danger">{m.yourChat}</span>
                )}
              </span>
            ) : warehouse ? (
              <span className="text-warning">{m.tgNotLinkedWarehouse}</span>
            ) : (
              m.tgNotLinkedOther
            )}
          </p>
        </div>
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

      {/* ── Мой аккаунт: владелец сам меняет свой логин, пароль и Telegram ── */}
      {isSelf && (
        <Card className="flex flex-col gap-4">
          <h2 className="text-base font-semibold text-ink">{m.myAccount}</h2>
          <form action={changeEmail} className={ROW}>
            {hidden}
            <Field
              id="my-email"
              name="email"
              type="email"
              label={m.loginLabel}
              defaultValue={u.email ?? ""}
              autoComplete="off"
              required
              className="sm:max-w-xs"
            />
            <SubmitButton variant="secondary" className="self-start">{m.saveLogin}</SubmitButton>
          </form>
          <form action={resetPassword} className={ROW}>
            {hidden}
            <Field
              id="my-password"
              name="password"
              type="password"
              label={m.newPasswordLabel}
              hint={m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
              className="sm:max-w-xs"
            />
            <SubmitButton variant="secondary" className="self-start">{m.changePassword}</SubmitButton>
          </form>
          {/* Мой Telegram ID — если TG был привязан для тестов и фотозапросы
              приходят владельцу: очистить — и они пойдут только складчикам. */}
          <form action={changeTelegramId} className={ROW}>
            {hidden}
            <Field
              id="my-tg"
              name="telegramId"
              label={m.tgIdLabel}
              hint={m.tgIdHint}
              inputMode="numeric"
              pattern="[0-9]*"
              defaultValue={u.telegramId ?? ""}
              autoComplete="off"
              className="sm:max-w-xs"
            />
            <SubmitButton variant="secondary" className="self-start">{m.saveTgId}</SubmitButton>
          </form>
          {u.telegramId && (
            <form action={unlinkTelegram}>
              {hidden}
              <p className="mb-2 text-xs text-ink-2">{m.myTgLinked(u.telegramId)}</p>
              <SubmitButton variant="danger" size="md">
                {m.unlinkMyTg}
              </SubmitButton>
            </form>
          )}
        </Card>
      )}

      {isOwner && !isSelf && (
        <p className="text-sm text-ink-2">{m.errors.owner_protected}</p>
      )}

      {/* ── Действия над сотрудником (активный не-владелец) ── */}
      {u.isActive && isManageable && (
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-4">
            <h2 className="text-base font-semibold text-ink">{m.sectionRights}</h2>
            {isRoleToggleable && (
              <form action={changeRole} className={ROW}>
                {hidden}
                <Field id="role" name="role" label={m.roleLabel}>
                  <select id="role" name="role" defaultValue={u.role} className={inputClass}>
                    {TOGGLEABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {roleLabel(r as Role, locale)}
                      </option>
                    ))}
                  </select>
                </Field>
                <SubmitButton variant="secondary" className="self-start">{m.changeRole}</SubmitButton>
              </form>
            )}
            {/* §5.8: canSeePurchasePrice — закупочную/маржу менеджер видит, только
                если OWNER явно разрешил. Порядок важен: отмечено → первым "true",
                иначе уходит только скрытое "false". */}
            <form action={setCanSeePurchasePrice} className={ROW}>
              {hidden}
              <label className="flex min-h-11 items-center gap-2 text-sm text-ink desk:min-h-9">
                <input
                  type="checkbox"
                  name="value"
                  value="true"
                  defaultChecked={u.canSeePurchasePrice}
                  className="size-5 accent-gold-deep desk:size-4"
                />
                <span>
                  {m.purchaseLabel}
                  <span className="ml-1 text-ink-2">
                    {u.canSeePurchasePrice ? m.purchaseNowYes : m.purchaseNowNo}
                  </span>
                </span>
              </label>
              <input type="hidden" name="value" value="false" />
              <SubmitButton variant="secondary" className="self-start">{c.save}</SubmitButton>
            </form>
          </Card>

          <Card className="flex flex-col gap-4">
            <h2 className="text-base font-semibold text-ink">{m.sectionAccess}</h2>
            <form action={changeEmail} className={ROW}>
              {hidden}
              <Field
                id="email"
                name="email"
                type="email"
                label={m.loginLabel}
                defaultValue={u.email ?? ""}
                autoComplete="off"
                required
                className="sm:max-w-xs"
              />
              <SubmitButton variant="secondary" className="self-start">{m.saveLogin}</SubmitButton>
            </form>
            <form action={resetPassword} className={ROW}>
              {hidden}
              <Field
                id="password"
                name="password"
                type="password"
                label={m.newPasswordLabel}
                hint={m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                className="sm:max-w-xs"
              />
              <SubmitButton variant="secondary" className="self-start">{m.setPassword}</SubmitButton>
            </form>
          </Card>

          <Card className="flex flex-col gap-4">
            <h2 className="text-base font-semibold text-ink">{m.sectionContacts}</h2>
            {/* Телефон — по нему складчик привязывает Telegram (/start).
                Пусто + сохранить — телефон очищается. */}
            <form action={changePhone} className={ROW}>
              {hidden}
              <Field
                id="phone"
                name="phone"
                type="tel"
                inputMode="tel"
                label={c.phone}
                defaultValue={u.phone ?? ""}
                autoComplete="off"
                className="sm:max-w-xs"
              />
              <SubmitButton variant="secondary" className="self-start">{m.savePhone}</SubmitButton>
            </form>
            {/* Telegram ID вручную. Пусто + сохранить — отвязать. Занятый ID
                снимается с другого аккаунта (одна привязка — один аккаунт). */}
            <form action={changeTelegramId} className={ROW}>
              {hidden}
              <Field
                id="tg"
                name="telegramId"
                label={m.tgIdLabel}
                hint={m.tgIdHint}
                inputMode="numeric"
                pattern="[0-9]*"
                defaultValue={u.telegramId ?? ""}
                autoComplete="off"
                className="sm:max-w-xs"
              />
              <SubmitButton variant="secondary" className="self-start">{m.saveTgId}</SubmitButton>
            </form>
            {/* W11-A — отвязка в один тап. */}
            {u.telegramId && (
              <form action={unlinkTelegram}>
                {hidden}
                <SubmitButton variant="danger" size="md">
                  {m.unlinkTg}
                </SubmitButton>
              </form>
            )}
          </Card>

          {/* Деактивация — W3-T3: двухшаговое подтверждение; action без
              confirm=yes всё равно откажет. */}
          {!isSelf && (
            <details className="rounded-field border border-danger/30 bg-danger/[0.04] p-3">
              <summary
                className={`${summaryClass} min-h-11 text-sm font-semibold text-danger desk:min-h-9`}
              >
                {m.deactivate}
                <DisclosureChevron />
              </summary>
              <p className="mt-2 text-sm text-ink-2">
                {m.deactivateBefore}
                <b>{u.name}</b>
                {m.deactivateAfter}
              </p>
              <form action={deleteAccount} className="mt-2">
                {hidden}
                <input type="hidden" name="confirm" value="yes" />
                <SubmitButton variant="danger" size="md">
                  {m.deactivateConfirm(u.name)}
                </SubmitButton>
              </form>
            </details>
          )}
        </div>
      )}

      {/* W3-T3 — деактивированный аккаунт можно вернуть (прежний логин и пароль). */}
      {!u.isActive && isManageable && (
        <form action={reactivateAccount}>
          {hidden}
          <SubmitButton size="lg" className="w-full desk:w-auto">
            {m.activate}
          </SubmitButton>
        </form>
      )}
    </main>
  );
}
