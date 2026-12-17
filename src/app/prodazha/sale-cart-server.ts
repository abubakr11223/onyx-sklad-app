// Правка №34 — продажа-чек: несколько камней в одной продаже. Каждая строка —
// отдельная продажа (SaleRecord) той же доменной логикой, что одиночная
// продажа (sellUnitInTx / sell*VolumeInTx): охрана остатка, брони, платежи,
// долг на остаток, отгрузка, журнал — но ВСЕ строки в ОДНОЙ транзакции:
// не прошла одна — не продано ничего.
//
// Правка №35 — бронь той же формой: reserveCart (reserveUnitInTx /
// reserveBatchVolumeInTx в одной Serializable-транзакции).
//
// Только сервер (вызывается из submitSale и reserveCartAction).

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentActorId } from "@/lib/session";
import { notifyWarehouseSafe } from "@/lib/shipment-notify-hook";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { notifySaleSafe } from "@/lib/notify-events";
import { closeLeadWithSale, saleStoneTypeId } from "@/lib/partners";
import {
  SaleLogicError,
  sellBatchVolumeInTx,
  sellPatternVolumeInTx,
  sellUnitInTx,
  sellWholeBatchInTx,
  type SaleError,
} from "@/lib/sales";
import {
  ReservationError,
  reserveBatchVolumeInTx,
  reserveUnitInTx,
} from "@/lib/reservations";
import { summaryMethod, isPayMethod, type PayCurrency } from "@/lib/payment-rows";
import { MAX_DECIMAL_14_2, parseBoundedDecimal } from "@/lib/decimal";
import { validateSalePayment } from "@/lib/validators/sale-payment";
import { validateSaleClientLink } from "@/lib/validators/sale-client";
import { parseVolumeQtyFields } from "@/lib/validators/volume-qty";
import { parsePositiveInt } from "@/lib/validators/intake";
import { strOf } from "@/lib/form";
import { parseMutationId } from "@/lib/intake-receipt";
import { claimMutation, completeMutation, releaseMutation } from "@/lib/mutation-claim";
import { ensureFormError } from "@/lib/form-errors";
import type { Locale } from "@/lib/i18n/locale";
import prodazhaDict from "@/i18n/prodazha";
import salesLabels from "@/i18n/sales-labels";
import saleCheckDict from "@/i18n/sale-check";
import {
  allocatePayments,
  convertPayment,
  parseCartLines,
  type CartLineWire,
  type ConvertedPayment,
} from "@/lib/sale-cart";
import { encodeSalePaidSplit } from "./sale-paid-split";
import { saleSummary } from "./sale-summary";

/** Состояние формы-чека (совместимо с SaleFormState одиночной продажи). */
export interface CartFormState {
  errors: Record<string, string>;
  conflict: string | null;
  /** Номер строки чека (как на экране, с 0), к которой относится отказ. */
  lineIndex?: number | null;
}

const SALE_MUTATION_KIND = "SALE";
const RESERVE_MUTATION_KIND = "RESERVE_CART";

const CONFLICT_CODES: ReadonlySet<SaleError["code"]> = new Set([
  "ALREADY_SOLD",
  "RESERVED_BY_OTHER",
  "CONFLICT",
  "NEEDS_CHECK",
  "INSUFFICIENT_REMAINDER",
  "INVALID_STATUS",
]);

/** Ошибка строки внутри общей транзакции — откатывает всё, помнит строку. */
class CartLineError extends Error {
  constructor(
    readonly ui: number | null,
    readonly inner: SaleError | { code: string; message: string },
  ) {
    super(inner.message);
  }
}

function fieldFail(errors: Record<string, string>, locale: Locale): CartFormState {
  return { errors: ensureFormError(errors, salesLabels[locale].formCheck), conflict: null };
}

/** Номер строки на экране (форма шлёт ui) — для показа ошибки у строки. */
function uiOf(line: CartLineWire & { ui?: number }, fallback: number): number {
  return typeof line.ui === "number" && Number.isInteger(line.ui) && line.ui >= 0 ? line.ui : fallback;
}

