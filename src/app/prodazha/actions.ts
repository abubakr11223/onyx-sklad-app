"use server";

// Продажа и списание — server actions (TZ §5.4, §6.1 шаг 8, §6.2, §7.6).
// Вся доменная логика — в src/lib/sales.ts (одна транзакция: условный
// UPDATE + SaleRecord + AuditLog, ADR-006); здесь только разбор формы,
// русские сообщения и редирект с итогом.

import { revalidatePath } from "next/cache";
import { SLAB_NAME_SELECT, stoneSlabName } from "@/lib/slab-name";
import { closeLeadWithSale, saleStoneTypeId } from "@/lib/partners";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { notifyWarehouseSafe } from "@/lib/shipment-notify-hook";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { notifySaleSafe } from "@/lib/notify-events";
import {
  confirmReturnedUnit,
  returnSale,
  sellBatchVolume,
  sellPatternVolume,
  sellUnit,
  sellWholeBatch,
  type SaleError,
} from "@/lib/sales";
import { formatReturnQty, returnSalePartial } from "@/lib/sale-returns";
import { isPayMethod, formatMoneyCents } from "@/lib/payments";
import { encodeSalePaidSplit } from "./sale-paid-split";
import { normalizeMoneyForSubmit } from "./money-input";
import { formatSaleArea } from "./format-sale-price";
import { validateSalePayment } from "@/lib/validators/sale-payment";
import { validateSaleClientLink } from "@/lib/validators/sale-client";
import { parseVolumeQtyFields } from "@/lib/validators/volume-qty";
import { strOf } from "@/lib/form";
import { parseMutationId } from "@/lib/intake-receipt";
import { claimMutation, completeMutation, releaseMutation } from "@/lib/mutation-claim";
import { ensureFormError } from "@/lib/form-errors";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import prodazhaDict from "@/i18n/prodazha";
import salesLabels from "@/i18n/sales-labels";

/** Вид квитанции MutationReceipt у продажи (src/lib/mutation-claim.ts). */
const SALE_MUTATION_KIND = "SALE";

export type SaleMode =
  | "SLAB"
  | "PIECE"
  | "BATCH_VOLUME"
  | "PATTERN_VOLUME" // ТЗ №3 — продажа из узор-подгруппы
  | "WHOLE_BATCH";

export interface SaleFormState {
  /** Полевые ошибки формы (ключ — имя поля). */
  errors: Record<string, string>;
  /**
   * Конфликт продажи — показывается КРУПНО (TZ §7.1: «уже продан»,
   * чужая бронь, не хватает остатка, параллельное изменение).
   */
  conflict: string | null;
}

const CONFLICT_CODES: ReadonlySet<SaleError["code"]> = new Set([
  "ALREADY_SOLD",
  "RESERVED_BY_OTHER",
  "CONFLICT",
  "NEEDS_CHECK",
  "INSUFFICIENT_REMAINDER",
  "INVALID_STATUS",
]);

function failState(error: SaleError): SaleFormState {
  if (CONFLICT_CODES.has(error.code)) {
    return { errors: {}, conflict: error.message };
  }
  return { errors: { form: error.message }, conflict: null };
}

/** Field validation fail — always include errors.form (silent-form second net). */
function fieldFail(errors: Record<string, string>, locale: Locale = "ru"): SaleFormState {
  return {
    errors: ensureFormError(errors, salesLabels[locale].formCheck),
    conflict: null,
  };
}

