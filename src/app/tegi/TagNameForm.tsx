"use client";

// Тендер T-03 — формы «Новый тег» и «Переименовать» на useActionState:
// ошибка — у поля, введённое значение не теряется (контролируемое поле),
// кнопка блокируется на время отправки (pending из useActionState; отправка —
// submitKeeping, без авто-сброса формы React 19).

import { submitKeeping } from "@/lib/submit-keeping";
import { useActionState, useState } from "react";
import specsDict from "@/i18n/specs";
import { useLocale } from "@/lib/i18n/client";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import { FormRow, FormSection, rowInputWideClass } from "@/app/_ui-office/ios";
import { EMPTY_FORM_STATE } from "@/lib/action-form-state";
import { createTag, renameTag } from "./actions";

const FIELD_ERRORS = new Set(["name", "taken"]);

export function NewTagForm() {
  const t = specsDict[useLocale()].tagsPage;
  const [state, action, pending] = useActionState(createTag, EMPTY_FORM_STATE);
  const [name, setName] = useState("");
  // Успех → очистить поле (один раз на ответ; «подстройка state при рендере»).
  const [seenAt, setSeenAt] = useState(0);
  if (state.at !== seenAt) {
    setSeenAt(state.at);
    if (state.ok) setName("");
  }
  const fieldErr = state.error && FIELD_ERRORS.has(state.error) ? t.err[state.error] : undefined;
  const formErr = state.error && !FIELD_ERRORS.has(state.error) ? (t.err[state.error] ?? t.err.failed) : undefined;

  return (
    <form onSubmit={submitKeeping(action)} className="mb-6">
      {formErr && (
        <Alert variant="danger" className="mb-3">
          {formErr}
        </Alert>
      )}
      {state.ok && t.ok[state.ok] && (
        <Alert variant="success" className="mb-3">
          {t.ok[state.ok]}
        </Alert>
      )}
      <FormSection title={t.newTag}>
        <FormRow label={t.newTag} htmlFor="tag-new" stacked required error={fieldErr}>
          <input
            id="tag-new"
            name="name"
            required
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.namePh}
            autoComplete="off"
            aria-invalid={fieldErr ? true : undefined}
            className={rowInputWideClass}
          />
        </FormRow>
      </FormSection>
      <Button type="submit" size="lg" className="-mt-2 w-full sm:w-auto" pending={pending}>
        {t.add}
      </Button>
    </form>
  );
}

export function RenameTagForm({ id, name: initial }: { id: string; name: string }) {
  const t = specsDict[useLocale()].tagsPage;
  const [state, action, pending] = useActionState(renameTag, EMPTY_FORM_STATE);
  const [name, setName] = useState(initial);
  const err = state.error ? (t.err[state.error] ?? t.err.failed) : undefined;
  const errId = `tag-${id}-err`;

  return (
    <form onSubmit={submitKeeping(action)}>
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-ink-2">{t.rename}</span>
          <input
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={40}
            autoComplete="off"
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? errId : undefined}
            className={rowInputWideClass}
          />
        </label>
        <Button type="submit" variant="secondary" size="md" pending={pending}>
          {t.save}
        </Button>
      </div>
      {err && (
        <p id={errId} role="alert" className="mt-1 text-[13px] text-carnelian">
          {err}
        </p>
      )}
      {!err && state.ok && (
        <p role="status" className="mt-1 text-[13px] text-malachite">
          {t.ok[state.ok]}
        </p>
      )}
    </form>
  );
}
