"use client";

// ТЗ №20 F — форма «Оформить возврат» объёмной продажи. Сумма предлагается
// пропорционально (цена × доля) и пересчитывается при вводе количества, пока
// менеджер не поправил её руками. Окончательная проверка — на сервере
// (sale-returns.ts): количество ≤ остатка, сумма ≤ цена − уже возвращено.

import { useState } from "react";
import SubmitButton from "@/components/ui/SubmitButton";
import { inputClass } from "@/components/ui/Field";
import { PAY_METHODS, payMethodLabel } from "@/lib/payment-rows";
import { currencyLabel } from "@/lib/validators/sale-payment";
import { useLocale } from "@/lib/i18n/client";
import prodazhaDict from "@/i18n/prodazha";
import salesLabels from "@/i18n/sales-labels";
import { returnSalePartialAction } from "./actions";
import { normalizeMoneyForSubmit } from "./money-input";
import { DisclosureChevron, summaryClass } from "@/components/ui/Icons";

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

function money(cents: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2, useGrouping: true })
    .format(cents / 100)
    .replace(/ | /g, " ");
}

export default function ReturnSaleForm(p: ReturnSaleFormProps) {
  const locale = useLocale();
  const t = prodazhaDict[locale];
  const sl = salesLabels[locale];
  const [slabs, setSlabs] = useState("");
  const [area, setArea] = useState("");
  const [refund, setRefund] = useState("");
  const [refundTouched, setRefundTouched] = useState(false);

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
  const shownRefund = refundTouched ? refund : suggested === null ? "" : money(suggested);

  return (
    <details className="mt-2">
      <summary className={`${summaryClass} min-h-11 w-fit text-sm font-semibold text-honey-ink hover:underline desk:min-h-9`}>
        {t.returnBtn}
        <DisclosureChevron />
      </summary>
      <form action={returnSalePartialAction} className="mt-2 space-y-2 rounded-card border border-line p-3">
        <input type="hidden" name="saleRecordId" value={p.saleId} />
        <input type="hidden" name="currency" value={p.currency ?? ""} />
        <p className="text-xs font-semibold text-ink-2">
          {t.r.header(
            p.title,
            [
              p.soldSlabs !== null && sl.slabsShort(p.soldSlabs),
              p.soldAreaM2 !== null && `${m2Fmt.format(p.soldAreaM2)} ${sl.m2}`,
            ]
              .filter(Boolean)
              .join(" · "),
          )}
        </p>
        <div className="grid grid-cols-2 gap-2">
          {p.soldSlabs !== null && (
            <label className="block text-sm text-ink-2">
              {t.r.slabsOf(String(p.remSlabs))}
              <input
                name="qtySlabs"
                inputMode="numeric"
                value={slabs}
                onChange={(e) => setSlabs(e.target.value)}
                placeholder={String(p.remSlabs ?? "")}
                className={inputClass + " mt-1"}
              />
            </label>
          )}
          {p.soldAreaM2 !== null && (
            <label className="block text-sm text-ink-2">
              {t.r.areaOf(m2Fmt.format(p.remAreaM2 ?? 0))}
              <input
                name="qtyAreaM2"
                inputMode="decimal"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className={inputClass + " mt-1"}
              />
            </label>
          )}
        </div>
        {leftCents !== null && (
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm text-ink-2">
              {t.r.refundLabel(currencyLabel(p.currency === "USD" ? "USD" : "UZS", locale))}
              <input
                inputMode="decimal"
                value={shownRefund}
                onChange={(e) => {
                  setRefundTouched(true);
                  setRefund(e.target.value);
                }}
                className={inputClass + " mt-1"}
              />
              <input type="hidden" name="refund" value={normalizeMoneyForSubmit(shownRefund)} />
              <span className="mt-1 block text-xs text-ink-2">
                {t.r.refundMax(money(leftCents))}
              </span>
            </label>
            <label className="block text-sm text-ink-2">
              {t.r.method}
              <select name="method" defaultValue="CASH" className={inputClass + " mt-1"}>
                {PAY_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {payMethodLabel(m, locale)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <fieldset className="text-sm text-ink">
          <legend className="mb-1 text-ink-2">{t.r.whereStone}</legend>
          <label className="mr-4 inline-flex items-center gap-1">
            <input type="radio" name="destination" value="SAME_PATTERN" defaultChecked />{" "}
            {t.r.samePattern}
          </label>
          {bySlabs && (
            <label className="inline-flex items-center gap-1">
              <input type="radio" name="destination" value="REMAINDER" /> {t.r.toRemainder}
            </label>
          )}
        </fieldset>
        <label className="block text-sm text-ink-2">
          {t.r.reason}
          <input name="reason" maxLength={500} className={inputClass + " mt-1"} />
        </label>
        <p className="text-xs text-ink-2">
          {t.r.hint}
        </p>
        <SubmitButton variant="secondary" size="sm">
          {t.returnBtn}
        </SubmitButton>
      </form>
    </details>
  );
}
