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
 * Q1 — ВСЕ пустые обязательные поля по порядку экрана: вид камня → что
 * бронируем → сколько плит (для партии) → клиент. Пустой список — можно
 * отправлять (остальное, напр. формат срока, проверяет сервер). Поля, которых
 * ещё нет на экране («что бронируем» без вида камня, «сколько плит» без
 * партии), не считаются: ошибку некуда показать.
 */
export function missingReserveFields(
  input: ReserveMissingInput,
  msg: ReserveMissingMessages,
): ReserveMissing[] {
  const out: ReserveMissing[] = [];
  if (!input.stoneId) {
    out.push({ key: "stone", fieldId: "bron-stone", message: msg.stone });
  } else if (!input.target) {
    out.push({ key: "target", fieldId: "bron-target", message: msg.target });
  } else if (input.isBatch && !input.qtySlabs.trim()) {
    out.push({ key: "qtySlabs", fieldId: "bron-qty-slabs", message: msg.qtySlabs });
  }
  if (!input.hasClient) {
    out.push({
      key: "customerName",
      fieldId: "bron-client-search",
      message: msg.customerName,
    });
  }
  return out;
}

/** Первое пустое обязательное поле (куда ставить фокус). null — всё заполнено. */
export function firstMissingReserveField(
  input: ReserveMissingInput,
  msg: ReserveMissingMessages,
): ReserveMissing | null {
  return missingReserveFields(input, msg)[0] ?? null;
}
