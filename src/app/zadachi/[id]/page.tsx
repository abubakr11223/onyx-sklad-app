// Тендер ТЗ T-11 — карточка задачи: правка, «Выполнено» / «Вернуть в работу»,
// удаление (с подтверждением). Право — владелец, исполнитель или автор.

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { getTaskForEdit, taskDueInputs } from "@/lib/manager-tasks";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import PageHeader from "@/components/ui/PageHeader";
import SubmitButton from "@/components/ui/SubmitButton";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { buttonClass } from "@/components/ui/Button";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import zadachi from "@/i18n/zadachi";
import TaskForm from "../TaskForm";
import { loadTaskFormOptions } from "../task-page-data";
import { deleteTaskAction, toggleTaskDoneAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: zadachi[await getLocale()].editMetaTitle };
}

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

export default async function TaskPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  const actorId = await currentActorId();
  if (!caps.canSeeClients || !actorId) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const [{ id }, sp, locale] = await Promise.all([params, searchParams, getLocale()]);
  const t = zadachi[locale];
  const actor = { canSeeAllClients: caps.canSeeAllClients, actorId };
  const now = new Date();
  const task = await getTaskForEdit(db, { taskId: id, actor, now });
  if (!task) {
    return (
      <main className={FORM_MAIN}>
        <EmptyState
          title={t.errors.not_found}
          action={
            <Link href="/zadachi" className={buttonClass("secondary", "md")}>
              {t.title}
            </Link>
          }
        />
      </main>
    );
  }
  const { assignees, client } = await loadTaskFormOptions(actor, task.clientId);
  const due = taskDueInputs(task.dueAt);
  const self = `/zadachi/${task.id}`;
  const okText = (t.ok as Record<string, string>)[first(sp.ok)];
  const errText = (t.errors as Record<string, string>)[first(sp.err)];
  const done = task.doneAt != null;

  return (
    <main className={FORM_MAIN}>
      <PageHeader
        title={t.editTitle}
        subtitle={
          done ? (
            <Badge variant="success">{t.done}</Badge>
          ) : task.overdue ? (
            <Badge variant="danger">{t.overdue}</Badge>
          ) : undefined
        }
      />
      {okText && (
        <Alert variant="success" className="mb-4">
          {okText}
        </Alert>
      )}
      {errText && (
        <Alert variant="danger" className="mb-4">
          {errText}
        </Alert>
      )}

      <form data-offline-kind="taskToggle" data-offline-label={task.title} action={toggleTaskDoneAction} className="mb-6">
        <input type="hidden" name="taskId" value={task.id} />
        <input type="hidden" name="done" value={done ? "0" : "1"} />
        <input type="hidden" name="back" value={self} />
        {task.clientId && <input type="hidden" name="clientId" value={task.clientId} />}
        <SubmitButton variant="secondary" size="lg" className="w-full">
          {done ? t.reopen : t.markDone}
        </SubmitButton>
      </form>

      <TaskForm
        taskId={task.id}
        initial={{
          title: task.title,
          comment: task.comment ?? "",
          dueDate: due.date,
          dueTime: due.time,
          assigneeId: task.assigneeId,
          clientId: task.clientId ?? "",
        }}
        assignees={assignees}
        client={client}
        back={self}
      />

      <form data-offline-kind="taskDelete" data-offline-label={task.title} action={deleteTaskAction} className="mt-8">
        <input type="hidden" name="taskId" value={task.id} />
        <input type="hidden" name="confirm" value="1" />
        <input type="hidden" name="back" value={task.clientId ? `/klienty/${task.clientId}` : "/zadachi"} />
        {task.clientId && <input type="hidden" name="clientId" value={task.clientId} />}
        <ConfirmSubmitButton message={t.deleteConfirm} size="md" className="w-full">
          {t.delete}
        </ConfirmSubmitButton>
      </form>
    </main>
  );
}