/** Плановая отгрузка — тот же разбор, что у одиночной продажи. */
function parseShipmentPlan(str: (k: string) => string) {
  const plannedDate = str("plannedDate");
  const plannedTime = str("plannedTime");
  const modeRaw = str("deliveryMode");
  let plannedAt: Date | null = null;
  if (plannedDate) {
    const okDate = /^\d{4}-\d{2}-\d{2}$/.test(plannedDate);
    const okTime = !plannedTime || /^\d{2}:\d{2}$/.test(plannedTime);
    plannedAt = okDate && okTime ? new Date(`${plannedDate}T${plannedTime || "00:00"}:00+05:00`) : null;
    if (!plannedAt || Number.isNaN(plannedAt.getTime())) return { ok: false as const };
  }
  return {
    ok: true as const,
    plan: {
      plannedAt,
      plannedHasTime: Boolean(plannedAt && plannedTime),
      deliveryMode:
        modeRaw === "PICKUP" || modeRaw === "DELIVERY" ? (modeRaw as "PICKUP" | "DELIVERY") : null,
    },
  };
}

/** Разбор оплат формы: [{amount, method, currency, rate}] → в валюту продажи. */
export function parseCartPayments(
  raw: string,
  saleCurrency: PayCurrency,
  locale: Locale,
): { ok: true; rows: ConvertedPayment[] } | { ok: false; error: string } {
  const t = saleCheckDict[locale];
  let arr: unknown;
  try {
    arr = JSON.parse(raw || "[]");
  } catch {
    return { ok: false, error: salesLabels[locale].v.rowsInvalid };
  }
  if (!Array.isArray(arr) || arr.length > 10) return { ok: false, error: salesLabels[locale].v.rowsInvalid };
  const rows: ConvertedPayment[] = [];
  for (const r of arr) {
    const o = (r ?? {}) as Record<string, unknown>;
    const amount = Number(o.amount);
    const method = String(o.method ?? "");
    const currency = o.currency === "USD" ? "USD" : o.currency === "UZS" ? "UZS" : null;
    const rate = o.rate === null || o.rate === undefined || o.rate === "" ? null : Number(o.rate);
    if (!Number.isFinite(amount) || amount < 0 || !isPayMethod(method) || !currency) {
      return { ok: false, error: salesLabels[locale].v.rowsInvalid };
    }
    if (amount === 0) continue;
    const conv = convertPayment(
      { amount, method, currency, rate },
      saleCurrency,
      t.paidInOther,
      salesLabels[locale].currency.UZS,
    );
    if (!conv) return { ok: false, error: t.needRate };
    if (conv.cents > 0) rows.push(conv);
  }
  return { ok: true, rows };
}

type ParsedLine = CartLineWire & {
  ui: number;
  priceCents: number;
  qtySlabsN: number | null;
  qtyAreaN: number | null;
};

function parseLines(
  raw: string,
  locale: Locale,
  forSale: boolean,
): { ok: true; lines: ParsedLine[] } | { ok: false; state: CartFormState } {
  const t = saleCheckDict[locale];
  const parsed = parseCartLines(raw);
  if (!parsed.ok) {
    return {
      ok: false,
      state: fieldFail({ lines: parsed.reason === "empty" ? t.missStones : t.linesInvalid }, locale),
    };
  }
  const out: ParsedLine[] = [];
  for (let i = 0; i < parsed.lines.length; i++) {
    const l = parsed.lines[i] as CartLineWire & { ui?: number };
    const ui = uiOf(l, i);
    let priceCents = 0;
    if (forSale) {
      const p = parseBoundedDecimal(l.price, { max: MAX_DECIMAL_14_2, allowZero: false });
      if (!p.ok || p.value === null) {
        return {
          ok: false,
          state: { ...fieldFail({ lines: t.linePrice }, locale), lineIndex: ui },
        };
      }
      priceCents = Math.round(p.value * 100);
    }
    let qtySlabsN: number | null = null;
    let qtyAreaN: number | null = null;
    if (l.mode === "BATCH_VOLUME" || l.mode === "PATTERN_VOLUME") {
      const vol = parseVolumeQtyFields(l.qtySlabs, l.qtyAreaM2, locale);
      if (!vol.ok) {
        return {
          ok: false,
          state: { ...fieldFail({ lines: Object.values(vol.errors)[0] ?? t.lineQty }, locale), lineIndex: ui },
        };
      }
      qtySlabsN = vol.qtySlabs;
      qtyAreaN = vol.qtyAreaM2;
      if (!forSale && qtySlabsN === null) {
        return {
          ok: false,
          state: { ...fieldFail({ lines: salesLabels[locale].res.slabsHowMany }, locale), lineIndex: ui },
        };
      }
    }
    if (!forSale && l.mode === "WHOLE_BATCH") {
      return { ok: false, state: { ...fieldFail({ lines: t.wholeNoReserve }, locale), lineIndex: ui } };
    }
    out.push({ ...l, ui, priceCents, qtySlabsN, qtyAreaN });
  }
  return { ok: true, lines: out };
}