/** Итог продажи для баннера успеха — «что, сколько, кому». */
async function saleSummary(saleId: string, locale: Locale): Promise<string> {
  const t = prodazhaDict[locale];
  const sl = salesLabels[locale];
  const sale = await db.saleRecord.findUnique({
    where: { id: saleId },
    include: {
      slab: { select: { ...SLAB_NAME_SELECT, stoneType: { select: { name: true } } } },
      piece: { select: { kind: true, stoneType: { select: { name: true } } } },
      batch: { select: { stoneType: { select: { name: true } } } },
      batchPattern: { select: { description: true } },
    },
  });
  if (!sale) return t.okTitle;
  if (sale.slab) return stoneSlabName(sale.slab.stoneType.name, sale.slab, locale);
  if (sale.piece) {
    const kindRu = sl.pieceKind[sale.piece.kind] ?? sale.piece.kind;
    return `${sale.piece.stoneType.name} — ${kindRu}`;
  }
  if (sale.batch) {
    const qty = [
      sale.qtySlabs !== null && sl.slabsShort(sale.qtySlabs),
      sale.qtyAreaM2 !== null && formatSaleArea(Number(sale.qtyAreaM2), locale),
    ]
      .filter(Boolean)
      .join(" / ");
    const what = sale.batchPattern
      ? t.act.summaryPattern(sale.batchPattern.description)
      : t.volumeFromBatch;
    return `${sale.batch.stoneType.name} — ${what}${qty ? ` (${qty})` : ""}`;
  }
  return t.okTitle;
}

