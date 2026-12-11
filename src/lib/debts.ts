// TZ №9 — domain layer for «Должники» (credit sales).
//
// ═══════════════════════════════════════════════════════════════════════════
// EXPORTED API (binding for o2 / o3 — do not rename)
// ═══════════════════════════════════════════════════════════════════════════
//
// createDebtForSale(tx, {
//   saleRecordId: string,
//   amount: Decimal | string,   // sale price; Decimal preferred, never float math
//   currency: "UZS" | "USD",
//   dueDate?: Date | null,
//   comment?: string | null,
// }): Promise<{ debtId: string }>
//   → Call INSIDE the same $transaction that created the SaleRecord (CREDIT only).
//   → Throws DebtLogicError on validation / unique conflict.
//
// repayDebt(db, {
//   debtId: string,
//   actorId: string,
//   repaidAt: Date,            // inject now — do not Date.now() inside helpers
// }): Promise<
//   | { ok: true; debtId: string; status: "REPAID" }
//   | { ok: false; error: DebtError }
// >
//   → Full repayment only (partial later via repaidAmount room).
//   → Own transaction + AuditLog(STATUS_CHANGE).
//
// cancelDebtForReturnedSale(tx, {
//   saleRecordId: string,
//   actorId: string,
//   now: Date,
// }): Promise<CancelDebtResult>
//   → Call INSIDE returnSale's transaction after marking returnedAt.
//   → ACTIVE → CANCELLED. REPAID → left as REPAID (money was collected; see below).
//   → No debt row → no-op { outcome: "none" }.
//
// listDebts(db, {
//   status?: DebtStatus | "ALL",
//   q?: string,                 // client name/phone ILIKE
//   managerId?: string,
//   overdueOnly?: boolean,
//   currency?: Currency,
//   cursor?: string | null,     // keyset: `${createdAt.toISOString()}_${id}`
//   pageSize?: number,          // default 30, max 100
//   now: Date,                  // for overdue classification
// }): Promise<{ items: DebtListItem[]; nextCursor: string | null }>
//
// Pagination matches sale-history.ts compound keyset (createdAt DESC, id DESC).
// Id-only cursors over two-column order skip/duplicate when createdAt ties.
//
// debtSummary(db, { now: Date }): Promise<DebtSummary>
//   → Per-currency active / overdue totals. NEVER a single combined money figure.
//
// isDebtOverdue(debt, now): boolean  — pure; see dueDate policy below
// normalizeDebtDueDate(date): Date | null — store end of Asia/Tashkent day
//
// ── Design: REPAID + later return (QA scenario A) ──────────────────────────
// If the client already repaid and the sale is then returned: leave REPAID
// (outcome "left_repaid"). Do NOT re-open ACTIVE, do NOT create negative debt.
// ACTIVE → CANCELLED only. Cash refund is outside this module.
//
// ── dueDate / overdue timezone (QA #5) ─────────────────────────────────────
// Warehouse day is Asia/Tashkent (UTC+5, no DST) — same as datetime.ts.
// STORAGE: dueDate = end of that Tashkent calendar day
//          (YYYY-MM-DDT23:59:59.999+05:00) so "due 3 Aug" stays current all day.
// OVERDUE: status===ACTIVE && dueDate != null && now > dueDate
//          (strictly after end of due day in Tashkent).
// createDebtForSale always normalizes via normalizeDebtDueDate so callers that
// pass bare `T00:00:00` (sale-payment.ts legacy) still land on the correct day.
//
// Money is Decimal(14,2) matching SaleRecord.price (sale totals, not unit prices).
// Never Number() arithmetic on amounts. UZS and USD are never added together.

import type { Currency, DebtStatus, Prisma, PrismaClient } from "@prisma/client";
import { Prisma as PrismaNS } from "@prisma/client";
import { APP_TZ, todayTashkentISO } from "@/lib/datetime";
import { MAX_DECIMAL_14_2 } from "@/lib/decimal";
import { SALE_RETURNED_SELECT, netSaleFields } from "@/lib/sale-net";

