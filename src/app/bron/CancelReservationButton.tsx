"use client";

// «Снять бронь» через модал-подтверждение (вместо инлайн-<details>). Серверный
// action приходит пропом (стандартный паттерн server action → client).
//
// W3-T1: раньше тост «Бронь снята» показывался в onSubmit — ДО ответа сервера.
// При отказе (чужая бронь, нет доступа) менеджер видел зелёный «снята» и рядом
// красную ошибку. Успех подтверждает только сервер: redirect /bron?cancelled=1
// рисует баннер на странице. Здесь остаётся лишь состояние «идёт снятие».
import { useState } from "react";
import { useFormStatus } from "react-dom";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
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
  const [open, setOpen] = useState(false);
  const t = bronDict[useLocale()];

  return (
    <>
      <Button variant="danger" size="md" className="mt-3" onClick={() => setOpen(true)}>
        {t.cancelOpen}
      </Button>

      <Modal open={open} onClose={() => setOpen(false)} title={t.cancelTitle}>
        <p className="text-sm text-ink-2">
          {t.cancelBodyBefore} <span className="font-medium text-ink">«{label}»</span>{" "}
          {t.cancelBodyAfter}
        </p>
        <form action={action} className="mt-5 flex justify-end gap-2">
          <input type="hidden" name="reservationId" value={reservationId} />
          <CancelActions onClose={() => setOpen(false)} />
        </form>
      </Modal>
    </>
  );
}