export async function submitSale(
  _prev: SaleFormState,
  formData: FormData,
): Promise<SaleFormState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  // R2 — DEFENSE-IN-DEPTH: сайт открыт («kodsiz»), поэтому прямой POST должен
  // блокироваться на сервере, а не только скрытием UI. Продажа — canSell.
  const locale = await getLocale();
  const t = prodazhaDict[locale].act;
  if (!(await getCapabilities()).canSell) {
    return {
      errors: { form: t.noAccess },
      conflict: null,
    };
  }

  const str = strOf(formData);
  const mode = str("mode") as SaleMode;
  const errors: Record<string, string> = {};

  if (!["SLAB", "PIECE", "BATCH_VOLUME", "PATTERN_VOLUME", "WHOLE_BATCH"].includes(mode)) {
    return { errors: { form: t.unknownMode }, conflict: null };
  }

  // TZ №10+11 §6 — клиент из справочника обязателен (clientId).
  // customerName/contact берутся с карточки; legacy text-only POST отсекается.
  const clientLink = validateSaleClientLink({
    clientId: str("clientId"),
    siteId: str("siteId"),
    siteMode: str("siteMode"),
  }, locale);
  if (!clientLink.ok) {
    Object.assign(errors, clientLink.errors);
  }

  // TZ9-A / CONTRACT: способ оплаты, валюта, цена (>0), для CREDIT — телефон.
  // Валидация только на сервере недостаточна? Нет — форма тоже гейтит, но
  // прямой POST без UI обязан отсекаться здесь (defense-in-depth).
  // customerContact: form may send phone; for CREDIT we prefer Client.phone.
  const payment = validateSalePayment({
    paymentMethod: str("paymentMethod"),
    currency: str("currency"),
    price: str("price"),
    customerContact: str("customerContact"),
    debtDueDate: str("debtDueDate"),
    debtComment: str("debtComment"),
    // ТЗ №20 A — строки «Оплата сейчас» (50/50, предоплата).
    payments: str("payments"),
  }, locale);
  if (!payment.ok) {
    Object.assign(errors, payment.errors);
  }

  const isVolume = mode === "BATCH_VOLUME" || mode === "PATTERN_VOLUME";
  let qtySlabs: number | null = null;
  let qtyAreaM2: number | null = null;
  if (isVolume) {
    // Reject "55 12.5" etc. — never strip spaces into 5512.5 (salebug / TZ9).
    const vol = parseVolumeQtyFields(str("qtySlabs"), str("qtyAreaM2"), locale);
    if (!vol.ok) {
      Object.assign(errors, vol.errors);
    } else {
      qtySlabs = vol.qtySlabs;
      qtyAreaM2 = vol.qtyAreaM2;
    }
  }

  const unitId = str("unitId");
  const batchId = str("batchId");
  const batchPatternId = str("batchPatternId");
  // W1-T1: явное согласие «закрыть мою бронь этой продажей» (только объёмные
  // режимы). Принадлежность и активность брони проверяет sales.ts в транзакции.
  const consumeReservationId = str("consumeReservationId") || null;
  // ТЗ №19 B1 — из какого места брать (принадлежность месту проверяет sales.ts:
  // чужой id просто не попадёт в раскладку узора).
  const batchLocationId = str("batchLocationId") || null;
  if ((mode === "SLAB" || mode === "PIECE") && !unitId) {
    errors.form = t.noUnit;
  }
  if ((mode === "BATCH_VOLUME" || mode === "WHOLE_BATCH") && !batchId) {
    errors.form = t.noBatch;
  }
  if (mode === "PATTERN_VOLUME" && !batchPatternId) {
    errors.form = t.noPattern;
  }

  if (Object.keys(errors).length > 0 || !payment.ok || !clientLink.ok) {
    return fieldFail(errors, locale);
  }

  const pay = payment.data;
  const link = clientLink.data;

  const managerId = await currentActorId();
  if (!managerId) {
    return fieldFail({ form: t.noManager }, locale);
  }

  // Resolve directory row — defense-in-depth if clientId was forged/stale.
  const client = await db.client.findUnique({
    where: { id: link.clientId },
    select: { id: true, name: true, phone: true },
  });
  if (!client) {
    return fieldFail({ clientId: t.clientGone }, locale);
  }

  const siteId: string | null = link.siteId;
  if (siteId) {
    const site = await db.site.findUnique({
      where: { id: siteId },
      select: { id: true, clientId: true },
    });
    if (!site || site.clientId !== client.id) {
      return fieldFail({ siteId: t.siteNotClient }, locale);
    }
  }

  // Denormalized text for history / legacy screens (customerName still filled).
  const customerName = client.name;
  // Prefer form contact if provided; else client phone (CREDIT needs a phone).
  const customerContact =
    pay.customerContact?.trim() || client.phone.trim() || null;

  // Re-check CREDIT phone after resolving client card (ТЗ №20: любой остаток в долг).
  const leavesDebt =
    pay.paymentMethod === "CREDIT" ||
    (pay.payments !== null &&
      pay.payments.reduce((s, r) => s + Math.round(r.amount * 100), 0) <
        Math.round(pay.price * 100));
  if (leavesDebt && !customerContact) {
    return fieldFail({ customerContact: t.creditPhone }, locale);
  }

  // ТЗ №20 B — плановая отгрузка (Ташкент, UTC+5; время необязательно).
  const plannedDate = str("plannedDate");
  const plannedTime = str("plannedTime");
  const modeRaw = str("deliveryMode");
  let plannedAt: Date | null = null;
  if (plannedDate) {
    const okDate = /^\d{4}-\d{2}-\d{2}$/.test(plannedDate);
    const okTime = !plannedTime || /^\d{2}:\d{2}$/.test(plannedTime);
    plannedAt = okDate && okTime
      ? new Date(`${plannedDate}T${plannedTime || "00:00"}:00+05:00`)
      : null;
    if (!plannedAt || Number.isNaN(plannedAt.getTime())) {
      return fieldFail({ plannedDate: t.badPlan }, locale);
    }
  }
  const shipmentPlan = {
    plannedAt,
    plannedHasTime: Boolean(plannedAt && plannedTime),
    deliveryMode:
      modeRaw === "PICKUP" || modeRaw === "DELIVERY" ? (modeRaw as "PICKUP" | "DELIVERY") : null,
  };

  const common = {
    customerName,
    customerContact,
    price: pay.price,
    managerId,
    paymentMethod: pay.paymentMethod,
    payments: pay.payments,
    currency: pay.currency,
    debtDueDate: pay.debtDueDate,
    debtComment: pay.debtComment,
    clientId: client.id,
    siteId,
    shipmentPlan,
    locale,
  };
  // Офлайн-очередь / двойное касание: одна открытая форма = один mutationId =
  // одна продажа. Повтор после записи показывает тот же экран успеха и НЕ
  // продаёт объём второй раз (у плиты сервер и так сказал бы «уже продан»).
  // Без mutationId (старая вкладка) — как раньше.
  const mutationId = parseMutationId(formData.get("mutationId"));
  if (mutationId) {
    const claim = await claimMutation(db, {
      mutationId,
      userId: managerId,
      kind: SALE_MUTATION_KIND,
      entityType: "SaleRecord",
      ownPrefixes: ["/prodazha?"],
      fallbackUrl: "/prodazha?ok=1",
    });
    if (claim.status === "done") redirect(claim.successUrl);
    if (claim.status === "in_flight") return { errors: {}, conflict: t.inFlight };
  }

  let result: Awaited<ReturnType<typeof sellUnit>> | Awaited<ReturnType<typeof sellBatchVolume>>;
  try {
    result =
    mode === "SLAB" || mode === "PIECE"
      ? await sellUnit({ targetType: mode, unitId, ...common })
      : mode === "BATCH_VOLUME"
        ? await sellBatchVolume({
            batchId,
            qtySlabs,
            qtyAreaM2,
            consumeReservationId,
            batchLocationId,
            ...common,
          })
        : mode === "PATTERN_VOLUME"
          ? await sellPatternVolume({
              batchPatternId,
              qtySlabs,
              qtyAreaM2,
              consumeReservationId,
              batchLocationId,
              ...common,
            })
          : await sellWholeBatch({ batchId, consumeReservationId, ...common });
  } catch (e) {
    if (mutationId) await releaseMutation(db, mutationId);
    throw e;
  }

  if (!result.ok) {
    // Не продано (уже продан, нет остатка) — заявку снимаем: исправленный
    // повтор с тем же mutationId должен пройти.
    if (mutationId) await releaseMutation(db, mutationId);
    return failState(result.error);
  }

  // ТЗ №15 §8.2 — задача на отгрузку создана в той же транзакции; теперь, ПОСЛЕ
  // коммита, зовём складчика в Telegram. Продажа уже состоялась: сбой отправки
  // не откатывает её и не показывается менеджеру как ошибка — очередь
  // /otgruzki остаётся источником правды.
  await notifyWarehouseSafe(result.shipmentId, managerId);
  // Продажа — владельцу в приложение (сам продал — не себе).
  await notifySaleSafe(db, result.saleId, managerId);
  // ТЗ №20 C — списание: проверить «Минимальный остаток» вида (после коммита,
  // сбой не роняет продажу).
  await checkMinStockSafe({
    saleRecordIds: [result.saleId],
    batchIds: [batchId],
    batchPatternIds: [batchPatternId],
  });

  // ТЗ №20 L (§13.3) — продажа из заявки партнёра: заявка закрывается со
  // ссылкой на продажу (только если камень совпал и заявка ещё открыта).
  const leadId = str("leadId");
  let leadClosed = false;
  if (leadId) {
    try {
      const stoneTypeId = await saleStoneTypeId(db, result.saleId);
      if (stoneTypeId) {
        leadClosed = await closeLeadWithSale(db, {
          leadId,
          saleId: result.saleId,
          managerId,
          stoneTypeId,
        });
      }
    } catch (err) {
      // Продажа уже оформлена — сбой привязки не откатывает её.
      console.error("[prodazha] closeLeadWithSale:", err);
    }
  }

  const params = new URLSearchParams({
    ok: "1",
    what: await saleSummary(result.saleId, locale),
    customer: customerName,
  });
  if (leadClosed) params.set("leadClosed", "1");
  // F2-B — экран «Продажа оформлена»: крупная сумма, способ, долг. Только
  // показ (как what/customer); данные продажи уже записаны выше.
  const paidCents =
    pay.payments !== null
      ? pay.payments.reduce((s, r) => s + Math.round(r.amount * 100), 0)
      : pay.paymentMethod === "CREDIT"
        ? 0
        : Math.round(pay.price * 100);
  params.set("sum", String(pay.price));
  params.set("cur", pay.currency);
  params.set("pay", pay.paymentMethod);
  const debtCents = Math.round(pay.price * 100) - paidCents;
  if (debtCents > 0) params.set("debt", (debtCents / 100).toFixed(2));
  // Реальная раскладка оплаты («наличные 500 + перечисление 200», остальное в
  // долг) — экран успеха раньше писал один способ даже у смешанной оплаты.
  const paidRows =
    pay.payments !== null
      ? pay.payments
      : pay.paymentMethod === "CREDIT"
        ? []
        : [{ method: pay.paymentMethod, amount: pay.price }];
  const split = encodeSalePaidSplit(paidRows);
  if (split) params.set("paid", split);
  if (debtCents > 0 && pay.debtDueDate) params.set("due", str("debtDueDate"));
  const successUrl = `/prodazha?${params.toString()}`;
  if (mutationId) await completeMutation(db, { mutationId, entityId: result.saleId, successUrl });
  redirect(successUrl);
}

