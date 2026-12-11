"use client";

// T-17 — формы карточки плиты / куска: «Добавить дефект» и «Списать».
// Контракт форм: значения — в состоянии; ответ сервера с ошибкой их не трогает;
// очистка — только по успеху из ответа (okSeq), во время рендера, не в эффекте.

import { useActionState, useState } from "react";
import Alert from "@/components/ui/Alert";
import SubmitButton from "@/components/ui/SubmitButton";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { chipClass } from "@/components/ui/Badge";
import { errorClass, inputClass, labelClass } from "@/components/ui/Field";
import { FILE_INPUT } from "@/app/_components/ios-form";
import { useLocale } from "@/lib/i18n/client";
import slabsDict from "@/i18n/slabs";
import { DEFECT_KINDS, MAX_DEFECT_NOTE, MAX_WRITE_OFF_REASON, type UnitKind } from "@/lib/slab-units";
import { addDefect, writeOffUnit, type UnitFormState } from "../unit-actions";
import WarehouseLocationSelect, { type WarehouseBlockOption } from "@/components/WarehouseLocationSelect";
import { updateSlabLocation } from "@/app/kamen/actions";

const INITIAL: UnitFormState = { error: null, okSeq: 0 };

function FieldError({ id, state, field }: { id: string; state: UnitFormState; field: UnitFormState["field"] }) {
  if (!state.error || state.field !== field) return null;
  return (
    <span id={id} role="alert" className={errorClass}>
      {state.error}
    </span>
  );
}

export function DefectAddForm({ unitKind, unitId, code }: { unitKind: UnitKind; unitId: string; code: string }) {
  const t = slabsDict[useLocale()];
  const [state, action] = useActionState(addDefect, INITIAL);
  const [kind, setKind] = useState<string>("");
  const [note, setNote] = useState("");
  const [seenSeq, setSeenSeq] = useState(0);
  // Успех пришёл с сервера → очистить (во время рендера, onyx-ui §4.1);
  // файл сбрасывается сменой key у input.
  if (state.okSeq !== seenSeq) {
    setSeenSeq(state.okSeq);
    setKind("");
    setNote("");
  }
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="unitKind" value={unitKind} />
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="code" value={code} />
      <fieldset>
        <legend className={labelClass}>{t.defectKindLabel}</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {DEFECT_KINDS.map((k) => (
            <label key={k} className={chipClass(kind === k, "cursor-pointer")}>
              <input
                type="radio"
                name="defectKind"
                value={k}
                checked={kind === k}
                onChange={() => setKind(k)}
                className="sr-only"
              />
              {t.defectKind[k]}
            </label>
          ))}
        </div>
        <FieldError id="defectKind-error" state={state} field="defectKind" />
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t.defectNote}</span>
        <textarea
          name="note"
          rows={2}
          maxLength={MAX_DEFECT_NOTE}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t.defectNotePlaceholder}
          aria-invalid={state.error && state.field === "note" ? true : undefined}
          aria-describedby={state.error && state.field === "note" ? "note-error" : undefined}
          className={inputClass + " py-2"}
        />
        <FieldError id="note-error" state={state} field="note" />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t.defectPhoto}</span>
        <input key={seenSeq} type="file" name="photo" accept="image/*" capture="environment" className={FILE_INPUT} />
        <FieldError id="photo-error" state={state} field="photo" />
      </label>
      {state.error && !state.field && <Alert variant="danger">{state.error}</Alert>}
      {state.okSeq > 0 && !state.error && <Alert variant="success">{t.defectAdded}</Alert>}
      <div>
        <SubmitButton variant="secondary" size="md">
          {t.defectSave}
        </SubmitButton>
      </div>
    </form>
  );
}

/**
 * «Переместить» плиту прямо с её карточки: блок и ориентир — из карты склада.
 * Запись — updateSlabLocation (право склада, аудит MOVE), итог — баннером
 * после возврата на эту же карточку (?locOk / ?locErr).
 */
export function SlabMoveForm({
  slabId,
  code,
  block: block0,
  landmark: landmark0,
  blocks,
}: {
  slabId: string;
  code: string;
  block: string;
  landmark: string;
  blocks: WarehouseBlockOption[];
}) {
  const t = slabsDict[useLocale()];
  const [block, setBlock] = useState(block0);
  const [landmark, setLandmark] = useState(landmark0);
  const changed = block !== block0 || landmark !== landmark0;
  return (
    <form action={updateSlabLocation} className="flex flex-col gap-3">
      <input type="hidden" name="slabId" value={slabId} />
      <input type="hidden" name="next" value={`/k/${code}`} />
      <div className="grid grid-cols-2 gap-3">
        <WarehouseLocationSelect
          blocks={blocks}
          index={0}
          blockName="block"
          landmarkName="landmark"
          block={block}
          landmark={landmark}
          onBlockChange={(v) => {
            // Смена блока обнуляет ориентир: тот же номер — другое место.
            setBlock(v);
            setLandmark("");
          }}
          onLandmarkChange={setLandmark}
        />
      </div>
      <div>
        <SubmitButton size="md" disabled={!changed || block === ""}>
          {t.moveButton}
        </SubmitButton>
      </div>
    </form>
  );
}

export function WriteOffForm({ unitKind, unitId, code }: { unitKind: UnitKind; unitId: string; code: string }) {
  const t = slabsDict[useLocale()];
  const [state, action] = useActionState(writeOffUnit, INITIAL);
  const [reason, setReason] = useState("");
  if (state.okSeq > 0 && !state.error) {
    return <Alert variant="success">{t.writeOffDone}</Alert>;
  }
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="unitKind" value={unitKind} />
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="code" value={code} />
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t.writeOffReason}</span>
        <input
          name="reason"
          maxLength={MAX_WRITE_OFF_REASON}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t.writeOffReasonPlaceholder}
          aria-invalid={state.error && state.field === "reason" ? true : undefined}
          aria-describedby={state.error && state.field === "reason" ? "reason-error" : undefined}
          className={inputClass}
        />
        <FieldError id="reason-error" state={state} field="reason" />
      </label>
      {state.error && !state.field && <Alert variant="danger">{state.error}</Alert>}
      <div>
        <ConfirmSubmitButton message={t.writeOffConfirm} variant="danger" size="md">
          {t.writeOffButton}
        </ConfirmSubmitButton>
      </div>
    </form>
  );
}
