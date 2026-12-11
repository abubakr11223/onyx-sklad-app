"use client";

// ТЗ №18 §9.2 — подтверждение деструктивного действия (удалить блок/ориентир
// на карте склада, снять сотрудника и т.п.).
//
// F1: вместо системного confirm() — диалог Konsta iOS (Alert): текст
// называет, ЧТО удаляется; «Отмена» и красное действие. Подтвердили — форма
// отправляется ЭТОЙ кнопкой (requestSubmit(button): name/value кнопки уходят,
// как при обычном нажатии). Серверные запреты остаются главной защитой ДАННЫХ.
//
// Пока форма уходит — спиннер и блокировка (как SubmitButton, U2-C).

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { Button as KButton, Dialog } from "konsta/react";
import Button, { type ButtonSize, type ButtonVariant } from "@/components/ui/Button";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";

export default function ConfirmSubmitButton({
  message,
  children,
  variant = "danger",
  size = "sm",
  className,
  disabled,
  title,
  pending: pendingProp = false,
}: {
  /** Форма отправляется вручную (submitKeeping) — pending из useActionState. */
  pending?: boolean;
  /** Текст диалога — обязан называть, ЧТО именно удаляется. */
  message: string;
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  disabled?: boolean;
  title?: string;
}) {
  const { pending: formPending } = useFormStatus();
  const pending = formPending || pendingProp;
  const t = common[useLocale()];
  const btnRef = useRef<HTMLButtonElement>(null);
  const confirmedRef = useRef(false);
  const [open, setOpen] = useState(false);
  const msgId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function confirm() {
    setOpen(false);
    const btn = btnRef.current;
    const form = btn?.form;
    if (!btn || !form) return;
    // Отправить форму этой кнопкой (её name/value — как при обычном нажатии).
    // requestSubmit события click НЕ вызывает — флаг «подтверждено» нужен только
    // запасному пути btn.click() и снимается сразу: иначе после ошибки сервера
    // следующее нажатие ушло бы без диалога (списание без подтверждения).
    if (typeof form.requestSubmit === "function") {
      form.requestSubmit(btn);
      return;
    }
    confirmedRef.current = true;
    btn.click();
    confirmedRef.current = false;
  }

  return (
    <>
      <Button
        ref={btnRef}
        type="submit"
        pending={pending}
        variant={variant}
        size={size}
        className={className}
        disabled={disabled}
        title={title}
        onClick={(ev) => {
          // Второй проход (после «Подтвердить») — отправка как есть.
          if (confirmedRef.current) {
            confirmedRef.current = false;
            return;
          }
          ev.preventDefault();
          setOpen(true);
        }}
      >
        {children}
      </Button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <Dialog
            opened
            onBackdropClick={() => setOpen(false)}
            role="alertdialog"
            aria-modal="true"
            aria-describedby={msgId}
            colors={{ bgIos: "bg-marble", titleIos: "text-ink", contentTextIos: "text-ink" }}
            className="z-[70]"
            content={
              <p id={msgId} className="text-center text-[15px] leading-snug">
                {message}
              </p>
            }
            buttons={
              <>
                <KButton
                  large
                  rounded
                  tonal
                  autoFocus
                  className="flex-1"
                  onClick={() => setOpen(false)}
                  colors={{ tonalTextIos: "text-ink", tonalBgIos: "bg-ink/[0.06] active:bg-ink/15" }}
                >
                  {t.cancel}
                </KButton>
                <KButton
                  large
                  rounded
                  tonal
                  className="flex-1"
                  onClick={confirm}
                  colors={{
                    tonalTextIos: "text-carnelian",
                    tonalBgIos: "bg-carnelian/12 active:bg-carnelian/20",
                  }}
                >
                  {t.confirm}
                </KButton>
              </>
            }
          />,
          document.body,
        )}
    </>
  );
}
