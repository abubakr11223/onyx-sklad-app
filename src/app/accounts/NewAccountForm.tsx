"use client";

// «Новый аккаунт» — форма на useActionState с контролируемыми полями.
// Раньше была обычная <form action> с redirect(`?error=`): при любой ошибке
// (занятый логин, короткий пароль, складчик без телефона) владелец терял ВСЁ
// введённое. Теперь ошибка показывается у своего поля, ввод остаётся; успех —
// прежний redirect на /accounts?ok=created.
// Отправка — preventDefault + startTransition (не `action=`): React 19 после
// экшена сбрасывает форму, и <select> роли вернулся бы к «Менеджер».

import { startTransition, useActionState, useState, type FormEvent } from "react";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import {
  FormRow,
  FormSection,
  rowInputClass,
  rowInputWideClass,
} from "@/app/_ui-office/ios";
import { EMPTY_FORM_STATE } from "@/lib/action-form-state";
import { MIN_PASSWORD_LENGTH } from "@/lib/accounts";
import { useLocale } from "@/lib/i18n/client";
import type { AccessTemplate } from "@/lib/role-editor";
import accountsDict from "@/i18n/accounts";
import common from "@/i18n/common";
import { createAccountState } from "./actions";
import EmployeeAccessFields from "./EmployeeAccessFields";

type Values = { name: string; email: string; password: string; phone: string };
const EMPTY: Values = { name: "", email: "", password: "", phone: "" };

/** Код ошибки → поле формы; остальное (denied, …) — общий баннер. */
function errorField(code: string | null): keyof Values | "role" | null {
  if (code === "name" || code === "role" || code === "password") return code;
  if (code === "email" || code === "email_taken") return "email";
  if (code === "phone" || code === "phone_taken") return "phone";
  return null;
}

export default function NewAccountForm({
  templates,
  groups,
}: {
  /** Правка №41 — роли-шаблоны и группы галочек «Тонкой настройки». */
  templates: AccessTemplate[];
  groups: { key: "sales" | "warehouse" | "media" | "other"; caps: string[] }[];
}) {
  const locale = useLocale();
  const m = accountsDict[locale];
  const c = common[locale];
  const [state, action, pending] = useActionState(createAccountState, EMPTY_FORM_STATE);
  const [v, setV] = useState<Values>(EMPTY);

  const set = (k: keyof Values) => (e: { target: { value: string } }) =>
    setV((prev) => ({ ...prev, [k]: e.target.value }));

  const errors: Record<string, string> = { ...m.errors, password: m.errorPassword(MIN_PASSWORD_LENGTH) };
  const errText = state.error ? (errors[state.error] ?? m.errorFallback) : undefined;
  const field = errorField(state.error);
  const at = (k: keyof Values | "role") => (field === k ? errText : undefined);

  const handleSubmit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const fd = new FormData(ev.currentTarget);
    startTransition(() => action(fd));
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-4">
      {errText && !field && (
        <Alert variant="danger" className="mb-3">
          {errText}
        </Alert>
      )}
      <FormSection>
        <FormRow label={c.name} htmlFor="name" required error={at("name")}>
          <input
            id="name"
            name="name"
            value={v.name}
            onChange={set("name")}
            placeholder={m.namePlaceholder}
            aria-invalid={field === "name" ? true : undefined}
            className={rowInputClass}
          />
        </FormRow>
        <FormRow label={m.loginLabel} htmlFor="new-email" stacked required error={at("email")}>
          <input
            id="new-email"
            name="email"
            type="email"
            autoComplete="off"
            autoCapitalize="none"
            value={v.email}
            onChange={set("email")}
            aria-invalid={field === "email" ? true : undefined}
            className={rowInputWideClass}
          />
        </FormRow>
        <FormRow
          label={m.passwordLabel}
          htmlFor="new-password"
          stacked
          required
          hint={at("password") ? undefined : m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}
          error={at("password")}
        >
          <input
            id="new-password"
            name="password"
            type="password"
            autoComplete="new-password"
            value={v.password}
            onChange={set("password")}
            aria-invalid={field === "password" ? true : undefined}
            className={rowInputWideClass}
          />
        </FormRow>
        <FormRow label={c.phone} htmlFor="new-phone" error={at("phone")}>
          <input
            id="new-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="+998"
            value={v.phone}
            onChange={set("phone")}
            aria-invalid={field === "phone" ? true : undefined}
            className={rowInputClass}
          />
        </FormRow>
      </FormSection>
      <EmployeeAccessFields
        templates={templates}
        groups={groups}
        initialTemplate="MANAGER"
        initialCaps={templates.find((x) => x.value === "MANAGER")?.caps ?? []}
        allowPartner
        error={at("role")}
        selectId="new-role"
      />
      <Button type="submit" size="lg" pending={pending} className="-mt-2 w-full">
        {m.createAccount}
      </Button>
    </form>
  );
}
