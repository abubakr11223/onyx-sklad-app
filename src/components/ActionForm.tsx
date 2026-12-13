"use client";

// Форма на server action, которая при ОШИБКЕ остаётся на месте: действие
// возвращает текст ошибки (а не редиректит с ?err=), форма показывает его над
// полями и ничего не сбрасывает — лист не закрывается, набранное не теряется.
// Успех действие завершает редиректом, как раньше.
//
// Поля приходят с сервера через children (неуправляемые, defaultValue);
// отправка — submitKeeping (без авто-сброса формы React 19). Кнопка —
// <ActionFormSubmit>: pending берёт из этой формы (useFormStatus при ручной
// отправке не срабатывает).

import type { GuardKind } from "@/lib/offline/outbox";
import { createContext, useActionState, useContext, type ReactNode } from "react";
import Alert from "@/components/ui/Alert";
import Button, { type ButtonSize, type ButtonVariant } from "@/components/ui/Button";
import RevealOnMount from "@/components/RevealOnMount";
import { submitKeeping } from "@/lib/submit-keeping";

export interface ActionFormResult {
  /** Готовый текст ошибки на языке сотрудника; null — ошибки нет. */
  error: string | null;
  /** Метка ответа — одинаковая ошибка дважды подряд показывается заново. */
  at: number;
}

export const ACTION_FORM_INITIAL: ActionFormResult = { error: null, at: 0 };

const PendingContext = createContext(false);

export default function ActionForm({
  action,
  errorTitle,
  className,
  children,
  offlineKind,
  offlineLabel,
}: {
  action: (prev: ActionFormResult, formData: FormData) => Promise<ActionFormResult>;
  /** Без интернета форма уходит в очередь на телефоне (OfflineSubmitGuard). */
  offlineKind?: GuardKind;
  offlineLabel?: string;
  /** Жирная первая строка баннера ошибки (необязательно). */
  errorTitle?: string;
  className?: string;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, ACTION_FORM_INITIAL);
  return (
    <form
      onSubmit={submitKeeping(formAction)}
      className={className}
      data-offline-kind={offlineKind}
      data-offline-label={offlineLabel}
    >
      {state.error && (
        <RevealOnMount key={state.at} className="mb-4">
          <Alert variant="danger" title={errorTitle}>
            {state.error}
          </Alert>
        </RevealOnMount>
      )}
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
    </form>
  );
}

export function ActionFormSubmit({
  children,
  variant,
  size,
  className,
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  const pending = useContext(PendingContext);
  return (
    <Button type="submit" pending={pending} variant={variant} size={size} className={className}>
      {children}
    </Button>
  );
}
