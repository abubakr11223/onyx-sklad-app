"use server";

// T-14 — «Сотрудники» → «Роли»: создание, правка, архив настраиваемых ролей и
// назначение роли сотруднику. ТОЛЬКО владелец с реальной сессией (тот же
// requireOwner, что у accounts/actions.ts); права роли ещё раз чистит
// permissions.sanitizeRoleOverrides — права владельца не выдать даже
// подделанной формой.

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/session";
import {
  RoleEditError,
  assignRoleDefinition,
  createRoleDefinition,
  parseRoleForm,
  setRoleArchived,
  updateRoleDefinition,
} from "@/lib/role-editor";
import type { RoleFormState } from "./role-form-state";

const DENIED = "/accounts/roles?error=denied";

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

/**
 * Создать (нет roleId) или сохранить роль — для useActionState: ошибка
 * возвращается в форму (введённое остаётся на экране, ошибка — у поля),
 * успех — redirect на карточку роли. `mutationId` защищает создание от
 * двойного нажатия на сервере.
 */
export async function saveRoleState(_prev: RoleFormState, formData: FormData): Promise<RoleFormState> {
  const actorId = await requireOwner(DENIED);
  const roleId = String(formData.get("roleId") ?? "");
  const mutationId = String(formData.get("mutationId") ?? "").slice(0, 100) || null;
  const parsed = parseRoleForm({
    name: String(formData.get("name") ?? ""),
    baseRole: String(formData.get("baseRole") ?? ""),
    caps: formData.getAll("cap").map(String),
  });
  if (!parsed.ok) {
    return { errors: parsed.error === "name" ? { name: "name" } : { baseRole: "base" } };
  }

  let id = roleId;
  try {
    if (roleId) await updateRoleDefinition(actorId, roleId, parsed.value);
    else id = await createRoleDefinition(actorId, parsed.value, undefined, mutationId);
  } catch (e) {
    if (isUniqueViolation(e)) return { errors: { name: "name_taken" } };
    if (e instanceof RoleEditError) {
      return { errors: e.code === "name_taken" ? { name: "name_taken" } : { form: e.code } };
    }
    throw e;
  }
  revalidatePath("/accounts/roles");
  revalidatePath("/accounts");
  redirect(`/accounts/roles/${encodeURIComponent(id)}?ok=${roleId ? "saved" : "created"}`);
}

/** В архив / из архива (value=archive|unarchive). */
export async function archiveRole(formData: FormData): Promise<void> {
  const actorId = await requireOwner(DENIED);
  const roleId = String(formData.get("roleId") ?? "");
  const archive = String(formData.get("value") ?? "") === "archive";
  if (!roleId) redirect("/accounts/roles?error=notfound");
  try {
    await setRoleArchived(actorId, roleId, archive);
  } catch (e) {
    if (e instanceof RoleEditError) redirect(`/accounts/roles?error=${e.code}`);
    throw e;
  }
  revalidatePath("/accounts/roles");
  revalidatePath("/accounts");
  redirect(`/accounts/roles?ok=${archive ? "archived" : "unarchived"}`);
}

/** Карточка сотрудника: назначить/снять свою роль (пусто — снять). */
export async function assignRole(formData: FormData): Promise<void> {
  const actorId = await requireOwner("/accounts?error=denied");
  const userId = String(formData.get("userId") ?? "");
  const roleDefinitionId = String(formData.get("roleDefinitionId") ?? "") || null;
  const back = userId ? `/accounts/${encodeURIComponent(userId)}` : "/accounts";
  if (!userId) redirect("/accounts?error=notfound");
  try {
    await assignRoleDefinition(actorId, userId, roleDefinitionId);
  } catch (e) {
    if (e instanceof RoleEditError) redirect(`${back}?error=customrole_${e.code}`);
    throw e;
  }
  revalidatePath("/accounts");
  revalidatePath("/accounts/roles");
  redirect(`${back}?ok=customrole`);
}
