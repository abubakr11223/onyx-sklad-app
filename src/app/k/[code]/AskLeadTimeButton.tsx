"use client";

// «Узнать срок» — партнёру один тап: вопрос о сроке поставки уходит его
// менеджеру (Lead «Срок поставки»). Повторный тап дубля не создаёт (сервер).

import { useActionState } from "react";
import { askLeadTime, type AskLeadTimeState } from "../partner-actions";
import Button from "@/components/ui/Button";

const INITIAL: AskLeadTimeState = { status: "idle" };

export default function AskLeadTimeButton({
  stoneCode,
  asked,
  t,
}: {
  stoneCode: string;
  /** Вопрос уже отправлен раньше и ещё открыт. */
  asked: boolean;
  t: { askLeadTime: string; askLeadTimeOk: string; askLeadTimeErr: string };
}) {
  const [state, action, pending] = useActionState(askLeadTime, INITIAL);
  if (asked || state.status === "ok") {
    return (
      <p role="status" className="text-[15px] font-medium text-malachite">
        {t.askLeadTimeOk}
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="stoneCode" value={stoneCode} />
      <Button type="submit" variant="secondary" size="md" pending={pending}>
        {t.askLeadTime}
      </Button>
      {state.status === "error" && (
        <span role="alert" className="text-[13px] text-carnelian">
          {t.askLeadTimeErr}
        </span>
      )}
    </form>
  );
}
