// Тендер ТЗ T-11 — строки задач (список /zadachi, день календаря, карточка
// клиента). Слева — круглая «галочка» iOS (Напоминания): тап отмечает
// «выполнено» / возвращает в работу (form → toggleTaskDoneAction, 44px).
// Server component: без состояния, кнопка знает pending через PendingSubmit.

import Link from "next/link";
import type { TaskListItem } from "@/lib/manager-tasks";
import { tashkentHm, taskYmd } from "@/lib/manager-tasks";
import { todayTashkentISO } from "@/lib/datetime";
import type { Locale } from "@/lib/i18n/locale";
import PendingSubmit from "@/app/_components/PendingSubmit";
import zadachi from "@/i18n/zadachi";
import { toggleTaskDoneAction } from "./actions";

/** «сегодня, 14:30» или «12.12.2026, 14:30» по Ташкенту. */
export function taskDueLabel(dueAt: Date, now: Date, locale: Locale): string {
  const ymd = taskYmd(dueAt);
  const hm = tashkentHm(dueAt);
  if (ymd === todayTashkentISO(now)) return zadachi[locale].todayAt(hm);
  const [y, m, d] = ymd.split("-");
  return `${d}.${m}.${y}, ${hm}`;
}

function CheckGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={16}
      height={16}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}

export function TaskRow({
  task,
  now,
  locale,
  back,
  showAssignee,
  showClient = true,
}: {
  task: TaskListItem;
  now: Date;
  locale: Locale;
  back: string;
  showAssignee: boolean;
  showClient?: boolean;
}) {
  const t = zadachi[locale];
  const done = task.doneAt != null;
  return (
    <li id={`task-${task.id}`} className="group/row">
      <div className="flex items-start ps-2">
        <form data-offline-kind="taskToggle" data-offline-label={task.title} action={toggleTaskDoneAction} className="shrink-0">
          <input type="hidden" name="taskId" value={task.id} />
          <input type="hidden" name="done" value={done ? "0" : "1"} />
          <input type="hidden" name="back" value={back} />
          {task.clientId && (
            <input type="hidden" name="clientId" value={task.clientId} />
          )}
          <PendingSubmit
            aria-label={done ? t.reopen : t.markDone}
            title={done ? t.reopen : t.markDone}
            className="grid size-11 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 active:opacity-60 disabled:opacity-40"
          >
            <span
              className={[
                "grid size-6 place-items-center rounded-full border-2",
                done
                  ? "border-honey bg-honey text-on-gold"
                  : task.overdue
                    ? "border-carnelian"
                    : "border-ink-3",
              ].join(" ")}
            >
              {done && <CheckGlyph />}
            </span>
          </PendingSubmit>
        </form>
        <div className="relative min-w-0 flex-1 py-3 pe-4 hairline-b group-last/row:hairline-transparent">
          <Link
            href={`/zadachi/${task.id}`}
            className="-my-1 block rounded-[10px] py-1 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 active:opacity-60"
          >
            {/* Название — во всю ширину (до 3 строк); просрочка — красным в строке срока. */}
            <span
              className={`line-clamp-3 block break-words text-[17px] leading-snug ${done ? "text-ink-3 line-through" : "text-ink"}`}
            >
              {task.title}
            </span>
            <div className="mt-0.5 text-[15px] leading-snug text-ink-2">
              <span className={`tnum ${task.overdue ? "text-carnelian" : ""}`}>
                {task.overdue && (
                  <span className="font-medium">{t.overdue} · </span>
                )}
                {taskDueLabel(task.dueAt, now, locale)}
              </span>
              {showClient && task.clientName && <> · {task.clientName}</>}
              {showAssignee && <> · {task.assigneeName}</>}
            </div>
            {task.comment && (
              <div className="mt-0.5 line-clamp-2 text-[13px] text-ink-2">
                {task.comment}
              </div>
            )}
          </Link>
        </div>
      </div>
    </li>
  );
}
