"use client";

// Тендер ТЗ T-19 (§4.2.2) — «Разрез по чертежу». Линия пропила: отступ от
// стороны или две точки на сторонах; живой чертёж с частями (тот же planCut,
// что на сервере — нумерация частей совпадает). Цель: продать часть (через
// общий поток продажи, sellUnitInTx), отрезать кусок или бой на осколки.
// Сервер пересчитывает план сам; клиент — только подсказка и превью.

import { submitKeeping } from "@/lib/submit-keeping";
import { useActionState, useMemo, useState } from "react";
import { withOfflineQueue } from "@/lib/offline/client";
import OfflineQueuedNotice from "@/components/OfflineQueuedNotice";
import { OFFLINE_LABEL_FIELD } from "@/lib/offline/outbox";
import { toast } from "@/components/ui/toast";
import offlineDict from "@/i18n/offline";
import ShapeSvg from "@/components/shape/ShapeSvg";
import InfoTip from "@/components/shape/InfoTip";
import { parseNum } from "@/components/shape/shape-draft";
import Field, { inputClass, labelClass, errorClass } from "@/components/ui/Field";
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Alert from "@/components/ui/Alert";
import BottomActionBar from "@/components/ui/BottomActionBar";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { FormGroup } from "@/app/_components/ios-form";
import ClientPicker from "@/app/prodazha/ClientPicker";
import type { ClientHit } from "@/app/prodazha/client-actions";
import { polygonArea, type Pt } from "@/lib/geometry";
import {
  MAX_CUT_LINES,
  planCut,
  type CutLineInput,
  type CutPurpose,
} from "@/lib/razbit-shape-plan";
import {
  PAYMENT_METHODS,
  SALE_CURRENCIES,
  currencyLabel,
  paymentMethodLabel,
  type PaymentMethod,
  type SaleCurrency,
} from "@/lib/validators/sale-payment";
import { useLocale } from "@/lib/i18n/client";
import shapeDict from "@/i18n/shape";
import common from "@/i18n/common";
import { cutAction, type CutFormState } from "../shape-actions";

