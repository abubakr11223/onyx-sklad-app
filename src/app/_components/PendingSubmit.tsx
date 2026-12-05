"use client";

// U1-C — голая <button type="submit"> со своим видом (ссылка-кнопка, сегмент,
// «Отметить срочной»), но знающая, что форма уже уходит: пока server action
// идёт — disabled + aria-busy, второй тап не отправляет экшен повторно.
// Для обычных кнопок дизайн-системы — SubmitButton (@/components/ui).

import { useFormStatus } from "react-dom";
import type { ButtonHTMLAttributes } from "react";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type">;

export default function PendingSubmit({ disabled, children, ...props }: Props) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...props}
    >
      {children}
    </button>
  );
}
