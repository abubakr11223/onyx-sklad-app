"use client";

// Тендер T-21 — «Поставщик» партии на странице правки (useActionState):
// ошибка — у поля выбора, выбор и введённое имя нового поставщика не
// теряются; после «Сохранить» выбор берётся из обновлённой страницы.

import { submitKeeping } from "@/lib/submit-keeping";
import { useActionState, useState } from "react";
import specsDict from "@/i18n/specs";
import { useLocale } from "@/lib/i18n/client";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import { EMPTY_FORM_STATE } from "@/lib/action-form-state";
import SupplierPicker, { type SupplierOption } from "../../SupplierPicker";
import { setBatchSupplier } from "../../batch-extra-actions";

export default function BatchSupplierForm({
  batchId,
  suppliers,
  currentId,
}: {
  batchId: string;
  suppliers: readonly SupplierOption[];
  currentId: string;
}) {
  const t = specsDict[useLocale()];
  const [state, action, pending] = useActionState(setBatchSupplier, EMPTY_FORM_STATE);
  // Успех → пересоздать выбор с новым текущим поставщиком (страница уже обновлена).
  const [okAt, setOkAt] = useState(0);
  if (state.ok && state.at !== okAt) setOkAt(state.at);

  const fieldErr =
    state.error === "name" ? t.picker.newErr : state.error === "gone" ? t.picker.gone : undefined;
  const formErr =
    state.error && !fieldErr
      ? state.error === "denied"
        ? t.picker.denied
        : state.error === "notfound"
          ? t.docs.err.notfound
          : t.docs.err.failed
      : undefined;

  return (
    <form data-offline-kind="batchSupplier" onSubmit={submitKeeping(action)} className="flex flex-col gap-3">
      <input type="hidden" name="batchId" value={batchId} />
      {formErr && <Alert variant="danger">{formErr}</Alert>}
      {state.ok && <Alert variant="success">{t.picker.ok}</Alert>}
      <SupplierPicker
        key={okAt}
        suppliers={suppliers}
        defaultId={currentId}
        idPrefix="batchSupplier"
        error={fieldErr}
      />
      <Button type="submit" variant="secondary" className="w-full sm:w-auto" pending={pending}>
        {t.picker.save}
      </Button>
    </form>
  );
}
