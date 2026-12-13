"use client";

// «Списать» партии на карточке камня. Закрыто кнопкой — открывается по нажатию.
// Контракт форм (onyx-ui §4): значения в состоянии; ошибка сервера их не
// трогает (submitKeeping); очистка — только по okSeq из ответа, во время
// рендера. mutationId — один на попытку: двойной тап не спишет дважды.

import { useActionState, useState } from "react";
import { submitKeeping } from "@/lib/submit-keeping";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { chipClass } from "@/components/ui/Badge";
import { errorClass, inputClass, labelClass, hintClass } from "@/components/ui/Field";
import { useLocale } from "@/lib/i18n/client";
import writeOffDict, { type WriteOffReasonCode } from "@/i18n/write-off";
import { writeOffBatch, type WriteOffFormState } from "./write-off-actions";

const INITIAL: WriteOffFormState = { okSeq: 0 };
const REASONS: WriteOffReasonCode[] = ["SOLD", "BROKEN", "DEFECT", "OTHER"];
const MAX_COMMENT = 300;

function newMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `wo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface WriteOffPatternOption {
  id: string;
  label: string;
  freeSlabs: number;
}

export default function BatchWriteOffForm({
  stoneTypeId,
  batchId,
  patterns,
}: {
  stoneTypeId: string;
  batchId: string;
  /** Узоры смешанной партии; пусто — однородная партия. */
  patterns: WriteOffPatternOption[];
}) {
  const locale = useLocale();
  const t = writeOffDict[locale];
  const [state, action, pending] = useActionState(writeOffBatch, INITIAL);
  const [open, setOpen] = useState(false);
  const [patternId, setPatternId] = useState(patterns.length === 1 ? patterns[0].id : "");
  const [unit, setUnit] = useState<"slabs" | "m2">("slabs");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState<WriteOffReasonCode | "">("");
  const [comment, setComment] = useState("");
  const [mutationId, setMutationId] = useState(newMutationId);
  const [seenSeq, setSeenSeq] = useState(0);
  if (state.okSeq !== seenSeq) {
    setSeenSeq(state.okSeq);
    setQty("");
    setReason("");
    setComment("");
    setMutationId(newMutationId());
  }

  const fe = state.fieldErrors ?? {};
  const okBanner = state.ok && state.okSeq === seenSeq ? state.ok : null;

  if (!open) {
    return (
      <div className="mt-3">
        {okBanner && (
          <Alert variant="success" className="mb-2">
            {okBanner}
          </Alert>
        )}
        <Button variant="secondary" size="md" onClick={() => setOpen(true)}>
          {t.open}
        </Button>
      </div>
    );
  }

  const what =
    qty.trim() === ""
      ? ""
      : unit === "slabs"
        ? `${qty.trim()} ${t.unitSlabs.toLowerCase()}`
        : t.area(qty.trim());

  return (
    <form data-offline-kind="writeOff"
      onSubmit={submitKeeping(action)}
      className="mt-3 flex flex-col gap-3 rounded-card bg-ink/[0.03] p-3"
      aria-label={t.title}
    >
      <p className="text-[15px] font-semibold text-ink">{t.title}</p>
      <input type="hidden" name="stoneTypeId" value={stoneTypeId} />
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="mutationId" value={mutationId} />
      <input type="hidden" name="unit" value={unit} />
      <input type="hidden" name="reason" value={reason} />

      {okBanner && <Alert variant="success">{okBanner}</Alert>}

      {patterns.length > 0 && (
        <label className="flex flex-col gap-1">
          <span className={labelClass}>{t.pattern}</span>
          <select
            name="batchPatternId"
            value={patternId}
            onChange={(e) => setPatternId(e.target.value)}
            className={inputClass}
            required
          >
            <option value="">{t.patternPick}</option>
            {patterns.map((p) => (
              <option key={p.id} value={p.id}>
                {t.patternFree(p.label, p.freeSlabs)}
              </option>
            ))}
          </select>
          {fe.pattern && <span className={errorClass}>{fe.pattern}</span>}
        </label>
      )}

      <div className="flex flex-col gap-1">
        <span className={labelClass}>{t.unit}</span>
        <SegmentedControl
          label={t.unit}
          value={unit}
          onChange={setUnit}
          options={[
            { value: "slabs", label: t.unitSlabs },
            { value: "m2", label: t.unitArea },
          ]}
        />
      </div>

      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t.qty}</span>
        <input
          name="qty"
          inputMode={unit === "slabs" ? "numeric" : "decimal"}
          autoComplete="off"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          placeholder={unit === "slabs" ? t.qtySlabsPh : t.qtyAreaPh}
          aria-invalid={fe.qty ? true : undefined}
          className={inputClass}
        />
        {fe.qty && <span role="alert" className={errorClass}>{fe.qty}</span>}
      </label>

      <fieldset>
        <legend className={labelClass}>{t.reason}</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={reason === r}
              onClick={() => setReason(r)}
              className={chipClass(reason === r, "min-h-11 cursor-pointer desk:min-h-8")}
            >
              {t.reasons[r]}
            </button>
          ))}
        </div>
        {fe.reason && <span role="alert" className={errorClass}>{fe.reason}</span>}
      </fieldset>

      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t.comment}</span>
        <input
          name="comment"
          maxLength={MAX_COMMENT}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          aria-invalid={fe.comment ? true : undefined}
          className={inputClass}
        />
        {fe.comment ? (
          <span role="alert" className={errorClass}>{fe.comment}</span>
        ) : (
          reason === "OTHER" && <span className={hintClass}>{t.commentHint}</span>
        )}
      </label>

      {state.error && <Alert variant="danger">{state.error}</Alert>}
      <p className={hintClass}>{t.footer}</p>

      <div className="flex flex-wrap gap-2">
        <ConfirmSubmitButton
          message={t.confirm(what || "?")}
          variant="danger"
          size="md"
          pending={pending}
        >
          {t.submit}
        </ConfirmSubmitButton>
        <Button variant="ghost" size="md" onClick={() => setOpen(false)}>
          {t.close}
        </Button>
      </div>
    </form>
  );
}
