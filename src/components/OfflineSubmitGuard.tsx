"use client";

// M1 — одна общая защита всех форм от отправки без интернета.
//
// Без сети server action не дойдёт: кнопка крутится, а потом React показывает
// страницу ошибки. Перехват события submit на window в фазе захвата (раньше
// React):
//  • форма помечена data-offline-kind="…" (ключ из GUARD_KINDS) — она
//    записывается в очередь на телефоне (IndexedDB) со свежим mutationId и
//    уйдёт сама, когда появится связь (/api/offline/replay, сервер держит
//    квитанцию — повтор не создаёт вторую запись). Тост «сохранено»;
//  • иначе — форма не уходит, тост «Нет интернета — не отправлено».
//
// «Нет интернета» — это и navigator.onLine === false, и «сеть есть, а сервер
// не отвечает» (src/lib/offline/reachability.ts).
//
// Не трогает:
//  • поиск/фильтры — <form method="get">: это переход по ссылке, его обслуживает
//    service worker (сохранённая страница или /offline.html);
//  • формы с атрибутом data-offline-ok — у них своя офлайн-логика (продажа,
//    отгрузка, бой/разрез);
//  • приёмку /priemka (IntakeForm): она сама кладёт себя в очередь.
import { useEffect } from "react";
import { toast } from "@/components/ui/toast";
import { useLocale } from "@/lib/i18n/client";
import offline from "@/i18n/offline";
import offlineQueue from "@/i18n/offline-queue";
import { isGuardKind, OFFLINE_LABEL_FIELD, type GuardKind } from "@/lib/offline/outbox";
import { enqueueForm } from "@/lib/offline/client";
import { newMutationId } from "@/lib/offline/mutation-id";
import { isEffectivelyOffline, startReachabilityWatch } from "@/lib/offline/reachability";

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

/** Форма, которую можно положить в очередь: её ключ, иначе null. */
export function offlineQueueKindOf(form: Pick<HTMLFormElement, "getAttribute">): GuardKind | null {
  if ((form.getAttribute("method") ?? "").toLowerCase() === "get") return null;
  const k = form.getAttribute("data-offline-kind");
  return isGuardKind(k) ? k : null;
}

function captureFormData(form: HTMLFormElement, submitter: HTMLElement | null): FormData {
  try {
    return new FormData(form, submitter ?? undefined);
  } catch {
    const fd = new FormData(form);
    if (
      submitter &&
      (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) &&
      submitter.name
    ) {
      fd.append(submitter.name, submitter.value);
    }
    return fd;
  }
}

export default function OfflineSubmitGuard() {
  const locale = useLocale();
  useEffect(() => {
    startReachabilityWatch();
    const message = offline[locale].submitOffline;
    const q = offlineQueue[locale];
    const onSubmit = (ev: SubmitEvent) => {
      const form = ev.target;
      if (!(form instanceof HTMLFormElement)) return;
      const offlineNow = isEffectivelyOffline();
      const pathname = window.location.pathname;
      if (!shouldBlockOfflineSubmit(form, !offlineNow, pathname)) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      const kind = offlineQueueKindOf(form);
      if (!kind) {
        toast(message, "danger");
        return;
      }
      const fd = captureFormData(form, ev.submitter);
      // Каждая офлайн-отправка — своя запись: страница могла прийти из кэша
      // service worker'а, и mutationId в ней мог уже быть использован.
      fd.set("mutationId", newMutationId());
      const label = (form.dataset.offlineLabel ?? "").trim() || q.kind[kind];
      fd.set(OFFLINE_LABEL_FIELD, label);
      void enqueueForm(kind, fd, label).then((ok) => {
        if (!ok) {
          toast(message, "danger");
          return;
        }
        toast(q.guardQueued(q.kind[kind]), "success");
        const dialog = form.closest("dialog");
        if (dialog instanceof HTMLDialogElement && dialog.open) dialog.close();
        if (form.dataset.offlineReset !== undefined) form.reset();
      });
    };
    window.addEventListener("submit", onSubmit, true);
    return () => window.removeEventListener("submit", onSubmit, true);
  }, [locale]);
  return null;
}