/**
 * Продажа-чек. Вызывается из submitSale, когда форма прислала cartLines
 * (тот же server action — офлайн-очередь и квитанция mutationId работают как
 * у одиночной продажи). На успехе — redirect на экран «Продажа оформлена».
 */
export async function submitSaleCartCore(formData: FormData, locale: Locale): Promise<CartFormState> {
  const ta = prodazhaDict[locale].act;
  const str = strOf(formData);
  const errors: Record<string, string> = {};

  const linesRes = parseLines(String(formData.get("cartLines") ?? ""), locale, true);
  if (!linesRes.ok) return linesRes.state;
  const lines = linesRes.lines;

  const clientLink = validateSaleClientLink(
    { clientId: str("clientId"), siteId: str("siteId"), siteMode: str("siteMode") },
    locale,
  );
  if (!clientLink.ok) Object.assign(errors, clientLink.errors);

  const currencyRaw = str("currency");
  const currency: PayCurrency | null = currencyRaw === "USD" || currencyRaw === "UZS" ? currencyRaw : null;
  if (!currency) errors.currency = salesLabels[locale].v.pickCurrency;

  const totalCents = lines.reduce((s, l) => s + l.priceCents, 0);
  let payRows: ConvertedPayment[] = [];
  if (currency) {
    const pr = parseCartPayments(str("payments"), currency, locale);
    if (!pr.ok) errors.payments = pr.error;
    else payRows = pr.rows;
  }
  // Итог, оплата, долг, телефон, срок — тот же валидатор, что у одиночной продажи.
  const payment = validateSalePayment(
    {
      paymentMethod: "",
      currency: currencyRaw,
      price: (totalCents / 100).toFixed(2),
      customerContact: str("customerContact"),
      debtDueDate: str("debtDueDate"),
      debtComment: str("debtComment"),
      payments: JSON.stringify(payRows.map((r) => ({ amount: r.cents / 100, method: r.method }))),
    },
    locale,
  );
  if (!payment.ok) {
    for (const [k, v] of Object.entries(payment.errors)) if (!errors[k]) errors[k] = v;
  }
  if (Object.keys(errors).length > 0 || !payment.ok || !clientLink.ok || !currency) {
    return fieldFail(errors, locale);
  }
  const pay = payment.data;
  const link = clientLink.data;

  const managerId = await currentActorId();
  if (!managerId) return fieldFail({ form: ta.noManager }, locale);

  const client = await db.client.findUnique({
    where: { id: link.clientId },
    select: { id: true, name: true, phone: true },
  });
  if (!client) return fieldFail({ clientId: ta.clientGone }, locale);
  const siteId: string | null = link.siteId;
  if (siteId) {
    const site = await db.site.findUnique({ where: { id: siteId }, select: { clientId: true } });
    if (!site || site.clientId !== client.id) return fieldFail({ siteId: ta.siteNotClient }, locale);
  }
  const customerName = client.name;
  const customerContact = pay.customerContact?.trim() || client.phone.trim() || null;
  const paidCents = payRows.reduce((s, r) => s + r.cents, 0);
  if (paidCents < totalCents && !customerContact) {
    return fieldFail({ customerContact: ta.creditPhone }, locale);
  }
  const plan = parseShipmentPlan(str);
  if (!plan.ok) return fieldFail({ plannedDate: ta.badPlan }, locale);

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
    if (claim.status === "in_flight") return { errors: {}, conflict: ta.inFlight };
  }

  // Оплата → по строкам: первая строка оплачивается первой; остаток каждой
  // строки — её долг (срок и комментарий — общие для продажи).
  const perLine = allocatePayments(
    lines.map((l) => l.priceCents),
    payRows,
  );

  type LineResult = { saleId: string; shipmentId: string; batchId: string | null; patternId: string | null };
  let results: LineResult[];
  try {
    results = await db.$transaction(
      async (tx) => {
        const done: LineResult[] = [];
        for (let i = 0; i < lines.length; i++) {
          const l = lines[i];
          const common = {
            customerName,
            customerContact,
            price: l.priceCents / 100,
            managerId,
            paymentMethod: null,
            payments: perLine[i].map((r) => ({ amount: r.cents / 100, method: r.method, comment: r.comment })),
            currency,
            debtDueDate: pay.debtDueDate,
            debtComment: pay.debtComment,
            clientId: client.id,
            siteId,
            shipmentPlan: plan.plan,
            locale,
          };
          try {
            if (l.mode === "SLAB" || l.mode === "PIECE") {
              const r = await sellUnitInTx(tx, { targetType: l.mode, unitId: l.id, ...common });
              done.push({ saleId: r.saleId, shipmentId: r.shipmentId, batchId: null, patternId: null });
            } else if (l.mode === "BATCH_VOLUME") {
              const r = await sellBatchVolumeInTx(tx, {
                batchId: l.id,
                qtySlabs: l.qtySlabsN,
                qtyAreaM2: l.qtyAreaN,
                consumeReservationId: l.consumeReservationId || null,
                batchLocationId: l.batchLocationId || null,
                ...common,
              });
              done.push({ saleId: r.saleId, shipmentId: r.shipmentId, batchId: l.id, patternId: null });
            } else if (l.mode === "PATTERN_VOLUME") {
              const r = await sellPatternVolumeInTx(tx, {
                batchPatternId: l.id,
                qtySlabs: l.qtySlabsN,
                qtyAreaM2: l.qtyAreaN,
                consumeReservationId: l.consumeReservationId || null,
                batchLocationId: l.batchLocationId || null,
                ...common,
              });
              done.push({ saleId: r.saleId, shipmentId: r.shipmentId, batchId: r.batchId, patternId: l.id });
            } else {
              const r = await sellWholeBatchInTx(tx, {
                batchId: l.id,
                consumeReservationId: l.consumeReservationId || null,
                ...common,
              });
              done.push({ saleId: r.saleId, shipmentId: r.shipmentId, batchId: l.id, patternId: null });
            }
          } catch (e) {
            if (e instanceof SaleLogicError) throw new CartLineError(l.ui, e.saleError);
            throw e;
          }
        }
        return done;
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
  } catch (e) {
    if (mutationId) await releaseMutation(db, mutationId);
    if (e instanceof CartLineError) {
      const se = e.inner as SaleError;
      return CONFLICT_CODES.has(se.code)
        ? { errors: {}, conflict: se.message, lineIndex: e.ui }
        : { errors: { form: se.message }, conflict: null, lineIndex: e.ui };
    }
    throw e;
  }

  // После коммита — как у одиночной продажи: складу, владельцу, «мало».
  for (const r of results) {
    await notifyWarehouseSafe(r.shipmentId, managerId);
    await notifySaleSafe(db, r.saleId, managerId);
  }
  await checkMinStockSafe({
    saleRecordIds: results.map((r) => r.saleId),
    batchIds: results.map((r) => r.batchId).filter((x): x is string => Boolean(x)),
    batchPatternIds: results.map((r) => r.patternId).filter((x): x is string => Boolean(x)),
  });

  // Продажа из заявки партнёра: заявка закрывается первой подходящей строкой.
  const leadId = str("leadId");
  let leadClosed = false;
  if (leadId) {
    for (const r of results) {
      try {
        const stoneTypeId = await saleStoneTypeId(db, r.saleId);
        if (stoneTypeId && (await closeLeadWithSale(db, { leadId, saleId: r.saleId, managerId, stoneTypeId }))) {
          leadClosed = true;
          break;
        }
      } catch (err) {
        console.error("[prodazha] closeLeadWithSale:", err);
        break;
      }
    }
  }

  const params = new URLSearchParams({ ok: "1" });
  // Строки чека: одинаковые позиции (несколько плит одного камня) — одной строкой.
  const whats = await Promise.all(results.map((r) => saleSummary(r.saleId, locale)));
  for (const w of whats) params.append("what", w);
  params.set("customer", customerName);
  if (leadClosed) params.set("leadClosed", "1");
  params.set("sum", (totalCents / 100).toFixed(2));
  params.set("cur", currency);
  params.set(
    "pay",
    summaryMethod(payRows.map((r) => ({ amount: r.cents / 100, method: r.method }))),
  );
  const debtCents = totalCents - paidCents;
  if (debtCents > 0) params.set("debt", (debtCents / 100).toFixed(2));
  const split = encodeSalePaidSplit(payRows.map((r) => ({ method: r.method, amount: r.cents / 100 })));
  if (split) params.set("paid", split);
  if (debtCents > 0 && pay.debtDueDate) params.set("due", str("debtDueDate"));
  const successUrl = `/prodazha?${params.toString()}`;
  if (mutationId) await completeMutation(db, { mutationId, entityId: results[0]?.saleId ?? "", successUrl });
  redirect(successUrl);
}

/**
 * Правка №35 — бронь той же формой: все строки одной Serializable-транзакцией
 * (reserveUnitInTx / reserveBatchVolumeInTx — те же проверки, что /bron).
 */
export async function reserveCartCore(formData: FormData, locale: Locale): Promise<CartFormState> {
  const t = saleCheckDict[locale];
  const str = strOf(formData);
  const linesRes = parseLines(String(formData.get("cartLines") ?? ""), locale, false);
  if (!linesRes.ok) return linesRes.state;
  const lines = linesRes.lines;

  const errors: Record<string, string> = {};
  const clientId = str("clientId");
  const client = clientId
    ? await db.client.findUnique({ where: { id: clientId }, select: { id: true, name: true, phone: true } })
    : null;
  if (!client) errors.clientId = t.missClient;
  const daysRaw = str("days");
  const days = daysRaw === "" ? null : parsePositiveInt(daysRaw);
  if (days === undefined) errors.days = t.badDays;
  if (Object.keys(errors).length > 0 || !client) return fieldFail(errors, locale);

  const managerId = await currentActorId();
  if (!managerId) return fieldFail({ form: prodazhaDict[locale].act.noManager }, locale);

  const mutationId = parseMutationId(formData.get("reserveMutationId"));
  if (mutationId) {
    const claim = await claimMutation(db, {
      mutationId,
      userId: managerId,
      kind: RESERVE_MUTATION_KIND,
      entityType: "Reservation",
      ownPrefixes: ["/bron?"],
      fallbackUrl: "/bron?ok=1",
    });
    if (claim.status === "done") redirect(claim.successUrl);
    if (claim.status === "in_flight") return { errors: {}, conflict: prodazhaDict[locale].act.inFlight };
  }

  let firstId = "";
  const touched: { slabIds: string[]; pieceIds: string[]; batchIds: string[]; batchPatternIds: string[] } = {
    slabIds: [],
    pieceIds: [],
    batchIds: [],
    batchPatternIds: [],
  };
  try {
    await db.$transaction(
      async (tx) => {
        for (const l of lines) {
          try {
            const base = {
              customerName: client.name,
              customerContact: client.phone,
              clientId: client.id,
              days: days ?? null,
              managerId,
              locale,
            };
            let r: { reservationId: string };
            if (l.mode === "SLAB" || l.mode === "PIECE") {
              r = await reserveUnitInTx(tx, { targetType: l.mode, unitId: l.id, ...base });
              (l.mode === "SLAB" ? touched.slabIds : touched.pieceIds).push(l.id);
            } else {
              const pattern =
                l.mode === "PATTERN_VOLUME"
                  ? await tx.batchPattern.findUnique({ where: { id: l.id }, select: { id: true, batchId: true } })
                  : null;
              if (l.mode === "PATTERN_VOLUME" && !pattern) {
                throw new ReservationError("NOT_FOUND", salesLabels[locale].sale.patternNotFound);
              }
              r = await reserveBatchVolumeInTx(tx, {
                batchId: pattern?.batchId ?? l.id,
                batchPatternId: pattern?.id ?? null,
                qtySlabs: l.qtySlabsN,
                qtyAreaM2: l.qtyAreaN,
                ...base,
              });
              if (pattern) touched.batchPatternIds.push(pattern.id);
              else touched.batchIds.push(l.id);
            }
            if (!firstId) firstId = r.reservationId;
          } catch (e) {
            if (e instanceof ReservationError) throw new CartLineError(l.ui, { code: e.code, message: e.message });
            if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
              throw new CartLineError(l.ui, { code: "UNIT_UNAVAILABLE", message: t.unitTaken });
            }
            throw e;
          }
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000, maxWait: 15_000 },
    );
  } catch (e) {
    if (mutationId) await releaseMutation(db, mutationId);
    if (e instanceof CartLineError) return { errors: {}, conflict: e.message, lineIndex: e.ui };
    if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2034" || e.code === "P2002")) {
      return { errors: {}, conflict: t.txConflict };
    }
    throw e;
  }

  await checkMinStockSafe(touched);
  const successUrl = "/bron?ok=1";
  if (mutationId) await completeMutation(db, { mutationId, entityId: firstId, successUrl });
  redirect(successUrl);
}
