// W3-T1 — значения полей брони как единое состояние формы.
//
// React 19: <form action={…}> сбрасывает НЕуправляемые поля после каждого
// вызова экшена — включая отказ по валидации. Менеджер терял имя клиента,
// контакт, количество и срок, хотя бронь не создалась. Проверенный в проекте
// паттерн (SaleForm / IntakeForm / SellSampleForm): управляемые поля +
// useActionState, значения живут в React-состоянии и переживают отказ.
//
// Здесь — чистая часть решения (без React), поэтому тестируется отдельно.

import type { ReserveFormState } from "./actions";

export interface ReserveValues {
  customerName: string;
  customerContact: string;
  days: string;
  qtySlabs: string;
  qtyAreaM2: string;
}

export const emptyReserveValues = (): ReserveValues => ({
  customerName: "",
  customerContact: "",
  days: "",
  qtySlabs: "",
  qtyAreaM2: "",
});

/** Отказ = экшен вернул хотя бы одну ошибку (ensureFormError гарантирует form). */
export function reserveFailed(state: ReserveFormState): boolean {
  return Object.keys(state.errors).length > 0;
}

/**
 * Что показывать в полях после ответа сервера:
 * отказ → ровно то, что менеджер уже ввёл (ничего не теряем);
 * успех → чистая форма (осознанный сброс, а не побочный эффект React).
 *
 * На успехе экшен делает redirect("/bron?ok=1") — баннер «Бронь оформлена»
 * рисует страница по ответу сервера, форма сама успех не празднует.
 */
export function nextReserveValues(
  prev: ReserveValues,
  state: ReserveFormState,
): ReserveValues {
  return reserveFailed(state) ? prev : emptyReserveValues();
}

/** U1-C — что ещё не заполнено перед отправкой брони. */
export interface ReserveMissingInput {
  stoneId: string;
  target: string;
  isBatch: boolean;
  qtySlabs: string;
  hasClient: boolean;
}

export interface ReserveMissingMessages {
  stone: string;
  target: string;
  qtySlabs: string;
  customerName: string;
}

export interface ReserveMissing {
  /** Ключ ошибки поля (Field error=…). */
  key: "stone" | "target" | "qtySlabs" | "customerName";
  /** id элемента для фокуса. */
  fieldId: string;
  message: string;
}

/**
 * Первое пустое обязательное поле по порядку экрана: вид камня → что
 * бронируем → сколько плит (для партии) → клиент. null — можно отправлять
 * (остальное, напр. формат срока, проверяет сервер).
 */
export function firstMissingReserveField(
  input: ReserveMissingInput,
  msg: ReserveMissingMessages,
): ReserveMissing | null {
  if (!input.stoneId) {
    return { key: "stone", fieldId: "bron-stone", message: msg.stone };
  }
  if (!input.target) {
    return { key: "target", fieldId: "bron-target", message: msg.target };
  }
  if (input.isBatch && !input.qtySlabs.trim()) {
    return { key: "qtySlabs", fieldId: "bron-qty-slabs", message: msg.qtySlabs };
  }
  if (!input.hasClient) {
    return {
      key: "customerName",
      fieldId: "bron-client-search",
      message: msg.customerName,
    };
  }
  return null;
}
