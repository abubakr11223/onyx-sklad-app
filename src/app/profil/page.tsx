// T-16 — «Профиль»: личные настройки входа сотрудника (код из Telegram).
// Любой вошедший сотрудник; открывается из листа профиля («Безопасность входа»).
// Правка 27: тут же имя, телефон, язык и «Выйти» (партнёру профиль был пуст).

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { roleLabel } from "@/lib/role-labels";
import { customRoleName } from "@/lib/permissions";
import { policyRequiresTwoFactor, readTwoFactorPolicy } from "@/lib/two-factor";
import twoFactorDict from "@/i18n/two-factor";
import PageHeader from "@/components/ui/PageHeader";
import Alert from "@/components/ui/Alert";
import TwoFactorToggle from "@/components/TwoFactorToggle";
import { ListRow, ListSection, sectionTitleClass } from "@/components/ui/List";
import SubmitButton from "@/components/ui/SubmitButton";
import LanguageSwitch from "@/components/LanguageSwitch";
import { supportContacts } from "@/lib/support-contacts";
import { logoutSession } from "@/app/login/actions";
import hubsDict from "@/i18n/hubs";
import navDict from "@/i18n/nav";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import { setOwnTwoFactor } from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: twoFactorDict[await getLocale()].profileMeta };
}

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const me = await getRealSessionUser();
  if (!me) redirect("/login?next=%2Fprofil");

  const sp = await searchParams;
  const locale = await getLocale();
  const t = twoFactorDict[locale];

  const [u, policy] = await Promise.all([
    db.user.findUnique({
      where: { id: me.id },
      select: {
        name: true,
        phone: true,
        role: true,
        telegramId: true,
        twoFactorEnabled: true,
        roleDefinition: { select: { baseRole: true, overrides: true, isArchived: true, name: true, personalUserId: true } },
      },
    }),
    readTwoFactorPolicy(),
  ]);
  if (!u) redirect("/login");

  const enforced = policyRequiresTwoFactor(policy, u.role);
  const enabled = u.twoFactorEnabled || (enforced && !!u.telegramId);
  const noTg = !u.telegramId;
  const locked = (noTg && !u.twoFactorEnabled) || (enforced && enabled);
  // Правка 27: куда отправлять /start — бот компании (тот же, что на /login).
  const bot = noTg ? supportContacts().telegram : null;
  const hint = noTg ? (bot ? t.noTelegramBot(bot) : t.noTelegram) : enforced ? t.enforced : null;
  const errKey = sp.error as keyof typeof t.saveErrors | undefined;
  const errMsg = errKey ? (t.saveErrors[errKey] ?? t.saveErrors.flag) : null;

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={t.profileTitle} subtitle={`${u.name} · ${customRoleName(u.role, u.roleDefinition) ?? roleLabel(u.role, locale)}`} />
      {sp.ok === "saved" && (
        <Alert variant="success" className="mb-4">
          {t.saved}
        </Alert>
      )}
      {errMsg && (
        <Alert variant="danger" className="mb-4">
          {errMsg}
        </Alert>
      )}
      {/* Правка 27: партнёру профиль не пустой — имя, телефон, язык, «Выйти». */}
      <ListSection title={t.sectionAccount}>
        <ListRow title={t.rowName} after={u.name} />
        {u.phone && <ListRow title={t.rowPhone} after={<span className="tnum">{u.phone}</span>} />}
      </ListSection>
      <TwoFactorToggle
        action={setOwnTwoFactor}
        title={t.sectionLogin}
        label={t.toggleLabel}
        saveLabel={t.save}
        enabled={enabled}
        locked={locked}
        hint={hint}
        extraRow={
          bot ? <ListRow href={`https://t.me/${bot}`} external title={t.linkTelegram} after={`@${bot}`} /> : null
        }
      />
      <div className="mb-6">
        <p className={sectionTitleClass}>{navDict[locale].language}</p>
        <LanguageSwitch tone="light" className="w-full" />
      </div>
      <form action={logoutSession}>
        <ListSection>
          <li>
            <SubmitButton variant="ghost" className="w-full rounded-none text-carnelian">
              {hubsDict[locale].logout}
            </SubmitButton>
          </li>
        </ListSection>
      </form>
    </main>
  );
}
