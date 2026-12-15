"use client";

// Строка уведомления — кнопка отправки своей формы: пока форма уходит,
// строка заблокирована (двойной тап не шлёт экшен дважды, U1-C).

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

export default function RowSubmit({ className, children }: { className?: string; children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending || undefined} className={className}>
      {children}
    </button>
  );
}
