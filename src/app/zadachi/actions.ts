"use server";

// Тендер ТЗ T-11 — действия раздела «Задачи».
// Гейт: canSeeClients (владелец и менеджер). Область и права на конкретную
// задачу — src/lib/manager-tasks.ts (владелец — все, менеджер — свои).

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import {
  createTask,
  deleteTask,
  setTaskDone,
  updateTask,
  validateTaskInput,
} from "@/lib/manager-tasks";
import { cleanMutationId } from "@/lib/mutation-once";
import { CLIENT_SEARCH_SALE_TAKE, searchClients, type ClientSearchHit } from "@/lib/client-search";
import zadachi from "@/i18n/zadachi";
import { taskBackPath, withResult, type TaskFormState } from "./task-form-state";

function revalidateTasks(clientId?: string | null) {
  revalidatePath("/zadachi");
  revalidatePath("/");
  if (clientId) revalidatePath(`/klienty/${clientId}`);
}

/** Создать (без taskId) или сохранить задачу. */
export async function saveTaskAction(_prev: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const locale = await getLocale();
  const t = zadachi[locale];
  const caps = await getCapabilities();
  if (!caps.canSeeClients) return { errors: { form: t.errors.denied } };
  const actorId = await currentActorId();
  if (!actorId) return { errors: { form: t.errors.noActor } };

  const s = (k: string) => String(formData.get(k) ?? "");
  const v = validateTaskInput(
    {
      title: s("title"),
      comment: s("comment"),
      dueDate: s("dueDate"),
      dueTime: s("dueTime"),
      assigneeId: s("assigneeId"),
      clientId: s("clientId"),
    },
    { canAssignOthers: caps.canSeeAllClients, actorId, locale },
  );
  if (!v.ok) return { errors: v.errors };

  const actor = { canSeeAllClients: caps.canSeeAllClients, actorId };
  const now = new Date();
  const taskId = s("taskId").trim();
  let ok: "created" | "saved";
  try {
    const res = taskId
      ? await updateTask(db, { taskId, data: v.data, actor, now })
      : await createTask(db, { data: v.data, actor, now, mutationId: cleanMutationId(formData.get("mutationId")) });
    if (!res.ok) {
      const field = res.reason === "bad_assignee" ? "assigneeId" : res.reason === "bad_client" ? "clientId" : "form";
      return { errors: { [field]: t.errors[res.reason] } };
    }
    ok = taskId ? "saved" : "created";
  } catch (e) {
    console.error("[zadachi] saveTaskAction:", e);
    return { errors: { form: t.errors.failed } };
  }
  revalidateTasks(v.data.clientId);
  redirect(withResult(taskBackPath(formData.get("back")), "ok", ok));
}

/** «Выполнено» / «Вернуть в работу» (кнопка в строке списка или в карточке). */
export async function toggleTaskDoneAction(formData: FormData): Promise<void> {
  const back = taskBackPath(formData.get("back"));
  const caps = await getCapabilities();
  const actorId = await currentActorId();
  if (!caps.canSeeClients || !actorId) redirect(withResult(back, "err", "denied"));
  const taskId = String(formData.get("taskId") ?? "").trim();
  const done = formData.get("done") === "1";
  const res = await setTaskDone(db, {
    taskId,
    done,
    actor: { canSeeAllClients: caps.canSeeAllClients, actorId },
    now: new Date(),
  });
  if (!res.ok) redirect(withResult(back, "err", res.reason));
  revalidateTasks(String(formData.get("clientId") ?? "") || null);
  redirect(withResult(back, "ok", done ? "done" : "reopened"));
}

/** Удалить задачу — только после подтверждения (confirm=1 от диалога). */
export async function deleteTaskAction(formData: FormData): Promise<void> {
  const back = taskBackPath(formData.get("back"));
  const caps = await getCapabilities();
  const actorId = await currentActorId();
  if (!caps.canSeeClients || !actorId) redirect(withResult(back, "err", "denied"));
  if (formData.get("confirm") !== "1") redirect(withResult(back, "err", "confirm"));
  const taskId = String(formData.get("taskId") ?? "").trim();
  const res = await deleteTask(db, {
    taskId,
    actor: { canSeeAllClients: caps.canSeeAllClients, actorId },
  });
  if (!res.ok) redirect(withResult(back, "err", res.reason));
  revalidateTasks(String(formData.get("clientId") ?? "") || null);
  redirect(withResult(back, "ok", "deleted"));
}

/**
 * Поиск клиента для задачи (по мере ввода). Тот же поиск, что в форме продажи
 * (имя, телефон, e-mail, кириллица ⇄ латиница), но только среди клиентов,
 * которых сотрудник видит (без attachAnyExisting).
 */
export async function searchClientsForTask(
  query: string,
): Promise<{ ok: true; clients: ClientSearchHit[] } | { ok: false; error: string }> {
  const t = zadachi[await getLocale()];
  const caps = await getCapabilities();
  const actorId = await currentActorId();
  if (!caps.canSeeClients || !actorId) return { ok: false, error: t.errors.denied };
  const clients = await searchClients(db, {
    q: String(query ?? "").slice(0, 100),
    canSeeAllClients: caps.canSeeAllClients,
    actorId,
    take: CLIENT_SEARCH_SALE_TAKE,
  });
  return { ok: true, clients };
}
