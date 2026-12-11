// T-14 — «Сотрудники» → «Роли»: список настраиваемых ролей. ТОЛЬКО владелец
// (реальная сессия, canManageAccounts — право владельца, ролью не выдаётся).

import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { capabilitiesForUser, isCustomBaseRole } from "@/lib/permissions";
import { roleLabel } from "@/lib/role-labels";
import { mapFlashCode, mapOkFlash } from "@/lib/form-errors";
import customRoles from "@/i18n/custom-roles";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import { ListRow, ListSection } from "@/components/ui/List";
import { buttonClass } from "@/components/ui/Button";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import Link from "next/link";
import AccountsTabs from "./AccountsTabs";
import { archiveRole } from "./actions";
import SubmitButton from "@/components/ui/SubmitButton";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: customRoles[await getLocale()].metaTitle };
}

export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const me = await getRealSessionUser();
  if (!me || !capabilitiesForUser(me).canManageAccounts) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const locale = await getLocale();
  const t = customRoles[locale];
  const okMsg = mapOkFlash(sp.ok, t.ok, t.okFallback);
  const errMsg = mapFlashCode(sp.error, t.errors, t.errorFallback);

  const roles = await db.roleDefinition.findMany({
    orderBy: [{ isArchived: "asc" }, { name: "asc" }],
    select: { id: true, name: true, baseRole: true, isArchived: true, _count: { select: { users: true } } },
  });
  const active = roles.filter((r) => !r.isArchived);
  const archived = roles.filter((r) => r.isArchived);
  const base = (r: (typeof roles)[number]) =>
    t.basedOn(isCustomBaseRole(r.baseRole) ? roleLabel(r.baseRole, locale) : r.baseRole);

  return (
    <main className={FORM_MAIN}>
      <PageHeader
        title={t.title}
        subtitle={t.subtitle}
        actions={
          <Link href="/accounts/roles/new" className={buttonClass("primary", "md")}>
            {t.newRole}
          </Link>
        }
      />
      <AccountsTabs active="roles" locale={locale} />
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

      {active.length === 0 ? (
        <EmptyState title={t.title}>{t.empty}</EmptyState>
      ) : (
        <ListSection>
          {active.map((r) => (
            <ListRow
              key={r.id}
              href={`/accounts/roles/${r.id}`}
              title={r.name}
              subtitle={base(r)}
              after={<span className="tnum">{t.usersCount(r._count.users)}</span>}
            />
          ))}
        </ListSection>
      )}

      {archived.length > 0 && (
        <ListSection title={t.archivedSection}>
          {archived.map((r) => (
            <ListRow
              key={r.id}
              title={
                <span className="inline-flex items-center gap-2 text-ink-2">
                  {r.name} <Badge variant="neutral">{t.archivedSection}</Badge>
                </span>
              }
              subtitle={base(r)}
              chevron={false}
              after={
                <form action={archiveRole}>
                  <input type="hidden" name="roleId" value={r.id} />
                  <input type="hidden" name="value" value="unarchive" />
                  <SubmitButton variant="ghost" size="sm">
                    {t.unarchive}
                  </SubmitButton>
                </form>
              }
            />
          ))}
        </ListSection>
      )}
    </main>
  );
}
