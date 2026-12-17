"use client";

// Правка 36 — ответ дизайнеру одним нажатием прямо в карточке заявки.
//   «Есть — забронировать» → ответ уходит дизайнеру, затем форма брони;
//   «Нет — предложить похожий» → похожие в наличии (тап = ответ) или «нет»;
//   «Срок…» → 1 неделя / 2 недели / 1 месяц / 2 месяца или своё число дней.
// Сервер возвращает состояние (без redirect): список обновляется на месте.

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { chipClass } from "@/components/ui/Badge";
import { inputClass } from "@/components/ui/Field";
import { toast } from "@/components/ui/toast";
import type { LeadsMessages } from "@/i18n/leads";
import { LEAD_ANSWER_DAY_PRESETS } from "@/lib/leads";
import {
  answerLeadAction,
  similarForLeadAction,
  type LeadAnswerState,
  type SimilarStoneOption,
} from "./answer-actions";

const INITIAL: LeadAnswerState = { status: "idle", error: null, reserveHref: null, seq: 0 };

type Panel = null | "similar" | "time";

export default function LeadAnswer({
  leadId,
  reservable,
  canSuggest,
  answered,
  defaultDays,
  t,
}: {
  leadId: string;
  /** Заявка на объём / запрос брони и есть право ставить бронь. */
  reservable: boolean;
  /** У заявки есть камень — есть от чего искать похожие. */
  canSuggest: boolean;
  /** Текущий ответ (текст) — кнопки спрятаны за «Изменить ответ». */
  answered: string | null;
  /** Срок вида из карточки — подставляется в поле «Срок…». */
  defaultDays: number | null;
  t: LeadsMessages["ans"];
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(answerLeadAction, INITIAL);
  const [open, setOpen] = useState(answered === null);
  const [panel, setPanel] = useState<Panel>(null);
  const [days, setDays] = useState(defaultDays ? String(defaultDays) : "");
  const [similar, setSimilar] = useState<SimilarStoneOption[] | null | undefined>(undefined);
  const [loading, startLoading] = useTransition();
  const handled = useRef(0);
  // Какая кнопка отправлена — спиннер только на ней, остальные просто заблокированы.
  const [sent, setSent] = useState("");

  // Ответ сервера — чистое решение во время рендера: успех сворачивает кнопки.
  const [seenSeq, setSeenSeq] = useState(0);
  if (state.seq !== seenSeq) {
    setSeenSeq(state.seq);
    if (state.status === "ok") {
      setPanel(null);
      setOpen(false);
    }
  }
  // Побочные эффекты (тост, переход к брони) — один раз на ответ.
  useEffect(() => {
    if (state.seq === 0 || handled.current === state.seq) return;
    handled.current = state.seq;
    if (state.status !== "ok") return;
    toast(t.sent, "success");
    if (state.reserveHref) router.push(state.reserveHref);
  }, [state, router, t.sent]);

  const showSimilar = () => {
    setPanel((p) => (p === "similar" ? null : "similar"));
    if (similar === undefined && canSuggest) {
      startLoading(async () => {
        setSimilar(await similarForLeadAction(leadId));
      });
    }
  };

  if (!open) {
    return (
      <div className="mt-3">
        <Button variant="ghost" size="sm" className="-ms-3" onClick={() => setOpen(true)}>
          {t.change}
        </Button>
      </div>
    );
  }

  const busy = pending;

  return (
    <div className="mt-3" data-lead-answer={leadId}>
      <div className="flex flex-wrap gap-2">
        <form action={action}>
          <input type="hidden" name="id" value={leadId} />
          <input type="hidden" name="answer" value="AVAILABLE" />
          {reservable && <input type="hidden" name="reserve" value="1" />}
          <Button
            type="submit"
            variant="primary"
            size="md"
            pending={busy && sent === "yes"}
            disabled={busy}
            onClick={() => setSent("yes")}
          >
            {reservable ? t.yesReserve : t.yes}
          </Button>
        </form>
        <Button
          variant="secondary"
          size="md"
          aria-expanded={panel === "similar"}
          onClick={showSimilar}
          disabled={busy}
          className={panel === "similar" ? "bg-honey/15" : undefined}
        >
          {t.no}
        </Button>
        <Button
          variant="secondary"
          size="md"
          aria-expanded={panel === "time"}
          onClick={() => setPanel((p) => (p === "time" ? null : "time"))}
          disabled={busy}
          className={panel === "time" ? "bg-honey/15" : undefined}
        >
          {t.time}
        </Button>
        {answered !== null && (
          <Button variant="ghost" size="md" onClick={() => setOpen(false)} disabled={busy}>
            {t.cancel}
          </Button>
        )}
      </div>

      {panel === "similar" && (
        <div className="mt-3 rounded-field bg-ink/[0.04] p-3">
          {canSuggest && (
            <>
              <p className="mb-2 text-[13px] font-semibold text-ink-2">{t.similarTitle}</p>
              {loading || similar === undefined ? (
                <p className="text-[15px] text-ink-2" aria-live="polite">
                  {t.loading}
                </p>
              ) : similar && similar.length > 0 ? (
                <form action={action} className="flex flex-wrap gap-2">
                  <input type="hidden" name="id" value={leadId} />
                  <input type="hidden" name="answer" value="ALTERNATIVE" />
                  {similar.map((s) => (
                    <Button
                      key={s.id}
                      type="submit"
                      variant="ghost"
                      size="sm"
                      name="stoneTypeId"
                      value={s.id}
                      pending={busy && sent === s.id}
                      disabled={busy}
                      onClick={() => setSent(s.id)}
                      className={chipClass(false, "h-auto disabled:opacity-50")}
                    >
                      {s.name}
                    </Button>
                  ))}
                </form>
              ) : (
                <p className="text-[15px] text-ink-2">{t.noSimilar}</p>
              )}
            </>
          )}
          <form action={action} className={canSuggest ? "mt-2" : undefined}>
            <input type="hidden" name="id" value={leadId} />
            <input type="hidden" name="answer" value="ALTERNATIVE" />
            <Button
              type="submit"
              variant="ghost"
              size="sm"
              className="-ms-3"
              pending={busy && sent === "no"}
              disabled={busy}
              onClick={() => setSent("no")}
            >
              {t.justNo}
            </Button>
          </form>
        </div>
      )}

      {panel === "time" && (
        <div className="mt-3 rounded-field bg-ink/[0.04] p-3">
          <form action={action} className="flex flex-wrap gap-2">
            <input type="hidden" name="id" value={leadId} />
            <input type="hidden" name="answer" value="LEAD_TIME" />
            {LEAD_ANSWER_DAY_PRESETS.map((n) => (
              <Button
                key={n}
                type="submit"
                variant="ghost"
                size="sm"
                name="days"
                value={n}
                pending={busy && sent === `d${n}`}
                disabled={busy}
                onClick={() => setSent(`d${n}`)}
                className={chipClass(false, "h-auto disabled:opacity-50")}
              >
                {t.preset[n] ?? n}
              </Button>
            ))}
          </form>
          <form action={action} className="mt-3 flex items-end gap-2">
            <input type="hidden" name="id" value={leadId} />
            <input type="hidden" name="answer" value="LEAD_TIME" />
            <label className="min-w-0 flex-1">
              <span className="mb-1 block text-[13px] text-ink-2">{t.days}</span>
              <input
                name="days"
                inputMode="numeric"
                autoComplete="off"
                maxLength={3}
                value={days}
                onChange={(e) => setDays(e.currentTarget.value.replace(/\D/g, ""))}
                placeholder={t.daysPh}
                className={inputClass}
              />
            </label>
            <Button
              type="submit"
              variant="primary"
              size="md"
              pending={busy && sent === "days"}
              disabled={busy || days === ""}
              onClick={() => setSent("days")}
            >
              {t.send}
            </Button>
          </form>
        </div>
      )}

      {state.status === "error" && state.error && (
        <p role="alert" className="mt-2 text-[13px] text-carnelian">
          {state.error}
        </p>
      )}
    </div>
  );
}