// ───────────────────────── Errors ─────────────────────────

export type DebtErrorCode =
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "ALREADY_REPAID"
  | "NOT_ACTIVE"
  | "FORBIDDEN";

export interface DebtError {
  code: DebtErrorCode;
  message: string;
}

/** Thrown inside a sale/return $transaction — caller maps to SaleFail if needed. */
export class DebtLogicError extends Error {
  constructor(public readonly debtError: DebtError) {
    super(debtError.message);
    this.name = "DebtLogicError";
  }
}

function fail(code: DebtErrorCode, message: string): DebtError {
  return { code, message };
}

// ───────────────────────── Types ─────────────────────────

export type DebtCurrency = Currency; // "UZS" | "USD"
export type DebtPaymentCurrency = Currency;

export interface CreateDebtForSaleInput {
  saleRecordId: string;
  /** Sale price as Decimal or decimal string (never float). */
  amount: Prisma.Decimal | string;
  currency: Currency;
  dueDate?: Date | null;
  comment?: string | null;
  /** TZ №10+11 — denormalized client link for client card (nullable). */
  clientId?: string | null;
}

export interface RepayDebtInput {
  debtId: string;
  actorId: string;
  /** Injected clock — boundary for repaidAt. */
  repaidAt: Date;
}

export type RepayDebtResult =
  | { ok: true; debtId: string; status: "REPAID" }
  | { ok: false; error: DebtError };

export interface CancelDebtForReturnedSaleInput {
  saleRecordId: string;
  actorId: string;
  now: Date;
}

export type CancelDebtOutcome =
  | "none" // no Debt row for this sale
  | "cancelled" // was ACTIVE → CANCELLED
  | "left_repaid" // was REPAID — preserved (money collected)
  | "already_cancelled";

export interface CancelDebtResult {
  outcome: CancelDebtOutcome;
  debtId: string | null;
}

export interface ListDebtsInput {
  status?: DebtStatus | "ALL";
  q?: string;
  managerId?: string;
  overdueOnly?: boolean;
  currency?: Currency;
  cursor?: string | null;
  pageSize?: number;
  now: Date;
}

export interface DebtListItem {
  id: string;
  saleRecordId: string;
  amount: string; // decimal string
  currency: Currency;
  status: DebtStatus;
  dueDate: Date | null;
  comment: string | null;
  repaidAt: Date | null;
  repaidAmount: string | null;
  /** ТЗ №20 A — остаток долга: amount − внесено (decimal string). */
  remaining: string;
  /** ТЗ №20 A — платежи по долгу (история «25.10 — $100 наличные (Owner)»). */
  payments: {
    amount: string;
    method: string;
    paidAt: Date;
    receivedByName: string;
  }[];
  clientId: string | null;
  createdAt: Date;
  overdue: boolean;
  sale: {
    customerName: string;
    customerContact: string | null;
    soldAt: Date;
    price: string | null;
    targetType: string;
    qtySlabs: number | null;
    qtyAreaM2: string | null;
    managerId: string;
    managerName: string;
    /** Название камня проданной позиции (null — legacy без связи). */
    stoneName?: string | null;
    /** Плита продажи: номер, размер, код — чтобы отличить её в списке. */
    slab?: { label: string; code: string | null; lengthMm: number | null; widthMm: number | null } | null;
    /** Узор объёмной продажи (если продавали из узора). */
    patternName?: string | null;
  };
}

export interface CurrencyMoney {
  currency: Currency;
  /** Decimal string, never float. */
  amount: string;
  count: number;
}

export interface DebtSummary {
  /** Active debts totals — one entry per currency that has rows. */
  activeByCurrency: CurrencyMoney[];
  /** Overdue subset of active (dueDate < now). */
  overdueByCurrency: CurrencyMoney[];
  /** Distinct clients with at least one ACTIVE debt (all currencies). */
  activeDebtorCount: number;
}

