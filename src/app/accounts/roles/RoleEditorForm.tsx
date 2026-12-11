"use client";

// T-14 — форма роли: контролируемые поля + useActionState (контракт форм
// onyx-ui): при ошибке введённое остаётся, ошибка — у своего поля, кнопка
// заблокирована на время отправки, повторное создание отсекает mutationId.

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { FormRow, FormSection, SelectChevrons, Toggle, rowInputClass, rowSelectClass } from "@/app/_ui-office/ios";
import Button from "@/components/ui/Button";
import BottomActionBar from "@/components/ui/BottomActionBar";
import Alert from "@/components/ui/Alert";
import InfoHint from "@/components/InfoHint";
import { useLocale } from "@/lib/i18n/client";
import { roleLabel } from "@/lib/role-labels";
import {
  CUSTOM_BASE_ROLES,
  capabilitiesFor,
  overridableCapabilities,
  type CustomBaseRole,
} from "@/lib/permissions";
import customRoles from "@/i18n/custom-roles";
import { ROLE_FORM_INITIAL } from "./role-form-state";
import { saveRoleState } from "./actions";

type GroupKey = "sales" | "warehouse" | "media" | "other";

export default function RoleEditorForm({
  roleId,
  initialName,
  initialBase,
  initialChecked,
  groups,
  mutationId,
  readOnly = false,
}: {
  roleId: string | null;
  initialName: string;
  initialBase: CustomBaseRole;
  initialChecked: string[];
  groups: { key: GroupKey; caps: string[] }[];
  mutationId: string;
  readOnly?: boolean;
}) {
  const t = customRoles[useLocale()];
  const locale = useLocale();
  const [state, action, pending] = useActionState(saveRoleState, ROLE_FORM_INITIAL);
  const [name, setName] = useState(initialName);
  const [base, setBase] = useState<CustomBaseRole>(initialBase);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(initialChecked));
  const capLabel = (k: string) => (t.caps as Record<string, string>)[k] ?? k;
  const err = (code?: string) => (code ? ((t.errors as Record<string, string>)[code] ?? t.errorFallback) : undefined);

  const toggle = (k: string, on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(k);
      else next.delete(k);
      return next;
    });

  // Смена базовой роли: галочки — как у новой базы (иначе «Складчик» остался
  // бы с правами менеджера и без склада). Дальше владелец правит их сам.
  const changeBase = (next: CustomBaseRole) => {
    setBase(next);
    const caps = capabilitiesFor(next, { canSeePurchasePrice: false });
    setChecked(new Set(overridableCapabilities().filter((k) => caps[k])));
  };

  // Не `action={action}`: React после экшена сбрасывает форму, и галочки
  // на экране возвращались к исходным при любой ошибке (паттерн ReserveForm).
  const handleSubmit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const fd = new FormData(ev.currentTarget);
    startTransition(() => action(fd));
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      {roleId && <input type="hidden" name="roleId" value={roleId} />}
      <input type="hidden" name="mutationId" value={mutationId} />
      {state.errors.form && (
        <Alert variant="danger" className="mb-4">
          {err(state.errors.form)}
        </Alert>
      )}
      <FormSection>
        <FormRow label={t.nameLabel} htmlFor="role-name" required error={err(state.errors.name)}>
          <input
            id="role-name"
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.namePlaceholder}
            maxLength={60}
            disabled={readOnly}
            aria-invalid={state.errors.name ? true : undefined}
            className={rowInputClass}
          />
        </FormRow>
        <FormRow
          label={
            <span className="inline-flex items-center">
              {t.baseLabel}
              <InfoHint text={t.baseHint} />
            </span>
          }
          htmlFor="role-base"
          error={err(state.errors.baseRole)}
        >
          <select
            id="role-base"
            name="baseRole"
            value={base}
            onChange={(e) => changeBase(e.target.value as CustomBaseRole)}
            disabled={readOnly}
            className={rowSelectClass}
          >
            {CUSTOM_BASE_ROLES.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r, locale)}
              </option>
            ))}
          </select>
          <SelectChevrons />
        </FormRow>
      </FormSection>

      {groups.map((g) => (
        <FormSection key={g.key} title={t.groups[g.key]}>
          {g.caps.map((k) => (
            <li key={k} className="group/row">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 ps-4">
                <span className="relative flex min-w-0 flex-1 items-center gap-3 py-2 pe-4 hairline-b">
                  <span className="min-w-0 flex-1 text-[17px] text-ink desk:text-[15px]">{capLabel(k)}</span>
                  <Toggle
                    name="cap"
                    value={k}
                    checked={checked.has(k)}
                    onChange={(e) => toggle(k, e.target.checked)}
                    disabled={readOnly}
                  />
                </span>
              </label>
            </li>
          ))}
        </FormSection>
      ))}

      {!readOnly && (
        <BottomActionBar>
          <Button type="submit" size="lg" className="flex-1" pending={pending}>
            {roleId ? t.save : t.create}
          </Button>
        </BottomActionBar>
      )}
    </form>
  );
}