const initial: CutFormState = { errors: {} };
const fmt = (n: number, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toString().replace(".", ",");

type LineDraft =
  | { type: "offset"; side: string; distance: string }
  | { type: "points"; sideA: string; offsetA: string; sideB: string; offsetB: string };

/** Черновик линии → CutLineInput (стороны в UI с 1, в данных с 0). */
export function lineFromDraft(d: LineDraft): CutLineInput | null {
  const side = (s: string) => {
    const n = Number(s);
    return Number.isInteger(n) && n >= 1 ? n - 1 : null;
  };
  if (d.type === "offset") {
    const s = side(d.side);
    const dist = parseNum(d.distance);
    if (s === null || dist === null || !(dist > 0)) return null;
    return { type: "offset", side: s, distance: dist };
  }
  const a = side(d.sideA);
  const b = side(d.sideB);
  const oa = parseNum(d.offsetA);
  const ob = parseNum(d.offsetB);
  if (a === null || b === null || oa === null || ob === null || oa < 0 || ob < 0) return null;
  return { type: "points", sideA: a, offsetA: oa, sideB: b, offsetB: ob };
}

function newMutationId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

export default function CutForm({
  unitType,
  unitId,
  polygon,
  canSell,
  canManage,
}: {
  unitType: "SLAB" | "PIECE";
  unitId: string;
  /** Контур единицы (CCW, см) — тот же, что берёт сервер. */
  polygon: Pt[];
  canSell: boolean;
  canManage: boolean;
}) {
  const locale = useLocale();
  const t = shapeDict[locale].rez;
  const c = common[locale];
  // Офлайн: разрез без сети записывается на телефоне и уходит сам
  // (src/lib/offline/*); квитанция mutationId не даст записать его дважды.
  const [savedOffline, setSavedOffline] = useState(false);
  const cutQueued = useMemo(
    () =>
      withOfflineQueue(cutAction, {
        kind: "cut",
        onQueued: () => setSavedOffline(true),
        onUnsaved: () => toast(offlineDict[locale].submitOffline, "danger"),
      }),
    [locale],
  );
  const [state, action, pending] = useActionState(cutQueued, initial);
  const [mutationId] = useState(newMutationId);
  const [lines, setLines] = useState<LineDraft[]>([{ type: "offset", side: "1", distance: "" }]);
  const purposes: CutPurpose[] = [
    ...(canManage ? (["KEEP"] as const) : []),
    ...(canSell ? (["SELL"] as const) : []),
    ...(canManage ? (["BREAK"] as const) : []),
  ];
  const [purpose, setPurpose] = useState<CutPurpose>(purposes[0] ?? "KEEP");
  const [part, setPart] = useState(0);
  const [client, setClient] = useState<ClientHit | null>(null);
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<SaleCurrency>("UZS");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("CASH");
  const [contact, setContact] = useState("");
  const e = state.errors;

  const n = polygon.length;
  const sideOptions = polygon.map((p, i) => {
    const q = polygon[(i + 1) % n];
    return { value: String(i + 1), label: `${i + 1} · ${fmt(Math.hypot(q.x - p.x, q.y - p.y))} ${c.cm}` };
  });

  const inputs = lines.map(lineFromDraft);
  const allValid = inputs.every((l): l is CutLineInput => l !== null);
  const plan = useMemo(
    () => (allValid ? planCut(polygon, inputs as CutLineInput[]) : null),
    // inputs — производное от lines
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [polygon, lines],
  );
  const parts = plan?.ok ? plan.parts : [];
  const chosen = parts.length > 0 ? Math.min(part, parts.length - 1) : 0;
  const roleOf = (i: number) =>
    purpose === "BREAK" ? t.shard : i === chosen ? t.sold : t.remainder;
  const ready =
    plan?.ok === true &&
    parts.length >= 2 &&
    // Цену разбирает сервер (validateSalePayment: пробелы-разряды, запятая) —
    // здесь только «не пусто», иначе «1 500 000» молча гасит кнопку.
    (purpose !== "SELL" || (client !== null && price.trim() !== ""));
  const payload = plan?.ok
    ? JSON.stringify({ lines: inputs, purpose, part: purpose === "BREAK" ? null : chosen })
    : "";

  const setLine = (i: number, next: LineDraft) => setLines((ls) => ls.map((l, j) => (j === i ? next : l)));
  const sideSelect = (id: string, label: string, value: string, onChange: (v: string) => void) => (
    <label htmlFor={id} className="flex flex-col gap-1.5">
      <span className={labelClass}>{label}</span>
      <select id={id} className={inputClass} value={value} onChange={(ev) => onChange(ev.target.value)}>
        {sideOptions.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );

  const queueLabel =
    purpose === "SELL" ? [client?.name, price.trim() ? `${price.trim()} ${currency}` : ""].filter(Boolean).join(" · ") : "";

  if (savedOffline) return <OfflineQueuedNotice kind="cut" label={queueLabel} />;

  return (
    <form onSubmit={submitKeeping(action)} data-offline-ok="" className="flex flex-col gap-6">
      <input type="hidden" name="unitType" value={unitType} />
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="mutationId" value={mutationId} />
      <input type="hidden" name={OFFLINE_LABEL_FIELD} value={queueLabel} />
      <input type="hidden" name="cut" value={payload} />
      {e.form && <Alert variant="danger">{e.form}</Alert>}

      <section className="rounded-card bg-marble p-4">
        <ShapeSvg
          points={polygon}
          parts={parts.map((p, i) => ({
            points: p,
            label: String(i + 1),
            active: purpose !== "BREAK" && i === chosen,
          }))}
          lines={plan?.ok ? plan.lines : []}
          title={t.title}
          className="mx-auto max-w-[480px]"
        />
        {plan && !plan.ok && (
          <p className={`${errorClass} mt-2`}>
            {plan.lineIndex !== null ? `${t.line(plan.lineIndex + 1)}: ` : ""}
            {plan.code === "TOO_MANY"
              ? shapeDict[locale].dom.tooManyParts
              : plan.code === "TOO_SMALL"
                ? shapeDict[locale].dom.partTooSmall
                : shapeDict[locale].dom.cutMisses}
          </p>
        )}
      </section>

      {lines.map((l, i) => (
        <FormGroup key={i} title={t.line(i + 1)}>
          <div className="flex flex-col gap-4">
            <SegmentedControl
              label={t.lineKind}
              options={[
                { value: "offset", label: t.byOffset },
                { value: "points", label: t.byPoints },
              ]}
              value={l.type}
              onChange={(v) =>
                setLine(
                  i,
                  v === "offset"
                    ? { type: "offset", side: "1", distance: "" }
                    : { type: "points", sideA: "1", offsetA: "", sideB: String(Math.min(3, n)), offsetB: "" },
                )
              }
            />
            {l.type === "offset" ? (
              <div className="grid grid-cols-2 gap-3">
                {sideSelect(`cut-${i}-side`, t.sideN, l.side, (v) => setLine(i, { ...l, side: v }))}
                <Field
                  id={`cut-${i}-dist`}
                  label={t.distance}
                  inputMode="decimal"
                  autoComplete="off"
                  suffix={c.cm}
                  value={l.distance}
                  onChange={(ev) => setLine(i, { ...l, distance: ev.target.value })}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  {sideSelect(`cut-${i}-sa`, `${t.pointA} · ${t.sideN}`, l.sideA, (v) => setLine(i, { ...l, sideA: v }))}
                  <Field
                    id={`cut-${i}-oa`}
                    label={t.offsetFromStart}
                    inputMode="decimal"
                    autoComplete="off"
                    suffix={c.cm}
                    value={l.offsetA}
                    onChange={(ev) => setLine(i, { ...l, offsetA: ev.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {sideSelect(`cut-${i}-sb`, `${t.pointB} · ${t.sideN}`, l.sideB, (v) => setLine(i, { ...l, sideB: v }))}
                  <Field
                    id={`cut-${i}-ob`}
                    label={t.offsetFromStart}
                    inputMode="decimal"
                    autoComplete="off"
                    suffix={c.cm}
                    value={l.offsetB}
                    onChange={(ev) => setLine(i, { ...l, offsetB: ev.target.value })}
                  />
                </div>
              </div>
            )}
            {lines.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
              >
                {t.removeLine}
              </Button>
            )}
          </div>
        </FormGroup>
      ))}
      {lines.length < MAX_CUT_LINES && (
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={() => setLines((ls) => [...ls, { type: "offset", side: "1", distance: "" }])}
        >
          {t.addLine}
        </Button>
      )}

      <FormGroup
        title={
          <span className="inline-flex items-center gap-1">
            {t.purpose}
            <InfoTip
              label={t.purpose}
              text={purpose === "SELL" ? t.purposeHintSell : purpose === "KEEP" ? t.purposeHintKeep : t.purposeHintBreak}
            />
          </span>
        }
      >
        <SegmentedControl
          label={t.purpose}
          options={purposes.map((p) => ({
            value: p,
            label: p === "SELL" ? t.sell : p === "KEEP" ? t.keep : t.breakAll,
          }))}
          value={purpose}
          onChange={setPurpose}
        />
      </FormGroup>

      {parts.length > 0 && (
        <FormGroup title={purpose === "BREAK" ? t.parts : t.pickPart}>
          <ul className="flex flex-col gap-2" role={purpose === "BREAK" ? undefined : "radiogroup"}>
            {parts.map((p, i) => {
              const active = purpose !== "BREAK" && i === chosen;
              return (
                <li key={i}>
                  <button
                    type="button"
                    role={purpose === "BREAK" ? undefined : "radio"}
                    aria-checked={purpose === "BREAK" ? undefined : active}
                    disabled={purpose === "BREAK"}
                    onClick={() => setPart(i)}
                    className={`tnum flex min-h-11 w-full items-center justify-between rounded-field px-3 text-left text-[15px] ${
                      active ? "bg-honey/15 font-semibold text-ink" : "bg-ink/[0.04] text-ink"
                    }`}
                  >
                    <span>
                      {t.partN(i + 1)} · {fmt(polygonArea(p) / 10_000, 3)} {c.m2}
                    </span>
                    <span className="text-[13px] text-ink-2">{roleOf(i)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {e.part && <p className={`${errorClass} mt-1.5`}>{e.part}</p>}
        </FormGroup>
      )}

      {purpose === "SELL" && (
        <>
          <input type="hidden" name="clientId" value={client?.id ?? ""} />
          <input type="hidden" name="siteId" value="" />
          <input type="hidden" name="siteMode" value="none" />
          <input type="hidden" name="currency" value={currency} />
          <input type="hidden" name="paymentMethod" value={payMethod} />
          <ClientPicker value={client} onChange={setClient} inputId="cut-client" error={e.clientId} />
          <FormGroup title={t.price}>
            <div className="flex flex-col gap-4">
              <Field
                id="cut-price"
                name="price"
                label={t.price}
                inputMode="decimal"
                autoComplete="off"
                value={price}
                onChange={(ev) => setPrice(ev.target.value)}
                error={e.price}
                suffix={currencyLabel(currency, locale)}
              />
              <SegmentedControl
                label={t.currency}
                options={SALE_CURRENCIES.map((v) => ({ value: v, label: currencyLabel(v, locale) }))}
                value={currency}
                onChange={setCurrency}
              />
              {e.currency && <p className={errorClass}>{e.currency}</p>}
              <SegmentedControl
                label={t.payMethod}
                dense
                options={PAYMENT_METHODS.map((m) => ({ value: m, label: paymentMethodLabel(m, locale) }))}
                value={payMethod}
                onChange={setPayMethod}
              />
              {e.paymentMethod && <p className={errorClass}>{e.paymentMethod}</p>}
              <Field
                id="cut-contact"
                name="customerContact"
                label={t.contact}
                inputMode="tel"
                autoComplete="off"
                value={contact}
                onChange={(ev) => setContact(ev.target.value)}
                error={e.customerContact}
              />
            </div>
          </FormGroup>
        </>
      )}

      <BottomActionBar>
        <ConfirmSubmitButton
          message={t.confirm}
          variant={purpose === "SELL" ? "primary" : "danger"}
          size="lg"
          className="flex-1"
          disabled={!ready}
          pending={pending}
        >
          {purpose === "SELL" ? t.submitSell : t.submit}
        </ConfirmSubmitButton>
      </BottomActionBar>
    </form>
  );
}