const DEFAULT_PAGE = 30;
const MAX_PAGE = 100;

// ───────────────────────── Pure helpers ─────────────────────────

const tashkentYmdFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** YYYY-MM-DD of an instant in Asia/Tashkent. */
export function tashkentYmd(d: Date): string {
  return tashkentYmdFmt.format(d);
}

/**
 * End of a Tashkent calendar day as a UTC instant.
 * `ymd` must be YYYY-MM-DD (the due day the owner typed).
 */
export function endOfTashkentCalendarDay(ymd: string): Date {
  return new Date(`${ymd}T23:59:59.999+05:00`);
}

/**
 * Normalize any dueDate for storage: map to end of that date's Tashkent day.
 * Accepts null. Injected Dates (including ambiguous `T00:00:00` from forms)
 * are re-read as Tashkent YMD then stored as that day's 23:59:59.999+05:00.
 */
export function normalizeDebtDueDate(
  dueDate: Date | null | undefined,
): Date | null {
  if (dueDate == null) return null;
  if (!(dueDate instanceof Date) || Number.isNaN(dueDate.getTime())) {
    return null;
  }
  return endOfTashkentCalendarDay(tashkentYmd(dueDate));
}

/**
 * Overdue = ACTIVE + dueDate set + now is strictly after dueDate.
 * With end-of-Tashkent-day storage, the whole due calendar day is still OK;
 * after local midnight the debt is overdue. `now` is always injected.
 */
export function isDebtOverdue(
  debt: { status: DebtStatus; dueDate: Date | null },
  now: Date,
): boolean {
  if (debt.status !== "ACTIVE") return false;
  if (debt.dueDate == null) return false;
  return now.getTime() > debt.dueDate.getTime();
}

function toDecimal(amount: Prisma.Decimal | string): Prisma.Decimal {
  try {
    const d =
      typeof amount === "string"
        ? new PrismaNS.Decimal(amount)
        : amount;
    if (d.isNaN() || !d.isFinite() || d.lte(0)) {
      throw new DebtLogicError(
        fail("INVALID_INPUT", "Сумма долга — положительное число"),
      );
    }
    // Same cap as SaleRecord.price Decimal(14,2) / MAX_DECIMAL_14_2.
    if (d.gt(new PrismaNS.Decimal(String(MAX_DECIMAL_14_2)))) {
      throw new DebtLogicError(
        fail("INVALID_INPUT", "Сумма долга слишком велика"),
      );
    }
    return d.toDecimalPlaces(2);
  } catch (e) {
    if (e instanceof DebtLogicError) throw e;
    throw new DebtLogicError(
      fail("INVALID_INPUT", "Сумма долга — положительное число"),
    );
  }
}

function decimalString(d: Prisma.Decimal | { toString(): string } | null): string | null {
  if (d == null) return null;
  return d.toString();
}

// ───────────────────────── createDebtForSale ─────────────────────────

/**
 * Creates Debt for a CREDIT sale. Must run in the SAME transaction as
 * saleRecord.create. CASH/CARD callers must not invoke this.
 */
