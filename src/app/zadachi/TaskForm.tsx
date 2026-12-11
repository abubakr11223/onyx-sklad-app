"use client";

// Тендер ТЗ T-11 — форма задачи (создать / изменить).
// Контракт onyx-ui §4: controlled-значения (ввод не теряется после отказа),
// отправка preventDefault + startTransition, ошибки у полей, общая — в Alert,
// двойной тап — блокировка кнопки + квитанция mutationId на сервере.

import {
  startTransition,
  useActionState,
  useState,
  type FormEvent,
} from "react";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { ListSection } from "@/components/ui/List";
import {
  FormRow,
  RowSelect,
  rowInputClass,
  rowInputLeftClass,
  rowSelectClass,
} from "@/app/prodazha/_ui/rows";
import { useLocale } from "@/lib/i18n/client";
import zadachi from "@/i18n/zadachi";
import ClientPicker from "@/app/prodazha/ClientPicker";
import type { ClientSearchHit } from "@/lib/client-search";
import { saveTaskAction, searchClientsForTask } from "./actions";
import { emptyTaskFormState } from "./task-form-state";

export type TaskFormValues = {
  title: string;
  comment: string;
  dueDate: string;
  dueTime: string;
  assigneeId: string;
  clientId: string;
};

type Option = { id: string; name: string };

function newMutationId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export default function TaskForm({
  taskId,
  initial,
  assignees,
  client: initialClient,
  back,
}: {
  taskId?: string;
  initial: TaskFormValues;
  /** Владелец — список исполнителей; менеджер — пусто (только себе). */
  assignees: Option[];
  /** Уже выбранный клиент (из карточки клиента или у задачи). */
  client: ClientSearchHit | null;
  back: string;
}) {
  const locale = useLocale();
  const t = zadachi[locale];
  const [state, formAction, pending] = useActionState(
    saveTaskAction,
    emptyTaskFormState(),
  );
  const [values, setValues] = useState<TaskFormValues>(initial);
  const [mutationId] = useState(newMutationId);
  const [client, setClient] = useState<ClientSearchHit | null>(initialClient);
  const e = state.errors;
  const set =
    (k: keyof TaskFormValues) => (ev: { target: { value: string } }) =>
      setValues((v) => ({ ...v, [k]: ev.target.value }));

  const handleSubmit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const fd = new FormData(ev.currentTarget);
    startTransition(() => formAction(fd));
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      {taskId && <input type="hidden" name="taskId" value={taskId} />}
      <input type="hidden" name="mutationId" value={mutationId} />
      <input type="hidden" name="back" value={back} />

      {e.form && (
        <Alert variant="danger" title={t.notSaved} className="mb-4">
          {e.form}
        </Alert>
      )}

      <ListSection as="div">
        <FormRow
          label={t.titleLabel}
          htmlFor="tf-title"
          required
          stacked
          error={e.title}
          errorId="tf-title-error"
        >
          <input
            id="tf-title"
            name="title"
            autoComplete="off"
            placeholder={t.titlePlaceholder}
            value={values.title}
            onChange={set("title")}
            aria-invalid={e.title ? true : undefined}
            aria-describedby={e.title ? "tf-title-error" : undefined}
            className={rowInputLeftClass}
          />
        </FormRow>
        <FormRow
          label={t.dueDate}
          htmlFor="tf-date"
          required
          error={e.dueDate}
          errorId="tf-date-error"
        >
          <input
            id="tf-date"
            name="dueDate"
            type="date"
            value={values.dueDate}
            onChange={set("dueDate")}
            aria-invalid={e.dueDate ? true : undefined}
            aria-describedby={e.dueDate ? "tf-date-error" : undefined}
            className={rowInputClass}
          />
        </FormRow>
        <FormRow
          label={t.dueTime}
          htmlFor="tf-time"
          error={e.dueTime}
          errorId="tf-time-error"
        >
          <input
            id="tf-time"
            name="dueTime"
            type="time"
            value={values.dueTime}
            onChange={set("dueTime")}
            aria-invalid={e.dueTime ? true : undefined}
            className={rowInputClass}
          />
        </FormRow>
      </ListSection>

      {/* Клиент — поиск по мере ввода (тот же, что в продаже), без создания. */}
      <ClientPicker
        value={client}
        onChange={setClient}
        inputId="tf-client"
        title={t.client}
        required={false}
        error={e.clientId}
        search={searchClientsForTask}
        allowCreate={false}
        recentList={false}
      />

      <ListSection as="div">
        {assignees.length > 0 && (
          <FormRow
            label={t.assignee}
            htmlFor="tf-assignee"
            error={e.assigneeId}
            errorId="tf-assignee-error"
          >
            <RowSelect>
              <select
                id="tf-assignee"
                name="assigneeId"
                value={values.assigneeId}
                onChange={set("assigneeId")}
                className={rowSelectClass}
              >
                {assignees.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </RowSelect>
          </FormRow>
        )}
        <FormRow label={t.comment} htmlFor="tf-comment" stacked>
          <textarea
            id="tf-comment"
            name="comment"
            rows={3}
            value={values.comment}
            onChange={set("comment")}
            className={`${rowInputLeftClass} py-2`}
          />
        </FormRow>
      </ListSection>

      <BottomActionBar>
        <Button type="submit" size="lg" pending={pending} className="flex-1">
          {pending ? t.saving : taskId ? t.save : t.create}
        </Button>
      </BottomActionBar>
    </form>
  );
}
