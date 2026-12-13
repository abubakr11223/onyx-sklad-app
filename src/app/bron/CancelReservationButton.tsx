"use client";

// «Снять бронь» с подтверждением вторым шагом (F2-B: внутри листа брони). Серверный
// action приходит пропом (стандартный паттерн server action → client).
//
// W3-T1: раньше тост «Бронь снята» показывался в onSubmit — ДО ответа сервера.
// При отказе (чужая бронь, нет доступа) менеджер видел зелёный «снята» и рядом
// красную ошибку. Успех подтверждает только сервер: redirect /bron?cancelled=1
// рисует баннер на странице. Здесь остаётся лишь состояние «идёт снятие».
import { useState } from "react";
import { useFormStatus } from "react-dom";
import Button from "@/components/ui/Button";
import { useLocale } from "@/lib/i18n/client";
import bronDict from "@/i18n/bron";
import common from "@/i18n/common";

/** Кнопки внутри <form> — useFormStatus виден только потомкам формы. */
function CancelActions({ onClose }: { onClose: () => void }) {
  const { pending } = useFormStatus();
  const locale = useLocale();
  const t = bronDict[locale];
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        onClick={onClose}
      >
        {common[locale].cancel}
      </Button>
      <Button
        type="submit"
        variant="danger"
        pending={pending}
      >
        {pending ? t.cancelling : t.cancelYes}
      </Button>
    </>
  );
}

export default function CancelReservationButton({
  reservationId,
  label,
  action,
}: {
  reservationId: string;
  label: string;
  action: (formData: FormData) => void | Promise<void>;
}) {
  // F2-B — кнопка живёт в листе брони (iOS sheet): подтверждение — второй
  // шаг прямо в листе, а не модал поверх модала.
  const [open, setOpen] = useState(false);
  const t = bronDict[useLocale()];

  if (!open) {
    return (
      <Button variant="danger" size="lg" className="mb-3 w-full" onClick={() => setOpen(true)}>
        {t.cancelOpen}
      </Button>
    );
  }
  return (
    <div role="group" aria-labelledby={`cancel-${reservationId}-title`} className="mb-3 rounded-card bg-marble p-4">
      <p id={`cancel-${reservationId}-title`} className="text-[17px] font-semibold text-ink">
        {t.cancelTitle}
      </p>
      <p className="mt-1 text-[15px] text-ink-2">
        {t.cancelBodyBefore} <span className="font-medium text-ink">«{label}»</span>{" "}
        {t.cancelBodyAfter}
      </p>
      <form data-offline-kind="reserveCancel" data-offline-label={label} action={action} className="mt-4 flex flex-wrap justify-end gap-2">
        <input type="hidden" name="reservationId" value={reservationId} />
        <CancelActions onClose={() => setOpen(false)} />
      </form>
    </div>
  );
}