export async function createDebtForSale(
  tx: Prisma.TransactionClient,
  input: CreateDebtForSaleInput,
): Promise<{ debtId: string }> {
  const saleRecordId = input.saleRecordId?.trim();
  if (!saleRecordId) {
    throw new DebtLogicError(fail("INVALID_INPUT", "saleRecordId обязателен"));
  }
  if (input.currency !== "UZS" && input.currency !== "USD") {
    throw new DebtLogicError(fail("INVALID_INPUT", "Валюта — UZS или USD"));
  }
  const amount = toDecimal(input.amount);
  const comment = input.comment?.trim() || null;
  // QA #5 — always store end of Tashkent day, never bare local midnight.
  const dueDate = normalizeDebtDueDate(input.dueDate ?? null);

  try {
    const debt = await tx.debt.create({
      data: {
        saleRecordId,
        amount,
        currency: input.currency,
        status: "ACTIVE",
        dueDate,
        comment,
        clientId: input.clientId?.trim() || null,
      },
      select: { id: true },
    });
    return { debtId: debt.id };
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === "P2002") {
      throw new DebtLogicError(
        fail("INVALID_INPUT", "Долг по этой продаже уже существует"),
      );
    }
    if (code === "P2003") {
      throw new DebtLogicError(fail("NOT_FOUND", "Продажа для долга не найдена"));
    }
    throw e;
  }
}

// ───────────────────────── repayDebt ─────────────────────────

/** Текст отказа «погашение раньше продажи» (экшен мапит его в код ?err=beforesale). */
export const BEFORE_SALE_MESSAGE = "Дата погашения раньше даты продажи";

const tashkentDayKey = (d: Date): string => todayTashkentISO(d);

export async function repayDebt(
  db: PrismaClient | Prisma.TransactionClient,
  input: RepayDebtInput,
): Promise<RepayDebtResult> {
  const debtId = input.debtId?.trim();
  if (!debtId) {
    return { ok: false, error: fail("INVALID_INPUT", "debtId обязателен") };
  }
  if (!input.actorId?.trim()) {
    return { ok: false, error: fail("INVALID_INPUT", "actorId обязателен") };
  }
  if (!(input.repaidAt instanceof Date) || Number.isNaN(input.repaidAt.getTime())) {
    return { ok: false, error: fail("INVALID_INPUT", "repaidAt — корректная дата") };
  }

  const run = async (tx: Prisma.TransactionClient): Promise<RepayDebtResult> => {
    const debt = await tx.debt.findUnique({
      where: { id: debtId },
      select: { id: true, status: true, amount: true, saleRecord: { select: { soldAt: true } } },
    });
    if (!debt) {
      return { ok: false, error: fail("NOT_FOUND", "Долг не найден") };
    }
    // Погашение не может быть раньше дня продажи (Ташкент; тот же день — можно).
    if (tashkentDayKey(input.repaidAt) < tashkentDayKey(debt.saleRecord.soldAt)) {
      return { ok: false, error: fail("INVALID_INPUT", BEFORE_SALE_MESSAGE) };
    }
    if (debt.status === "REPAID") {
      return { ok: false, error: fail("ALREADY_REPAID", "Долг уже погашен") };
    }
    if (debt.status === "CANCELLED") {
      return {
        ok: false,
        error: fail("NOT_ACTIVE", "Долг отменён (возврат продажи) — погасить нельзя"),
      };
    }

    const updated = await tx.debt.updateMany({
      where: { id: debt.id, status: "ACTIVE" },
      data: {
        status: "REPAID",
        repaidAt: input.repaidAt,
        repaidAmount: debt.amount,
      },
    });
    if (updated.count === 0) {
      return {
        ok: false,
        error: fail("NOT_ACTIVE", "Долг изменился параллельно — обновите"),
      };
    }

    await tx.auditLog.create({
      data: {
        userId: input.actorId,
        action: "STATUS_CHANGE",
        entityType: "Debt",
        entityId: debt.id,
        payload: {
          kind: "debt.repay",
          from: "ACTIVE",
          to: "REPAID",
          repaidAt: input.repaidAt.toISOString(),
          repaidAmount: debt.amount.toString(),
        },
      },
    });

    return { ok: true, debtId: debt.id, status: "REPAID" };
  };

  if ("$transaction" in db && typeof db.$transaction === "function") {
    return db.$transaction((tx) => run(tx));
  }
  return run(db as Prisma.TransactionClient);
}

// ───────────────────────── cancelDebtForReturnedSale ─────────────────────────

