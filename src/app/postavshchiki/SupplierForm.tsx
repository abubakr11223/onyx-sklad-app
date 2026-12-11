"use client";

// Тендер T-21 — карточка поставщика (новая / правка) на useActionState:
// ошибка показывается у своего поля, введённое не теряется (контролируемые
// поля), кнопка блокируется на время отправки. После «Добавить» форма
// очищается; после «Сохранить» остаются сохранённые значения.

import { useActionState, useState } from "react";
import specsDict from "@/i18n/specs";
import { useLocale } from "@/lib/i18n/client";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import { FormRow, FormSection, rowInputWideClass } from "@/app/_ui-office/ios";
import { EMPTY_FORM_STATE } from "@/lib/action-form-state";
import { SUPPLIER_LIMITS, type SupplierInput } from "@/lib/suppliers";
import { createSupplier, updateSupplier } from "./actions";

const EMPTY: SupplierInput = { name: "", country: "", phone: "", contact: "", comment: "" };

/** Код ошибки → поле формы ("taken" — это ошибка названия). */
function errorField(code: string | null): keyof SupplierInput | null {
  if (code === "taken" || code === "name") return "name";
  if (code === "country" || code === "phone" || code === "contact" || code === "comment") return code;
  return null;
}

export default function SupplierForm({
  supplierId,
  initial,
}: {
  /** Нет — форма «Новый поставщик». */
  supplierId?: string;
  initial?: SupplierInput;
}) {
  const t = specsDict[useLocale()].suppliers;
  const isNew = !supplierId;
  const [state, action] = useActionState(isNew ? createSupplier : updateSupplier, EMPTY_FORM_STATE);
  const [v, setV] = useState<SupplierInput>(initial ?? EMPTY);
  const [seenAt, setSeenAt] = useState(0);
  if (state.at !== seenAt) {
    setSeenAt(state.at);
    if (state.ok && isNew) setV(EMPTY);
  }

  const field = errorField(state.error);
  const errText = state.error ? (t.err[state.error] ?? t.err.failed) : undefined;
  const at = (k: keyof SupplierInput) => (field === k ? errText : undefined);
  const p = supplierId ? `s-${supplierId}` : "ns";
  const set = (k: keyof SupplierInput) => (e: { target: { value: string } }) =>
    setV((prev) => ({ ...prev, [k]: e.target.value }));
  const inputProps = (k: keyof SupplierInput) => ({
    id: `${p}-${k}`,
    name: k,
    value: v[k],
    onChange: set(k),
    "aria-invalid": field === k ? true : undefined,
    className: rowInputWideClass,
  });

  return (
    <form action={action} className={isNew ? "mt-4" : ""}>
      {supplierId && <input type="hidden" name="id" value={supplierId} />}
      {errText && !field && (
        <Alert variant="danger" className={isNew ? "mb-3" : "mx-4 mb-3"}>
          {errText}
        </Alert>
      )}
      {state.ok && t.ok[state.ok] && (
        <Alert variant="success" className={isNew ? "mb-3" : "mx-4 mb-3"}>
          {t.ok[state.ok]}
        </Alert>
      )}
      <FormSection className={isNew ? undefined : "mx-4 mb-3"}>
        <FormRow label={t.name} htmlFor={`${p}-name`} stacked required error={at("name")}>
          <input
            {...inputProps("name")}
            required
            maxLength={SUPPLIER_LIMITS.nameMax}
            placeholder={t.namePh}
            autoComplete="off"
          />
        </FormRow>
        <FormRow label={t.country} htmlFor={`${p}-country`} stacked error={at("country")}>
          <input {...inputProps("country")} maxLength={SUPPLIER_LIMITS.countryMax} placeholder={t.countryPh} />
        </FormRow>
        <FormRow label={t.phone} htmlFor={`${p}-phone`} stacked error={at("phone")}>
          <input
            {...inputProps("phone")}
            inputMode="tel"
            maxLength={SUPPLIER_LIMITS.phoneMax}
            placeholder={t.phonePh}
          />
        </FormRow>
        <FormRow label={t.contact} htmlFor={`${p}-contact`} stacked error={at("contact")}>
          <input {...inputProps("contact")} maxLength={SUPPLIER_LIMITS.contactMax} />
        </FormRow>
        <FormRow label={t.comment} htmlFor={`${p}-comment`} stacked error={at("comment")}>
          <textarea
            id={`${p}-comment`}
            name="comment"
            rows={2}
            maxLength={SUPPLIER_LIMITS.commentMax}
            value={v.comment}
            onChange={set("comment")}
            aria-invalid={field === "comment" ? true : undefined}
            className={rowInputWideClass + " py-2"}
          />
        </FormRow>
      </FormSection>
      <div className={isNew ? "" : "px-4"}>
        <SubmitButton
          variant={isNew ? undefined : "secondary"}
          size={isNew ? "lg" : "md"}
          className={isNew ? "-mt-2 w-full" : "w-full sm:w-auto"}
        >
          {isNew ? t.add : t.save}
        </SubmitButton>
      </div>
    </form>
  );
}