// ─────────────────────── ВОЗВРАТ от клиента (TZ §4.3) ───────────────────────
// Флоу из истории продаж: «Оформить возврат» реверсирует продажу (returnSale),
// затем вернувшаяся единица «требует проверки» → «Подтвердить: в наличии»
// (confirmReturnedUnit). Обе — form-actions с redirect (?retOk/?retErr), как
// setNeedsCheck/updateLocation. Вся доменная логика — в src/lib/sales.ts.

/**
 * «Оформить возврат» по продаже (TZ §4.3). Defense-in-depth: возврат — как
 * продажа, только canSell (OWNER/MANAGER); сайт открыт («kodsiz»), поэтому
 * прямой POST блокируется на сервере, а не только скрытием кнопки.
 */
export async function returnSaleAction(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const locale = await getLocale();
  const t = prodazhaDict[locale].act;
  if (!(await getCapabilities()).canSell) {
    redirect(`/prodazha?retErr=${encodeURIComponent(t.retNoAccess)}`);
  }

  const saleRecordId = String(formData.get("saleRecordId") ?? "").trim();
  if (!saleRecordId) {
    redirect(`/prodazha?retErr=${encodeURIComponent(t.retNoSale)}`);
  }

  const managerId = await currentActorId();
  if (!managerId) {
    redirect(`/prodazha?retErr=${encodeURIComponent(t.retNoManager)}`);
  }

  const methodRaw = String(formData.get("method") ?? "").trim();
  const result = await returnSale({
    saleRecordId,
    managerId: managerId!,
    method: isPayMethod(methodRaw) ? methodRaw : "CASH",
    reason: String(formData.get("reason") ?? "").trim() || null,
    locale,
  });
  if (!result.ok) {
    redirect(`/prodazha?retErr=${encodeURIComponent(result.error.message)}`);
  }
  // ТЗ №20 C — объём вернулся в остаток: снять пометку «мало», если выше порога.
  await checkMinStockSafe({ saleRecordIds: [saleRecordId] });

  const isUnit = result.targetType === "SLAB" || result.targetType === "PIECE";
  const note = isUnit ? t.retUnitNote : volumeReturnNote(result, locale);
  redirect(`/prodazha?retOk=${encodeURIComponent(note)}`);
}