/**
 * Closes debt when a CREDIT sale is returned. Inventory reverse stays in sales.ts;
 * this only mutates Debt. REPAID debts are intentionally left REPAID.
 */
export async function cancelDebtForReturnedSale(
  tx: Prisma.TransactionClient,
  input: CancelDebtForReturnedSaleInput,
): Promise<CancelDebtResult> {
  const saleRecordId = input.saleRecordId?.trim();
  if (!saleRecordId) {
    return { outcome: "none", debtId: null };
  }

  const debt = await tx.debt.findUnique({
    where: { saleRecordId },
    select: { id: true, status: true },
  });
  if (!debt) {
    return { outcome: "none", debtId: null };
  }
  if (debt.status === "CANCELLED") {
    return { outcome: "already_cancelled", debtId: debt.id };
  }
  if (debt.status === "REPAID") {
    // Money already collected — do not erase. Inventory return still proceeds.
    await tx.auditLog.create({
      data: {
        userId: input.actorId || null,
        action: "STATUS_CHANGE",
        entityType: "Debt",
        entityId: debt.id,
        payload: {
          kind: "debt.return_after_repaid",
          saleRecordId,
          note: "Продажа возвращена после погашения долга — статус REPAID сохранён",
          at: input.now.toISOString(),
        },
      },
    });
    return { outcome: "left_repaid", debtId: debt.id };
  }

  // ACTIVE → CANCELLED
  const updated = await tx.debt.updateMany({
    where: { id: debt.id, status: "ACTIVE" },
    data: { status: "CANCELLED" },
  });
  if (updated.count === 0) {
    // Race: repaid or cancelled in parallel
    const again = await tx.debt.findUnique({
      where: { id: debt.id },
      select: { status: true },
    });
    if (again?.status === "REPAID") {
      return { outcome: "left_repaid", debtId: debt.id };
    }
    return { outcome: "already_cancelled", debtId: debt.id };
  }

  await tx.auditLog.create({
    data: {
      userId: input.actorId || null,
      action: "STATUS_CHANGE",
      entityType: "Debt",
      entityId: debt.id,
      payload: {
        kind: "debt.cancel_return",
        saleRecordId,
        from: "ACTIVE",
        to: "CANCELLED",
        at: input.now.toISOString(),
      },
    },
  });

  return { outcome: "cancelled", debtId: debt.id };
}

// ───────────────────────── listDebts keyset (sale-history shape) ─────────────────────────

export type DebtsListCursor = {
  createdAt: Date;
  id: string;
};

/** Cursor: `${createdAt.toISOString()}_${id}` — same shape as sale-history. */
export function encodeDebtsCursor(c: DebtsListCursor): string {
  return `${c.createdAt.toISOString()}_${c.id}`;
}

/**
 * Parse keyset cursor. Malformed / legacy id-only → null (caller must not
 * fall back to page one as if continuing the list).
 */
export function parseDebtsCursor(
  raw: string | null | undefined,
): DebtsListCursor | null {
  if (!raw) return null;
  const s = raw.trim();
  const i = s.indexOf("_");
  if (i <= 0) return null;
  const iso = s.slice(0, i);
  const id = s.slice(i + 1);
  if (!id) return null;
  const createdAt = new Date(iso);
  if (Number.isNaN(createdAt.getTime())) return null;
  return { createdAt, id };
}

/**
 * SQL filters + compound keyset. Order: createdAt DESC, id DESC.
 * Next page: (createdAt, id) < (c.createdAt, c.id) in that order:
 *   createdAt < c.createdAt OR (createdAt = c.createdAt AND id < c.id)
 */
