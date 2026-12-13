"use client";

// ТЗ №20 F — форма «Оформить возврат» объёмной продажи. Сумма предлагается
// пропорционально (цена × доля) и пересчитывается при вводе количества, пока
// менеджер не поправил её руками. Окончательная проверка — на сервере
// (sale-returns.ts): количество ≤ остатка, сумма ≤ цена − уже возвращено.
// F2-B: кнопка открывает лист (iOS sheet) со строками-полями; имена полей и
// action прежние.

import InfoHint from "@/components/InfoHint";
import { formatMoneyCents, moneyInputValue } from "@/lib/money";
import { useActionState, useState, useTransition } from "react";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import { ListSection } from "@/components/ui/List";
import { PAY_METHODS, payMethodLabel } from "@/lib/payment-rows";
import { currencyLabel } from "@/lib/validators/sale-payment";
import { useLocale } from "@/lib/i18n/client";
import prodazhaDict from "@/i18n/prodazha";
import salesLabels from "@/i18n/sales-labels";
import { returnSalePartialState } from "./actions";
import { normalizeMoneyForSubmit } from "./money-input";
import Sheet, { useSheetState } from "./_ui/Sheet";
import { FormRow, RadioRow, RowSelect, rowInputClass, rowInputLeftClass, rowSelectClass } from "./_ui/rows";

export interface ReturnSaleFormProps {
  saleId: string;
  title: string;
  soldSlabs: number | null;
  soldAreaM2: number | null;
  remSlabs: number | null;
  remAreaM2: number | null;
  /** Цена продажи и уже возвращённая сумма, в центах (null — цены нет/скрыта). */
  priceCents: number | null;
  returnedCents: number;
  currency: "UZS" | "USD" | null;
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });

function parseNum(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export default function ReturnSaleForm(p: ReturnSaleFormProps) {
  const locale = useLocale();
  const t = prodazhaDict[locale];
  const sl = salesLabels[locale];
  const [slabs, setSlabs] = useState("");
  const [area, setArea] = useState("");
  const [refund, setRefund] = useState("");
  const [refundTouched, setRefundTouched] = useState(false);
  const sheet = useSheetState();
  const [state, formAction, pending] = useActionState(returnSalePartialState, { error: null });
  const [, startTransition] = useTransition();
  const idp = `ret-${p.saleId}`;
  const header = t.r.header(
    p.title,
    [
      p.soldSlabs !== null && sl.slabsShort(p.soldSlabs),
      p.soldAreaM2 !== null && `${m2Fmt.format(p.soldAreaM2)} ${sl.m2}`,
    ]
      .filter(Boolean)
      .join(" · "),
  );

  const bySlabs = p.soldSlabs !== null;
  const leftCents =
    p.priceCents === null ? null : Math.max(0, p.priceCents - p.returnedCents);

  // Предложение: доля по плитам (если продано плитами), иначе по м². Пусто = всё.
  const qSlabs = parseNum(slabs);
  const qArea = parseNum(area);
  let suggested: number | null = null;
  if (p.priceCents !== null && leftCents !== null) {
    const sold = bySlabs ? (p.soldSlabs ?? 0) : (p.soldAreaM2 ?? 0);
    const rem = bySlabs ? (p.remSlabs ?? 0) : (p.remAreaM2 ?? 0);
    const q = bySlabs ? (qSlabs ?? (qArea === null ? rem : null)) : (qArea ?? rem);
    if (q !== null && sold > 0) {
      suggested = q >= rem - 1e-6 ? leftCents : Math.min(leftCents, Math.round((p.priceCents * q) / sold));
    }
  }
  const shownRefund = refundTouched ? refund : suggested === null ? "" : moneyInputValue(suggested / 100);

  return (
    <>
      <Button type="button" variant="ghost" size="md" aria-haspopup="dialog" onClick={sheet.show} className="-ms-3">
        {t.returnBtn}
      </Button>
      <Sheet open={sheet.open} onClose={sheet.close} title={t.returnBtn} titleId={`ret-${p.saleId}-title`}>
        <form data-offline-kind="saleReturnPartial"
          action={formAction}
          noValidate
          onSubmit={(ev) => {
            // Без сброса формы React 19: отказ сервера не стирает введённое.
            ev.preventDefault();
            if (pending) return;
            const fd = new FormData(ev.currentTarget);
            startTransition(() => formAction(fd));
          }}
        >
          {state.error && (
            <Alert variant="danger" title={t.retErrTitle} className="mb-4">
              {state.error}
            </Alert>
          )}
          <input type="hidden" name="saleRecordId" value={p.saleId} />
          <input type="hidden" name="currency" value={p.currency ?? ""} />
          <ListSection title={header}>
            {p.soldSlabs !== null && (
              <FormRow label={t.r.slabsOf(String(p.remSlabs))} htmlFor={`${idp}-slabs`}>
                <input
                  id={`${idp}-slabs`}
                  name="qtySlabs"
                  inputMode="numeric"
                  value={slabs}
                  onChange={(e) => setSlabs(e.target.value)}
                  placeholder={String(p.remSlabs ?? "")}
                  className={rowInputClass}
                />
              </FormRow>
            )}
            {p.soldAreaM2 !== null && (
              <FormRow label={t.r.areaOf(m2Fmt.format(p.remAreaM2 ?? 0))} htmlFor={`${idp}-area`}>
                <input
                  id={`${idp}-area`}
                  name="qtyAreaM2"
                  inputMode="decimal"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder={m2Fmt.format(p.remAreaM2 ?? 0)}
                  className={rowInputClass}
                />
              </FormRow>
            )}
          </ListSection>
          {leftCents !== null && (
            <ListSection
              footer={t.r.refundMax(
                formatMoneyCents(leftCents, p.currency === "USD" ? "USD" : "UZS", locale),
              )}
            >
              <FormRow
                label={t.r.refundLabel(currencyLabel(p.currency === "USD" ? "USD" : "UZS", locale))}
                htmlFor={`${idp}-refund`}
                stacked
              >
                <input
                  id={`${idp}-refund`}
                  inputMode="decimal"
                  value={shownRefund}
                  onChange={(e) => {
                    setRefundTouched(true);
                    setRefund(e.target.value);
                  }}
                  className={rowInputLeftClass}
                />
                <input type="hidden" name="refund" value={normalizeMoneyForSubmit(shownRefund)} />
              </FormRow>
              <FormRow label={t.r.method} htmlFor={`${idp}-method`}>
                <RowSelect>
                  <select id={`${idp}-method`} name="method" defaultValue="CASH" className={rowSelectClass}>
                    {PAY_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {payMethodLabel(m, locale)}
                      </option>
                    ))}
                  </select>
                </RowSelect>
              </FormRow>
            </ListSection>
          )}
          <ListSection
            title={
              <span className="inline-flex items-center">
                {t.r.whereStone}
                <InfoHint text={t.r.hint} align="start" />
              </span>
            }
          >
            <RadioRow name="destination" value="SAME_PATTERN" defaultChecked label={t.r.samePattern} />
            {bySlabs && <RadioRow name="destination" value="REMAINDER" label={t.r.toRemainder} />}
          </ListSection>
          <ListSection>
            <FormRow label={t.r.reason} htmlFor={`${idp}-reason`} stacked>
              <input id={`${idp}-reason`} name="reason" maxLength={500} className={rowInputLeftClass} />
            </FormRow>
          </ListSection>
          <Button type="submit" variant="primary" size="lg" pending={pending} className="mb-2 w-full">
            {t.returnBtn}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
