// T-14 — редактор роли (/accounts/roles/new — создание, /accounts/roles/<id>
// — правка). Галочки сгруппированы; отмечено = право действует. Права
// владельца показаны отдельно и не выдаются (сервер их тоже отбрасывает).

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { randomUUID } from "node:crypto";
import { capabilitiesForUser, isCustomBaseRole, overridableCapabilities } from "@/lib/permissions";
import { capabilityGroups, ownerOnlyCapabilityList, roleCapabilities } from "@/lib/role-editor";
import { mapFlashCode, mapOkFlash } from "@/lib/form-errors";
import customRoles from "@/i18n/custom-roles";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Alert from "@/components/ui/Alert";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { ListRow, ListSection } from "@/components/ui/List";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import InfoHint from "@/components/InfoHint";
import { archiveRole } from "../actions";
import RoleEditorForm from "../RoleEditorForm";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: customRoles[await getLocale()].metaTitle };
}

export default async function RoleEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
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
  const { id } = await params;
  const sp = await searchParams;
  const locale = await getLocale();
  const t = customRoles[locale];
  const okMsg = mapOkFlash(sp.ok, t.ok, t.okFallback);
  const errMsg = mapFlashCode(sp.error, t.errors, t.errorFallback);

  const isNew = id === "new";
  const role = isNew
    ? null
    : await db.roleDefinition.findUnique({
        where: { id },
        select: { id: true, name: true, baseRole: true, overrides: true, isArchived: true },
      });
  if (!isNew && !role) notFound();

  const baseRole = role && isCustomBaseRole(role.baseRole) ? role.baseRole : "MANAGER";
  const caps = roleCapabilities(baseRole, role?.overrides ?? {});
  const capLabel = (k: string) => (t.caps as Record<string, string>)[k] ?? k;

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={role?.name ?? t.newRole} />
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
      {role?.isArchived && (
        <Alert variant="warning" className="mb-4">
          {t.errors.archived}
        </Alert>
      )}

      <RoleEditorForm
        // Новая квитанция на каждый показ формы: двойной тап — одна роль.
        key={role?.id ?? "new"}
        roleId={role?.id ?? null}
        initialName={role?.name ?? ""}
        initialBase={baseRole}
        initialChecked={overridableCapabilities().filter((k) => caps[k])}
        groups={capabilityGroups()}
        mutationId={randomUUID()}
        readOnly={!!role?.isArchived}
      />

      <ListSection
        title={
          <span className="inline-flex items-center gap-1">
            {t.ownerOnlyTitle}
            <InfoHint text={t.ownerOnlyHint} />
          </span>
        }
      >
        {ownerOnlyCapabilityList().map((k) => (
          <ListRow key={k} title={<span className="text-ink-2">{capLabel(k)}</span>} dense />
        ))}
      </ListSection>

      {role && !role.isArchived && (
        <form action={archiveRole} className="mb-6">
          <input type="hidden" name="roleId" value={role.id} />
          <input type="hidden" name="value" value="archive" />
          <ConfirmSubmitButton message={t.archiveConfirm} size="lg" className="w-full">
            {t.archive}
          </ConfirmSubmitButton>
        </form>
      )}

    </main>
  );
}