export function debtsListWhere(
  input: Omit<ListDebtsInput, "cursor" | "pageSize">,
  cursor: DebtsListCursor | null,
): Prisma.DebtWhereInput {
  const and: Prisma.DebtWhereInput[] = [];

  const statusFilter =
    !input.status || input.status === "ALL" ? undefined : input.status;
  if (statusFilter) and.push({ status: statusFilter });
  if (input.currency) and.push({ currency: input.currency });

  // saleRecord nested filters (manager + client q) share one relation object.
  const saleWhere: Prisma.SaleRecordWhereInput = {};
  if (input.managerId) saleWhere.managerId = input.managerId;
  if (input.q?.trim()) {
    const q = input.q.trim();
    saleWhere.OR = [
      { customerName: { contains: q, mode: "insensitive" } },
      { customerContact: { contains: q, mode: "insensitive" } },
    ];
  }
  if (Object.keys(saleWhere).length > 0) {
    and.push({ saleRecord: saleWhere });
  }

  if (input.overdueOnly) {
    // End-of-Tashkent-day storage: overdue when dueDate < now (same as isDebtOverdue).
    and.push({ status: "ACTIVE" });
    and.push({ dueDate: { lt: input.now } });
  }

  if (cursor) {
    and.push({
      OR: [
        { createdAt: { lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { lt: cursor.id } },
      ],
    });
  }

  if (and.length === 0) return {};
  if (and.length === 1) return and[0]!;
  return { AND: and };
}

// ───────────────────────── listDebts ─────────────────────────

export async function listDebts(
  db: PrismaClient | Prisma.TransactionClient,
  input: ListDebtsInput,
): Promise<{ items: DebtListItem[]; nextCursor: string | null }> {
  const pageSize = Math.min(
    MAX_PAGE,
    Math.max(1, input.pageSize ?? DEFAULT_PAGE),
  );
  const now = input.now;

  // Non-empty but unparseable cursor (legacy id-only, garbage): empty page —
  // never 500, never re-serve page one as "continuation".
  if (input.cursor != null && String(input.cursor).trim() !== "") {
    const parsed = parseDebtsCursor(input.cursor);
    if (!parsed) {
      return { items: [], nextCursor: null };
    }
  }

  const cursor = parseDebtsCursor(input.cursor);
  const where = debtsListWhere(input, cursor);

  const rows = await db.debt.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
    include: {
      payments: {
        where: { kind: "PAYMENT" },
        orderBy: { paidAt: "asc" },
        take: 50,
        select: {
          amount: true,
          method: true,
          paidAt: true,
          receivedBy: { select: { name: true } },
        },
      },
      saleRecord: {
        select: {
          customerName: true,
          customerContact: true,
          soldAt: true,
          price: true,
          targetType: true,
          qtySlabs: true,
          qtyAreaM2: true,
          ...SALE_RETURNED_SELECT,
          managerId: true,
          manager: { select: { name: true } },
          slab: {
            select: {
              label: true,
              code: true,
              lengthMm: true,
              widthMm: true,
              stoneType: { select: { name: true } },
            },
          },
          piece: { select: { stoneType: { select: { name: true } } } },
          batch: { select: { stoneType: { select: { name: true } } } },
          batchPattern: { select: { description: true } },
        },
      },
    },
  });

  const page = rows.slice(0, pageSize);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > pageSize && last
      ? encodeDebtsCursor({ createdAt: last.createdAt, id: last.id })
      : null;

  const items: DebtListItem[] = page.map((d) => {
    // Объём покупки — ТЕКУЩИЙ: после частичного возврата «5 плит» стали «3».
    const net = netSaleFields(d.saleRecord);
    return {
    id: d.id,
    saleRecordId: d.saleRecordId,
    amount: d.amount.toString(),
    currency: d.currency,
    status: d.status,
    dueDate: d.dueDate,
    comment: d.comment,
    repaidAt: d.repaidAt,
    repaidAmount: decimalString(d.repaidAmount),
    remaining: d.amount.minus(d.repaidAmount ?? 0).toFixed(2),
    // payments может отсутствовать у старых тест-моков select'а
    payments: (d.payments ?? []).map((p) => ({
      amount: p.amount.toString(),
      method: p.method,
      paidAt: p.paidAt,
      receivedByName: p.receivedBy.name,
    })),
    clientId: d.clientId,
    createdAt: d.createdAt,
    overdue: isDebtOverdue(d, now),
    sale: {
      customerName: d.saleRecord.customerName,
      customerContact: d.saleRecord.customerContact,
      soldAt: d.saleRecord.soldAt,
      price: decimalString(d.saleRecord.price),
      targetType: d.saleRecord.targetType,
      qtySlabs: net.qtySlabs,
      // «8.250» → «8.25»: тот же вид, что у Decimal.toString() без возвратов.
      qtyAreaM2: net.qtyAreaM2 === null ? null : String(Number(net.qtyAreaM2)),
      managerId: d.saleRecord.managerId,
      managerName: d.saleRecord.manager.name,
      stoneName:
        d.saleRecord.slab?.stoneType.name ??
        d.saleRecord.piece?.stoneType.name ??
        d.saleRecord.batch?.stoneType.name ??
        null,
      slab: d.saleRecord.slab
        ? {
            label: d.saleRecord.slab.label,
            code: d.saleRecord.slab.code,
            lengthMm: d.saleRecord.slab.lengthMm,
            widthMm: d.saleRecord.slab.widthMm,
          }
        : null,
      patternName: d.saleRecord.batchPattern?.description ?? null,
    },
  };
  });

  return { items, nextCursor };
}

