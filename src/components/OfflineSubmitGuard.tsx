"use client";

// M1 — одна общая защита всех форм от отправки без интернета.
//
// Без сети server action не дойдёт: кнопка крутится, а потом React показывает
// страницу ошибки. Вместо этого — перехват события submit на window в фазе
// захвата (раньше React): форма не уходит, показывается тост «Нет интернета —
// не отправлено». Ни одну форму переписывать не нужно — сюда попадают и
// <form action={serverAction}> (SubmitButton, PendingSubmit, ConfirmSubmitButton),
// и формы с onSubmit + useActionState (продажа, бронь, отгрузка…).
//
// Не трогает:
//  • поиск/фильтры — <form method="get">: это переход по ссылке, его обслуживает
//    service worker (сохранённая страница или /offline.html);
//  • формы с атрибутом data-offline-ok — у них своя офлайн-логика;
//  • приёмку /priemka (IntakeForm): она сама держит черновик, пишет «Нет связи.
//    Данные сохранены…» и отправляет форму, когда связь вернулась.
import { useEffect } from "react";
import { toast } from "@/components/ui/toast";
import { useLocale } from "@/lib/i18n/client";
import offline from "@/i18n/offline";

/** Пути, где форма сама обрабатывает офлайн (без правки страницы). */
const SELF_HANDLED_PATHS = new Set(["/priemka"]);

/** Надо ли остановить отправку этой формы. Чистая функция — покрыта тестом. */
export function shouldBlockOfflineSubmit(
  form: Pick<HTMLFormElement, "getAttribute" | "hasAttribute">,
  onLine: boolean,
  pathname: string,
): boolean {
  if (onLine) return false;
  if ((form.getAttribute("method") ?? "").toLowerCase() === "get") return false;
  if (form.hasAttribute("data-offline-ok")) return false;
  if (SELF_HANDLED_PATHS.has(pathname)) return false;
  return true;
}

export default function OfflineSubmitGuard() {
  const message = offline[useLocale()].submitOffline;
  useEffect(() => {
    const onSubmit = (ev: SubmitEvent) => {
      const form = ev.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (!shouldBlockOfflineSubmit(form, navigator.onLine, window.location.pathname)) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      toast(message, "danger");
    };
    window.addEventListener("submit", onSubmit, true);
    return () => window.removeEventListener("submit", onSubmit, true);
  }, [message]);
  return null;
}
