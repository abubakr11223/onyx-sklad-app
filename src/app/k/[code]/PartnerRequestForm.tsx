"use client";

// ТЗ §6.8 шаги 3–5 / ТЗ №20 L (§13.2) — «Заявка на объём» партнёра на
// карточке /k. Ответ сервера — состоянием (useActionState), без redirect:
//   • ошибка не стирает введённое и видна прямо над кнопкой;
//   • успех говорит, есть ли столько в наличии («да, есть» / «заявка принята,
//     менеджер свяжется»), и ведёт в «Мои заявки»;
//   • кнопка заблокирована, пока заявка уходит (двойной тап ловит и сервер).

import { submitKeeping } from "@/lib/submit-keeping";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import {
  stoneSlabAreaM2,
  submitVolumeRequest,
  type VolumeRequestState,
} from "@/app/kamen/[id]/lead-actions";
import { editLinkedQty, relinkQty, type LinkedQty } from "@/lib/slab-qty";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import Field, { inputClass } from "@/components/ui/Field";

export interface PartnerRequestTexts {
  slabs: string;
  m2: string;
  site: string;
  sitePlaceholder: string;
  due: string;
  comment: string;
  commentPlaceholder: string;
  submit: string;
  sending: string;
  myLeads: string;
  /** Успех: столько есть в наличии. */
  okEnough: string;
  /** Успех: столько сейчас нет. */
  okShort: string;
  /** Успех без проверки (камень не указан). */
  okPlain: string;
  /** Текст ошибки по коду (VolumeRequestError | denied | stone | failed). */
  errors: Record<string, string>;
  errFallback: string;
}

const INITIAL: VolumeRequestState = {
  status: "idle",
  error: null,
  availability: null,
  values: { requestedSlabs: "", requestedAreaM2: "", siteText: "", dueDate: "", note: "" },
};

/** Поле, к которому относится ошибка (подсветка рамкой). */
const ERROR_FIELD: Record<string, keyof VolumeRequestState["values"]> = {
  volume: "requestedSlabs",
  slabs: "requestedSlabs",
  area: "requestedAreaM2",
  due: "dueDate",
  site: "siteText",
  note: "note",
};

export default function PartnerRequestForm({
  stoneTypeId,
  stoneCode,
  t,
}: {
  stoneTypeId: string;
  stoneCode: string;
  t: PartnerRequestTexts;
}) {
  const [state, action, pending] = useActionState(submitVolumeRequest, INITIAL);
  const v = state.values;
  const badField = state.error ? ERROR_FIELD[state.error] : undefined;
  const invalid = (f: keyof typeof v) => (badField === f || (state.error === "volume" && f === "requestedAreaM2") ? true : undefined);

  // Правка №32 — плиты ⇄ м² по средней плите вида (м² → плиты всегда вверх).
  // Площадь плиты — отдельным запросом; нет её — поля независимы, как раньше.
  const [unitAreaM2, setUnitAreaM2] = useState<number | null>(null);
  const [qty, setQty] = useState<LinkedQty>({ qtySlabs: v.requestedSlabs, qtyAreaM2: v.requestedAreaM2, source: null });
  useEffect(() => {
    let alive = true;
    stoneSlabAreaM2(stoneTypeId)
      .then((u) => {
        if (!alive) return;
        setUnitAreaM2(u);
        // Успели набрать до ответа — связываем по пришедшей площади.
        setQty((q) => relinkQty(q, u));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [stoneTypeId]);
  const [seenState, setSeenState] = useState(state);
  if (seenState !== state) {
    // Отказ — набранное остаётся; заявка принята — поля пустые.
    setSeenState(state);
    if (state.status === "ok") setQty({ qtySlabs: "", qtyAreaM2: "", source: null });
  }

  return (
    <form onSubmit={submitKeeping(action)} className="flex flex-col gap-3" noValidate>
      <input type="hidden" name="stoneTypeId" value={stoneTypeId} />
      <input type="hidden" name="stoneCode" value={stoneCode} />

      {state.status === "ok" && (
        <Alert variant={state.availability === "short" ? "warning" : "success"}>
          {state.availability === "enough"
            ? t.okEnough
            : state.availability === "short"
              ? t.okShort
              : t.okPlain}{" "}
          <Link href="/moi-zayavki" className="font-semibold underline">
            {t.myLeads}
          </Link>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Field
          id="pr-slabs"
          name="requestedSlabs"
          label={t.slabs}
          inputMode="numeric"
          placeholder="10"
          autoComplete="off"
          value={qty.qtySlabs}
          onChange={(ev) => setQty((q) => editLinkedQty(q, "slabs", ev.target.value, unitAreaM2))}
          aria-invalid={invalid("requestedSlabs")}
          className="tnum"
        />
        <Field
          id="pr-area"
          // Вычисленные по плитам м² не отправляем — как раньше, только набранное.
          name={qty.source === "slabs" ? undefined : "requestedAreaM2"}
          label={t.m2}
          inputMode="decimal"
          placeholder="12,5"
          autoComplete="off"
          value={qty.qtyAreaM2}
          onChange={(ev) => setQty((q) => editLinkedQty(q, "area", ev.target.value, unitAreaM2))}
          aria-invalid={invalid("requestedAreaM2")}
          className="tnum"
        />
      </div>
      <Field
        id="pr-site"
        name="siteText"
        label={t.site}
        maxLength={200}
        placeholder={t.sitePlaceholder}
        defaultValue={v.siteText}
        aria-invalid={invalid("siteText")}
      />
      <Field
        id="pr-due"
        name="dueDate"
        type="date"
        label={t.due}
        defaultValue={v.dueDate}
        aria-invalid={invalid("dueDate")}
      />
      <Field id="pr-note" label={t.comment}>
        <textarea
          id="pr-note"
          name="note"
          rows={2}
          maxLength={1000}
          placeholder={t.commentPlaceholder}
          defaultValue={v.note}
          aria-invalid={invalid("note")}
          className={inputClass + " py-2"}
        />
      </Field>

      {state.status === "error" && state.error && (
        <Alert variant="danger">{t.errors[state.error] ?? t.errFallback}</Alert>
      )}

      <Button type="submit" size="lg" pending={pending} className="w-full">
        {pending ? t.sending : t.submit}
      </Button>
    </form>
  );
}
