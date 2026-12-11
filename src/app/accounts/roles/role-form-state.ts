// T-14 — состояние формы роли (useActionState). Отдельный модуль без
// "use server": из него импортируют и action, и клиентская форма.

export type RoleFormField = "name" | "baseRole";

export interface RoleFormState {
  /** Ошибки по полям и общая (ключи — коды из src/i18n/custom-roles.ts errors). */
  errors: Partial<Record<RoleFormField | "form", string>>;
}

export const ROLE_FORM_INITIAL: RoleFormState = { errors: {} };
