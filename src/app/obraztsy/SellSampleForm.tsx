"use client";

// W1-T2 — форма «Оформить продажу» образца (вынесена из page.tsx).
// Раньше: неконтролируемая форма + redirect ?err — при ошибке валидации ввод
// терялся, ошибка уезжала в общий баннер страницы. Теперь — паттерн SaleForm:
// useActionState + контролируемые поля (React 19 не сбрасывает значения) и
// видимая ошибка у самой формы (Alert danger ⇒ role="alert").
// Цена — тот же money-input, что в SaleForm: показ с группировкой «1 500»,
// на сервер уходит нормализованное число (name="price" через hidden input).

import {
  startTransition,
  useActionState,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import { ListSection } from "@/components/ui/List";
import { FormRow, RowSelect, rowInputClass, rowSelectClass } from "@/app/prodazha/_ui/rows";
import {
  applyMoneyInputChange,
  normalizeMoneyForSubmit,
} from "@/app/prodazha/money-input";
import {
  currencyLabel,
  paymentMethodLabel,
  type PaymentMethod,
  type SaleCurrency,
} from "@/lib/validators/sale-payment";
import { useLocale } from "@/lib/i18n/client";
import obraztsyDict from "@/i18n/obraztsy";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";
import { sellSampleAction } from "./actions";
import { emptySellSampleState } from "./sell-sample-state";

export default function SellSampleForm({ sampleId }: { sampleId: string }) {
  const locale = useLocale();
  const t = obraztsyDict[locale];
  const [state, formAction, pending] = useActionState(
    sellSampleAction,
    emptySellSampleState(),
  );
  /** Display only — может содержать группировку («1 500»). */
  const [priceDisplay, setPriceDisplay] = useState("");
  /** Цифры для валидатора / hidden name="price" — никогда не с пробелами. */
  const [priceSubmit, setPriceSubmit] = useState("");
  const priceInputRef = useRef<HTMLInputElement>(null);
  const priceCaretRef = useRef<number | null>(null);
  const [currency, setCurrency] = useState<SaleCurrency>("UZS");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");

  // Restore caret after re-grouping (как в SaleForm: до отрисовки, без прыжка).
  useLayoutEffect(() => {
    const el = priceInputRef.current;
    const c = priceCaretRef.current;
    if (el && c !== null && document.activeElement === el) {
      el.setSelectionRange(c, c);
    }
    priceCaretRef.current = null;
  }, [priceDisplay]);

  const onPriceChange = (ev: ChangeEvent<HTMLInputElement>) => {
    const next = ev.target.value;
    const sel = ev.target.selectionStart;
    const { display, submit, caret } = applyMoneyInputChange(next, sel);
    priceCaretRef.current = caret;
    setPriceDisplay(display);
    setPriceSubmit(submit);
  };

  const e = state.errors;
  const banner = state.conflict ?? e.form;

  // U1-C — не `action={formAction}`: после отказа React 19 сбрасывает форму в
  // DOM, и управляемые <select> показывали «Сум / Наличные», хотя выбраны
  // USD / Карта (и повторная отправка уходила с DOM-значениями). Отправляем
  // сами — паттерн BreakForm: preventDefault + startTransition.
  const handleSubmit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const fd = new FormData(ev.currentTarget);
    startTransition(() => formAction(fd));
  };

  // F2-B — строки-поля iOS (подпись слева, значение справа); id/name прежние.
  return (
    <form data-offline-kind="sampleSell" onSubmit={handleSubmit} noValidate>
      <input type="hidden" name="sampleId" value={sampleId} />
      <input
        type="hidden"
        name="price"
        value={priceSubmit || normalizeMoneyForSubmit(priceDisplay)}
      />
      {banner && (
        <Alert variant="danger" title={t.saleNotDone} className="mb-4">
          {banner}
        </Alert>
      )}
      <ListSection as="div" title={t.sellTitle}>
        <FormRow
          label={common[locale].price}
          htmlFor={`price-${sampleId}`}
          required
          error={e.price}
          errorId={`price-${sampleId}-error`}
        >
          <input
            ref={priceInputRef}
            id={`price-${sampleId}`}
            inputMode="decimal"
            autoComplete="off"
            placeholder={salesLabels[locale].eg("1 500")}
            value={priceDisplay}
            onChange={onPriceChange}
            aria-invalid={e.price ? true : undefined}
            aria-describedby={e.price ? `price-${sampleId}-error` : undefined}
            className={rowInputClass}
          />
        </FormRow>
        <FormRow label={t.currency} htmlFor={`cur-${sampleId}`} error={e.currency}>
          <RowSelect>
            <select
              id={`cur-${sampleId}`}
              name="currency"
              className={rowSelectClass}
              value={currency}
              onChange={(ev) => setCurrency(ev.target.value as SaleCurrency)}
            >
              <option value="UZS">{currencyLabel("UZS", locale)}</option>
              <option value="USD">{currencyLabel("USD", locale)}</option>
            </select>
          </RowSelect>
        </FormRow>
        <FormRow label={t.payment} htmlFor={`pay-${sampleId}`} error={e.paymentMethod}>
          <RowSelect>
            <select
              id={`pay-${sampleId}`}
              name="paymentMethod"
              className={rowSelectClass}
              value={paymentMethod}
              onChange={(ev) =>
                setPaymentMethod(ev.target.value as PaymentMethod)
              }
            >
              <option value="CASH">{paymentMethodLabel("CASH", locale)}</option>
              <option value="CARD">{paymentMethodLabel("CARD", locale)}</option>
              <option value="CREDIT">{paymentMethodLabel("CREDIT", locale)}</option>
            </select>
          </RowSelect>
        </FormRow>
      </ListSection>
      <Button type="submit" size="lg" pending={pending} className="mb-3 w-full">
        {pending ? t.processing : t.sell}
      </Button>
    </form>
  );
}
