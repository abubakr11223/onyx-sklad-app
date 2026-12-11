// U1-C — «Далее — подтверждение» никогда не серая молча.
//
// Раньше кнопка шага «Клиент и оплата» была disabled, пока не заполнено всё,
// и менеджер не понимал, чего не хватает. Теперь она активна: тап без данных
// показывает сообщение у ПЕРВОГО пустого поля (по порядку экрана) и ставит на
// него фокус — как в приёмке и брони. Чистая функция — тестируется отдельно.

import salesLabels from "@/i18n/sales-labels";
import type { Locale } from "@/lib/i18n/locale";
import { todayTashkentISO } from "@/lib/datetime";
import obraztsy from "@/i18n/obraztsy";

export interface SaleStepInput {
  /** Продажа образцом (галочка «Выдать как образец»). */
  asSample: boolean;
  /** Объём из партии/узора — нужно количество. */
  isVolume: boolean;
  qtySlabs: string;
  qtyAreaM2: string;
  hasClient: boolean;
  clientPhone: string;
  /** Режим «Выбрать объект» без выбранного объекта. */
  siteModeExisting: boolean;
  siteId: string;
  /** Цена для отправки (цифры, без группировки). */
  price: string;
  priceNum: number;
  overpaid: boolean;
  /** Остаток уходит в долг (цена > оплачено). */
  isCredit: boolean;
  sampleDueDate: string;
  /** Залог образца как введён (пусто — без залога). */
  sampleDeposit?: string;
  /** Срок долга «ГГГГ-ММ-ДД» (пусто — без срока). */
  debtDueDate?: string;
  /** «Сегодня» в Ташкенте «ГГГГ-ММ-ДД» — даты не раньше него. */
  today?: string;
}

export interface SaleStepMissing {
  /** Ключ ошибки поля (тот же, что у сервера). */
  key:
    | "qtySlabs"
    | "clientId"
    | "clientPhone"
    | "siteId"
    | "price"
    | "payments"
    | "returnDueDate"
    | "depositAmount"
    | "debtDueDate";
  /** id элемента для фокуса. */
  fieldId: string;
  message: string;
}

/** «500», «1 500,50», «12.5» — положительная сумма (как на сервере: Number > 0). */
function isPositiveAmount(raw: string): boolean {
  const n = Number(raw.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0;
}

export function firstMissingSaleStep(
  input: SaleStepInput,
  locale: Locale = "ru",
): SaleStepMissing | null {
  const L = salesLabels[locale];
  const today = input.today ?? todayTashkentISO();
  const noQty = input.isVolume && !input.qtySlabs.trim() && !input.qtyAreaM2.trim();
  if (noQty) {
    return {
      key: "qtySlabs",
      fieldId: "f-qtySlabs",
      message: input.asSample ? L.sample.volumeRequired : L.sale.volumeRequired,
    };
  }
  if (!input.hasClient) {
    return {
      key: "clientId",
      fieldId: "f-client-search",
      message: input.asSample ? L.sample.pickClient : L.v.clientRequired,
    };
  }
  if (input.asSample) {
    if (!input.sampleDueDate.trim()) {
      return { key: "returnDueDate", fieldId: "f-sample-due", message: L.sample.dueRequired };
    }
    // Те же отказы, что у сервера (samples.ts / issueSampleAction), — сразу на
    // шаге, где это вводят, а не после «Подтвердить».
    if (input.sampleDueDate.trim() < today) {
      return { key: "returnDueDate", fieldId: "f-sample-due", message: L.sample.duePast };
    }
    const deposit = (input.sampleDeposit ?? "").trim();
    if (deposit && !isPositiveAmount(deposit)) {
      return { key: "depositAmount", fieldId: "f-deposit", message: obraztsy[locale].errDeposit };
    }
    return null;
  }
  if (input.siteModeExisting && !input.siteId) {
    return { key: "siteId", fieldId: "f-site", message: L.v.siteRequired };
  }
  if (!input.price.trim()) {
    return { key: "price", fieldId: "f-price", message: L.sale.priceRequired };
  }
  if (!(input.priceNum > 0)) {
    return { key: "price", fieldId: "f-price", message: L.v.priceGt0 };
  }
  if (input.overpaid) {
    return { key: "payments", fieldId: "f-pay-amount-0", message: L.pay.overpaid };
  }
  if (input.isCredit && !input.clientPhone.trim()) {
    return { key: "clientPhone", fieldId: "f-client-box", message: L.sale.creditPhone };
  }
  const due = (input.debtDueDate ?? "").trim();
  if (input.isCredit && due && due < today) {
    return { key: "debtDueDate", fieldId: "f-debtDue", message: L.v.debtDuePast };
  }
  return null;
}