// ───────────────────────── debtSummary ─────────────────────────

/**
 * Per-currency ACTIVE totals and overdue subset. Never sums UZS+USD.
 */
export async function debtSummary(
  db: PrismaClient | Prisma.TransactionClient,
  input: { now: Date },
): Promise<DebtSummary> {
  const now = input.now;

  const active = await db.debt.findMany({
    where: { status: "ACTIVE" },
    select: {
      amount: true,
      repaidAmount: true,
      currency: true,
      dueDate: true,
      saleRecord: { select: { customerName: true, customerContact: true } },
    },
    take: 10_000, // hard bound — owner portfolio, not unbounded
  });

  type Acc = { amount: Prisma.Decimal; count: number };
  const activeMap = new Map<Currency, Acc>();
  const overdueMap = new Map<Currency, Acc>();
  const debtorKeys = new Set<string>();

  for (const d of active) {
    const cur = d.currency;
    const prev = activeMap.get(cur) ?? {
      amount: new PrismaNS.Decimal(0),
      count: 0,
    };
    // ТЗ №20 A — долг гасится по частям: в итогах — остаток, не исходная сумма.
    const left = d.amount.minus(d.repaidAmount ?? 0);
    prev.amount = prev.amount.plus(left);
    prev.count += 1;
    activeMap.set(cur, prev);

    const key = `${d.saleRecord.customerName}\0${d.saleRecord.customerContact ?? ""}`;
    debtorKeys.add(key);

    if (isDebtOverdue({ status: "ACTIVE", dueDate: d.dueDate }, now)) {
      const o = overdueMap.get(cur) ?? {
        amount: new PrismaNS.Decimal(0),
        count: 0,
      };
      o.amount = o.amount.plus(left);
      o.count += 1;
      overdueMap.set(cur, o);
    }
  }

  const toList = (m: Map<Currency, Acc>): CurrencyMoney[] => {
    const out: CurrencyMoney[] = [];
    for (const cur of ["UZS", "USD"] as Currency[]) {
      const row = m.get(cur);
      if (!row || row.count === 0) continue; // omit empty currency
      out.push({
        currency: cur,
        amount: row.amount.toFixed(2),
        count: row.count,
      });
    }
    return out;
  };

  return {
    activeByCurrency: toList(activeMap),
    overdueByCurrency: toList(overdueMap),
    activeDebtorCount: debtorKeys.size,
  };
}
