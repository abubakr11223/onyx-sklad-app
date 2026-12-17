"use client";

// «Поставить бронь» по запросу партнёра: что бронируем (плита — уже выбрана;
// объём — партия / узор со свободным остатком), клиент и срок. Поля
// управляемые — отказ сервера ничего не стирает; ошибка — над кнопкой.

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { reserveLeadAction, type ReserveLeadState } from "../actions";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { FORM_ROW, ROW_INPUT, ROWS, Section } from "@/app/kamen/_ui/ios-blocks";
import { editLinkedQty, relinkQty, type QtySource } from "@/lib/slab-qty";

export interface ReserveOption {
  /** «BATCH:<id>» | «PATTERN:<id>» */
  value: string;
  label: string;
  free: string;
  freeSlabs: number;
  /** Правка №32 — м² одной плиты варианта (плиты ⇄ м²); null — неизвестно. */
  unitAreaM2?: number | null;
}

export interface ReserveLeadTexts {
  unit: string;
  free: string;
  client: string;
  days: string;
  daysPh: string;
  qtySlabs: string;
  qtyArea: string;
  submit: string;
}

const INITIAL: ReserveLeadState = { error: null, occupied: false };

export default function ReserveLeadForm({
  leadId,
  unitTarget,
  options,
  bySlab = false,
  note,
  initial,
  t,
}: {
  leadId: string;
  /** Конкретная плита / кусок («SLAB:<id>») — выбирать нечего. */
  unitTarget: string | null;
  options: ReserveOption[];
  /** Варианты — конкретные плиты («SLAB:<id>»): количество не спрашиваем. */
  bySlab?: boolean;
  /** Короткая пометка под списком плит. */
  note?: ReactNode;
  initial: { target: string; customerName: string; qtySlabs: string; qtyAreaM2: string };
  t: ReserveLeadTexts;
}) {
  const [state, action, pending] = useActionState(reserveLeadAction, INITIAL);
  const [v, setV] = useState({ ...initial, days: "" });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((prev) => ({ ...prev, [k]: e.target.value }));
  const choose = unitTarget === null;
  const isVolume = choose && !bySlab;
  // Правка №32 — плиты ⇄ м² по площади плиты выбранного варианта; заявка
  // только в м² → плиты считаются сразу (вверх).
  const unitOf = (target: string) => options.find((o) => o.value === target)?.unitAreaM2 ?? null;
  const [qtySource, setQtySource] = useState<QtySource>(null);
  const linked = { qtySlabs: v.qtySlabs, qtyAreaM2: v.qtyAreaM2, source: qtySource };
  const applyQty = (next: typeof linked) => {
    setV((prev) => ({ ...prev, qtySlabs: next.qtySlabs, qtyAreaM2: next.qtyAreaM2 }));
    setQtySource(next.source);
  };
  const editQty = (field: "slabs" | "area") => (e: { target: { value: string } }) =>
    applyQty(editLinkedQty(linked, field, e.target.value, unitOf(v.target)));
  const [linkedFor, setLinkedFor] = useState<string | null>(null);
  if (isVolume && linkedFor !== v.target) {
    // Вариант выбран / сменился — во время рендера (без эффекта и лишнего кадра).
    setLinkedFor(v.target);
    applyQty(relinkQty(linked, unitOf(v.target)));
  }

  // Не <form action>: React 19 после вызова сбрасывает форму в DOM (радио).
  const onSubmit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const fd = new FormData(ev.currentTarget);
    startTransition(() => action(fd));
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <input type="hidden" name="leadId" value={leadId} />
      {unitTarget && <input type="hidden" name="target" value={unitTarget} />}

      {choose && (
        <Section title={t.unit} flush>
          <div className={ROWS} role="radiogroup" aria-label={t.unit}>
            {options.map((o) => (
              <label
                key={o.value}
                className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2.5 text-[17px] text-ink has-[:checked]:bg-honey/10 desk:text-[15px]"
              >
                <input
                  type="radio"
                  name="target"
                  value={o.value}
                  checked={v.target === o.value}
                  onChange={set("target")}
                  className="size-5 shrink-0 accent-honey"
                />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.label}</span>
                <span className={"tnum shrink-0 text-[15px] text-ink-2" + (bySlab ? " font-mono" : "")}>
                  {!bySlab && <span className="sr-only">{t.free}: </span>}
                  {o.free}
                </span>
              </label>
            ))}
          </div>
        </Section>
      )}
      {choose && note && <p className="-mt-3 mb-5 px-4 text-[13px] text-ink-2">{note}</p>}

      <Section flush>
        <div className={ROWS}>
          {isVolume && (
            <>
              <label className={FORM_ROW}>
                <span className="shrink-0">{t.qtySlabs}</span>
                <input
                  name="qtySlabs"
                  inputMode="numeric"
                  autoComplete="off"
                  value={v.qtySlabs}
                  onChange={editQty("slabs")}
                  className={ROW_INPUT + " tnum"}
                />
              </label>
              <label className={FORM_ROW}>
                <span className="shrink-0">{t.qtyArea}</span>
                <input
                  // Вычисленные по плитам м² не отправляем — сервер считает сам.
                  name={qtySource === "slabs" ? undefined : "qtyAreaM2"}
                  inputMode="decimal"
                  autoComplete="off"
                  value={v.qtyAreaM2}
                  onChange={editQty("area")}
                  className={ROW_INPUT + " tnum"}
                />
              </label>
            </>
          )}
          <label className={FORM_ROW}>
            <span className="shrink-0">{t.client}</span>
            <input
              name="customerName"
              maxLength={200}
              autoComplete="off"
              value={v.customerName}
              onChange={set("customerName")}
              className={ROW_INPUT}
            />
          </label>
          <label className={FORM_ROW}>
            <span className="shrink-0">{t.days}</span>
            <input
              name="days"
              inputMode="numeric"
              autoComplete="off"
              placeholder={t.daysPh}
              value={v.days}
              onChange={set("days")}
              className={ROW_INPUT + " tnum"}
            />
          </label>
        </div>
      </Section>

      {state.error && (
        <Alert variant="danger" className="mb-4">
          {state.error}
        </Alert>
      )}

      <BottomActionBar className="mt-0 xl:static xl:mx-0 xl:bg-transparent xl:px-0 xl:backdrop-blur-none">
        <Button type="submit" size="lg" pending={pending} className="flex-1">
          {t.submit}
        </Button>
      </BottomActionBar>
    </form>
  );
}
