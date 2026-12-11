// T-14 — редактор роли (/accounts/roles/new — создание, /accounts/roles/<id>
// — правка). Галочки сгруппированы; отмечено = право действует. Права
// владельца показаны отдельно и не выдаются (сервер их тоже отбрасывает).

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { CUSTOM_BASE_ROLES, capabilitiesForUser, isCustomBaseRole } from "@/lib/permissions";
import { capabilityGroups, ownerOnlyCapabilityList, roleCapabilities } from "@/lib/role-editor";
import { roleLabel } from "@/lib/role-labels";
import { mapFlashCode, mapOkFlash } from "@/lib/form-errors";
import customRoles from "@/i18n/custom-roles";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Alert from "@/components/ui/Alert";
import SubmitButton from "@/components/ui/SubmitButton";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { ListRow, ListSection } from "@/components/ui/List";
import {
  FORM_MAIN,
  FormRow,
  FormSection,
  SelectChevrons,
  Toggle,
  rowInputClass,
  rowSelectClass,
} from "@/app/_ui-office/ios";
import { archiveRole, saveRole } from "../actions";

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
      <PageHeader title={role?.name ?? t.newRole} subtitle={t.subtitle} />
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

      <form action={saveRole}>
        {role && <input type="hidden" name="roleId" value={role.id} />}
        <FormSection footer={t.baseFooter}>
          <FormRow label={t.nameLabel} htmlFor="role-name" required>
            <input
              id="role-name"
              name="name"
              defaultValue={role?.name ?? ""}
              placeholder={t.namePlaceholder}
              maxLength={60}
              required
              className={rowInputClass}
            />
          </FormRow>
          <FormRow label={t.baseLabel} htmlFor="role-base">
            <select id="role-base" name="baseRole" defaultValue={baseRole} className={rowSelectClass}>
              {CUSTOM_BASE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r, locale)}
                </option>
              ))}
            </select>
            <SelectChevrons />
          </FormRow>
        </FormSection>

        {capabilityGroups().map((g) => (
          <FormSection key={g.key} title={t.groups[g.key]}>
            {g.caps.map((k) => (
              <li key={k} className="group/row">
                <label className="flex min-h-11 cursor-pointer items-center gap-3 ps-4">
                  <span className="relative flex min-w-0 flex-1 items-center gap-3 py-2 pe-4 hairline-b">
                    <span className="min-w-0 flex-1 text-[17px] text-ink desk:text-[15px]">{capLabel(k)}</span>
                    <Toggle name="cap" value={k} defaultChecked={caps[k]} />
                  </span>
                </label>
              </li>
            ))}
          </FormSection>
        ))}

        {!role?.isArchived && (
          <BottomActionBar>
            <SubmitButton size="lg" className="flex-1">
              {isNew ? t.create : t.save}
            </SubmitButton>
          </BottomActionBar>
        )}
      </form>

      <ListSection title={t.ownerOnlyTitle} footer={t.ownerOnlyFooter}>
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