/** «2 плит — сразу в остаток · 1 плит — ждёт приёма складом в «Отгрузках»». */
function volumeReturnNote(
  r: {
    immediateSlabs?: number;
    immediateAreaM2?: number;
    pendingSlabs?: number;
    pendingAreaM2?: number;
  },
  locale: Locale = "ru",
): string {
  const t = prodazhaDict[locale];
  const now = formatReturnQty(r.immediateSlabs ?? null, r.immediateAreaM2 ?? null, locale);
  const later = formatReturnQty(r.pendingSlabs ?? null, r.pendingAreaM2 ?? null, locale);
  return [
    t.returnDone,
    now && t.act.retNow(now),
    later && t.act.retLater(later),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * ТЗ №20 F — «Оформить возврат» объёмной продажи (частичный; пусто = всё).
 * Право: canSell; менеджер — только свои продажи (проверка в транзакции).
 */
async function returnSalePartialCore(
  formData: FormData,
): Promise<{ ok: true; note: string } | { ok: false; message: string }> {
  const locale = await getLocale();
  const t = prodazhaDict[locale].act;
  const fail = (message: string) => ({ ok: false as const, message });
  if (!(await getCapabilities()).canSell) return fail(t.retNoAccess);
  const managerId = await currentActorId();
  if (!managerId) return fail(t.retNoManager);

  const str = strOf(formData);
  const saleRecordId = str("saleRecordId");
  if (!saleRecordId) return fail(t.retNoSale);

  let qtySlabs: number | null = null;
  let qtyAreaM2: number | null = null;
  if (str("qtySlabs") || str("qtyAreaM2")) {
    const vol = parseVolumeQtyFields(str("qtySlabs"), str("qtyAreaM2"), locale);
    if (!vol.ok) return fail(Object.values(vol.errors)[0] ?? t.retBadQty);
    qtySlabs = vol.qtySlabs;
    qtyAreaM2 = vol.qtyAreaM2;
  }

  // Пусто = предложенная сумма (цена × доля).
  let refundCents: number | null = null;
  const refundRaw = normalizeMoneyForSubmit(str("refund"));
  if (refundRaw !== "") {
    const v = Number(refundRaw);
    if (!Number.isFinite(v) || v < 0) return fail(t.retBadRefund);
    refundCents = Math.round(v * 100);
  }
  const methodRaw = str("method");
  const destination = str("destination") === "REMAINDER" ? "REMAINDER" : "SAME_PATTERN";

  const result = await returnSalePartial({
    saleRecordId,
    managerId,
    opts: {
      qtySlabs,
      qtyAreaM2,
      refundCents,
      method: isPayMethod(methodRaw) ? methodRaw : "CASH",
      destination,
      reason: str("reason") || null,
    },
    locale,
  });
  if (!result.ok) return fail(result.error.message);

  // ТЗ №20 C — объём вернулся в остаток: пересчитать порог вида.
  await checkMinStockSafe({ saleRecordIds: [saleRecordId] });

  const cur = str("currency") === "USD" ? "USD" : "UZS";
  const money = [
    result.debtReductionCents > 0 &&
      t.retDebt(formatMoneyCents(result.debtReductionCents, cur, locale)),
    result.cashCents > 0 && t.retCash(formatMoneyCents(result.cashCents, cur, locale)),
  ]
    .filter(Boolean)
    .join(", ");
  const note = [volumeReturnNote(result, locale), money].filter(Boolean).join(" · ");
  return { ok: true, note };
}

const retOkUrl = (note: string) => `/prodazha?retOk=${encodeURIComponent(note)}&view=history`;

/**
 * ТЗ №20 F — «Оформить возврат» объёмной продажи (частичный; пусто = всё).
 * Право: canSell; менеджер — только свои продажи (проверка в транзакции).
 */
export async function returnSalePartialAction(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const r = await returnSalePartialCore(formData);
  if (!r.ok) redirect(`/prodazha?retErr=${encodeURIComponent(r.message)}&view=history`);
  else redirect(retOkUrl(r.note));
}

/**
 * То же для формы с useActionState: отказ возвращается В форму (лист остаётся
 * открытым, введённое не теряется), успех — тот же редирект.
 */
export async function returnSalePartialState(
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const r = await returnSalePartialCore(formData);
  if (!r.ok) return { error: r.message };
  redirect(retOkUrl(r.note));
}

/**
 * «Проверено → в наличии» (TZ §4.3): подтверждает проверку вернувшейся единицы
 * (RETURNED → AVAILABLE). Только canSell (см. returnSaleAction).
 */
export async function confirmReturnAction(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const locale = await getLocale();
  const t = prodazhaDict[locale].act;
  if (!(await getCapabilities()).canSell) {
    redirect(`/prodazha?retErr=${encodeURIComponent(t.confirmNoAccess)}`);
  }

  const targetTypeRaw = String(formData.get("targetType") ?? "").trim();
  if (targetTypeRaw !== "SLAB" && targetTypeRaw !== "PIECE") {
    redirect(`/prodazha?retErr=${encodeURIComponent(t.unknownUnitType)}`);
  }
  const targetType = targetTypeRaw as "SLAB" | "PIECE";

  const unitId = String(formData.get("unitId") ?? "").trim();
  if (!unitId) {
    redirect(`/prodazha?retErr=${encodeURIComponent(t.noUnitGiven)}`);
  }

  const managerId = await currentActorId();
  if (!managerId) {
    redirect(`/prodazha?retErr=${encodeURIComponent(t.retNoManager)}`);
  }

  const result = await confirmReturnedUnit({
    targetType,
    unitId,
    managerId: managerId!,
    locale,
  });
  if (!result.ok) {
    redirect(`/prodazha?retErr=${encodeURIComponent(result.error.message)}`);
  }
  // ТЗ №20 C — плита снова в наличии: пересчитать порог вида.
  await checkMinStockSafe(
    targetType === "SLAB" ? { slabIds: [unitId] } : { pieceIds: [unitId] },
  );

  redirect(`/prodazha?retOk=${encodeURIComponent(t.unitBack)}`);
}
