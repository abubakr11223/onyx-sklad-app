"use client";

// Тендер T-21 — «Приложить» документы поставки. Файлы проверяются ещё в
// браузере (тип, размер, число) теми же правилами, что и на сервере: ошибка
// — сразу у поля, выбранные файлы остаются, форма не уходит. Сервер всё
// равно проверяет сам (batch-extra-actions.ts). Кнопка блокируется на время
// отправки (SubmitButton → useFormStatus).

import { useState, type FormEvent } from "react";
import specsDict from "@/i18n/specs";
import { useLocale } from "@/lib/i18n/client";
import SubmitButton from "@/components/ui/SubmitButton";
import { BATCH_DOC_ACCEPT, checkDocFiles } from "@/lib/batch-documents";
import { uploadBatchDocuments } from "../../batch-extra-actions";

export default function BatchDocUpload({ batchId }: { batchId: string }) {
  const t = specsDict[useLocale()].docs;
  const [err, setErr] = useState<string | null>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    const input = e.currentTarget.elements.namedItem("files") as HTMLInputElement | null;
    const code = checkDocFiles(Array.from(input?.files ?? []));
    if (code) {
      e.preventDefault();
      setErr(code);
    }
  }

  return (
    <form data-offline-kind="batchDocs"
      action={uploadBatchDocuments}
      onSubmit={onSubmit}
      className="flex flex-col gap-3 border-t border-line p-4 sm:flex-row sm:items-start"
    >
      <input type="hidden" name="batchId" value={batchId} />
      <div className="min-w-0 flex-1">
        <label className="block">
          <span className="sr-only">{t.pick}</span>
          <input
            type="file"
            name="files"
            multiple
            required
            accept={BATCH_DOC_ACCEPT}
            onChange={() => setErr(null)}
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? `docs-${batchId}-err` : undefined}
            className="block w-full min-h-11 text-[15px] text-ink-2 file:mr-3 file:min-h-11 file:rounded-full file:border-0 file:bg-ink/[0.06] file:px-4 file:text-[15px] file:font-medium file:text-ink desk:file:min-h-9"
          />
        </label>
        {err && (
          <p id={`docs-${batchId}-err`} role="alert" className="mt-1 text-[13px] text-carnelian">
            {t.err[err] ?? t.err.failed}
          </p>
        )}
      </div>
      <SubmitButton variant="primary" className="w-full sm:w-auto">
        {t.upload}
      </SubmitButton>
    </form>
  );
}
