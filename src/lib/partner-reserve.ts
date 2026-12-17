// Кабинет партнёра: «Забронировать» и «Узнать срок».
//
// Партнёр склад НЕ блокирует: его «Забронировать» — запрос менеджеру
// (Lead kind = RESERVE). Менеджер в «Заявках» нажимает «Поставить бронь» —
// бронь создаёт обычная доменная функция (reservations.ts: условный переход
// статуса / lockBatchForUpdate, AuditLog), и В ТОЙ ЖЕ транзакции запрос
// закрывается со ссылкой на бронь. Плита уже занята — бронь не создаётся,
// менеджер видит почему, партнёр видит «уже занят».
//
//   parseReserveRequest    — разбор формы партнёра (чисто);
//   createReserveRequest   — Lead(RESERVE) + «История»; один открытый запрос
//                            на (партнёр, код) — Lead.dedupeKey UNIQUE ловит и
//                            двойной тап, и две вкладки;
//   createLeadTimeRequest  — «Узнать срок» (Lead LEAD_TIME), так же один открытый;
//   reserveFromLead        — менеджер ставит бронь по запросу;
//   declineReserveLead     — менеджер отклоняет с короткой причиной;
//   partnerLeadState       — что видит партнёр в «Моих заявках» (чисто).

import {
  Prisma,
  type PrismaClient,
  type LeadAnswer,
  type LeadKind,
  type LeadStatus,
  type ReservationStatus,
} from "@prisma/client";
import { parsePositiveDecimal, parsePositiveInt } from "./validators/intake";
// Только типы: сам модуль чистый (reservations.ts тянет подключение к БД),
// доменные функции брони передаёт вызывающий (ReserveFns).
import type {
  ReserveBatchVolumeInput,
  ReserveResult,
  ReserveUnitInput,
  ReservedHook,
} from "./reservations";
import type { Locale } from "./i18n/locale";

export const RESERVE_CLIENT_MAX = 120;
export const RESERVE_NOTE_MAX = 500;
export const DECLINE_REASON_MAX = 200;

/** Код причины «камень уже занят» (партнёру — локализованный текст). */
export const DECLINE_OCCUPIED = "occupied";

export type ReserveRequestError = "volume" | "slabs" | "area" | "client" | "note";

export interface ReserveRequestInput {
  requestedSlabs: number | null;
  requestedAreaM2: number | null;
  /** «Для кого» — клиент партнёра текстом (уходит в бронь как клиент). */
  clientText: string | null;
  note: string | null;
}

/**
 * Разбор формы «Забронировать». Конкретная плита / кусок (`unit`) — объём не
 * нужен и игнорируется; вид / партия / узор — объём обязателен (плиты или м²).
 */
export function parseReserveRequest(
  raw: {
    requestedSlabs?: string | null;
    requestedAreaM2?: string | null;
    clientText?: string | null;
    note?: string | null;
  },
  opts: { unit: boolean },
): { ok: true; value: ReserveRequestInput } | { ok: false; error: ReserveRequestError } {
  let slabs: number | null = null;
  let area: number | null = null;
  if (!opts.unit) {
    const s = parsePositiveInt(String(raw.requestedSlabs ?? ""));
    if (s === undefined) return { ok: false, error: "slabs" };
    const a = parsePositiveDecimal(String(raw.requestedAreaM2 ?? ""));
    if (a === undefined) return { ok: false, error: "area" };
    if (s == null && a == null) return { ok: false, error: "volume" };
    slabs = s ?? null;
    area = a ?? null;
  }
  const clientText = String(raw.clientText ?? "").trim().replace(/\s+/g, " ");
  if (clientText.length > RESERVE_CLIENT_MAX) return { ok: false, error: "client" };
  const note = String(raw.note ?? "").trim();
  if (note.length > RESERVE_NOTE_MAX) return { ok: false, error: "note" };
  return {
    ok: true,
    value: {
      requestedSlabs: slabs,
      requestedAreaM2: area,
      clientText: clientText || null,
      note: note || null,
    },
  };
}

/** Один ОТКРЫТЫЙ запрос брони на (партнёр, код). Закрытие заявки ключ снимает. */
export function reserveDedupeKey(partnerId: string, stoneCode: string): string {
  return `reserve|${partnerId}|${stoneCode}`;
}

/** Один ОТКРЫТЫЙ вопрос о сроке на (партнёр, вид). */
export function leadTimeDedupeKey(partnerId: string, stoneTypeId: string): string {
  return `leadtime|${partnerId}|${stoneTypeId}`;
}

type CreateDb = Pick<PrismaClient, "lead" | "$transaction">;

async function createDeduped(
  db: CreateDb,
  dedupeKey: string,
  data: Prisma.LeadUncheckedCreateInput,
  audit: { userId: string; payload: Prisma.InputJsonValue },
): Promise<{ id: string; created: boolean }> {
  const existing = await db.lead.findUnique({ where: { dedupeKey }, select: { id: true } });
  if (existing) return { id: existing.id, created: false };
  try {
    const id = await db.$transaction(async (tx) => {
      const lead = await tx.lead.create({ data: { ...data, dedupeKey }, select: { id: true } });
      await tx.auditLog.create({
        data: {
          userId: audit.userId,
          action: "LEAD_CREATE",
          entityType: "Lead",
          entityId: lead.id,
          payload: audit.payload,
        },
      });
      return lead.id;
    });
    return { id, created: true };
  } catch (e) {
    // Две одновременные отправки: вторая упирается в UNIQUE — это та же заявка.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const again = await db.lead.findUnique({ where: { dedupeKey }, select: { id: true } });
      if (again) return { id: again.id, created: false };
    }
    throw e;
  }
}

/**
 * Запрос брони от партнёра. Склад не трогает. `created: false` — такой
 * открытый запрос уже есть (повторный тап / вторая вкладка): вернуть его,
 * менеджера второй раз не уведомлять.
 */
export async function createReserveRequest(
  db: CreateDb,
  args: {
    partnerId: string;
    stoneTypeId: string;
    stoneCode: string;
    stoneName: string;
    value: ReserveRequestInput;
  },
): Promise<{ id: string; created: boolean }> {
  const v = args.value;
  return createDeduped(
    db,
    reserveDedupeKey(args.partnerId, args.stoneCode),
    {
      createdById: args.partnerId,
      source: "PARTNER",
      kind: "RESERVE",
      status: "NEW",
      stoneTypeId: args.stoneTypeId,
      stoneCode: args.stoneCode,
      requestedSlabs: v.requestedSlabs,
      requestedAreaM2: v.requestedAreaM2,
      contact: v.clientText,
      note: v.note,
    },
    {
      userId: args.partnerId,
      payload: {
        kind: "lead.reserve_request",
        stoneTypeId: args.stoneTypeId,
        stoneName: args.stoneName,
        stoneCode: args.stoneCode,
        requestedSlabs: v.requestedSlabs,
        requestedAreaM2: v.requestedAreaM2,
      },
    },
  );
}

/** «Узнать срок» от партнёра — один тап, один открытый вопрос на вид. */
export async function createLeadTimeRequest(
  db: CreateDb,
  args: { partnerId: string; stoneTypeId: string; stoneCode: string; stoneName: string },
): Promise<{ id: string; created: boolean }> {
  return createDeduped(
    db,
    leadTimeDedupeKey(args.partnerId, args.stoneTypeId),
    {
      createdById: args.partnerId,
      source: "PARTNER",
      kind: "LEAD_TIME",
      status: "NEW",
      stoneTypeId: args.stoneTypeId,
      stoneCode: args.stoneCode,
    },
    {
      userId: args.partnerId,
      payload: {
        kind: "lead.leadtime_request",
        stoneTypeId: args.stoneTypeId,
        stoneName: args.stoneName,
        stoneCode: args.stoneCode,
      },
    },
  );
}

// ───────────────────── Менеджер: «Поставить бронь» ─────────────────────

export type LeadReserveErrorCode =
  | "notfound" // запроса нет или это не запрос брони
  | "handled" // уже закрыт (бронь поставлена / отклонён)
  | "target" // цель брони не от этого камня
  | "reason"; // причина отказа пустая или слишком длинная

export class LeadReserveError extends Error {
  constructor(public code: LeadReserveErrorCode) {
    super(code);
    this.name = "LeadReserveError";
  }
}

/** Цель брони: «SLAB:<id>» | «PIECE:<id>» | «BATCH:<id>» | «PATTERN:<id>». */
export function parseReserveTarget(
  raw: string,
): { kind: "SLAB" | "PIECE" | "BATCH" | "PATTERN"; id: string } | null {
  const m = /^(SLAB|PIECE|BATCH|PATTERN):([A-Za-z0-9_-]{1,60})$/.exec(raw.trim());
  return m ? { kind: m[1] as "SLAB" | "PIECE" | "BATCH" | "PATTERN", id: m[2]! } : null;
}

/** Имя клиента брони по умолчанию: «клиент партнёра · партнёр» или сам партнёр. */
export function defaultReserveCustomer(clientText: string | null, partnerName: string): string {
  const c = (clientText ?? "").trim();
  return c ? `${c} · ${partnerName}` : partnerName;
}

type ReserveDb = Pick<PrismaClient, "lead" | "slab" | "piece" | "batch" | "batchPattern">;

/** Доменные функции брони (src/lib/reservations.ts; тесты подставляют свои). */
export interface ReserveFns {
  reserveUnit: (input: ReserveUnitInput) => Promise<ReserveResult>;
  reserveBatchVolume: (input: ReserveBatchVolumeInput) => Promise<ReserveResult>;
}

/**
 * Поставить бронь по запросу партнёра. Бронь — существующей доменной функцией
 * (все инварианты склада там); закрытие запроса со ссылкой на бронь — в той
 * же транзакции (хук onReserved). Запрос уже обработан другим менеджером →
 * хук бросает LeadReserveError("handled") и бронь откатывается.
 *
 * Цель проверяется по камню запроса: плита / кусок / партия / узор должны
 * быть того же вида (подделанный POST чужой камень не забронирует).
 */
export async function reserveFromLead(
  db: ReserveDb,
  args: {
    leadId: string;
    managerId: string;
    target: string;
    qtySlabs: number | null;
    qtyAreaM2: number | null;
    days: number | null;
    customerName: string;
    locale?: Locale;
  },
  fns: ReserveFns,
): Promise<ReserveResult> {
  const lead = await db.lead.findUnique({
    where: { id: args.leadId },
    select: {
      id: true,
      kind: true,
      status: true,
      reservationId: true,
      stoneTypeId: true,
      createdBy: { select: { phone: true, role: true } },
    },
  });
  // Запрос брони или (правка 36) заявка на объём, на которую ответили «Есть —
  // забронировать».
  if (
    !lead ||
    (lead.kind !== "RESERVE" && lead.kind !== "REQUEST") ||
    !lead.stoneTypeId ||
    lead.createdBy?.role !== "PARTNER"
  ) {
    throw new LeadReserveError("notfound");
  }
  if (lead.status === "CLOSED" || lead.reservationId) throw new LeadReserveError("handled");

  const target = parseReserveTarget(args.target);
  if (!target) throw new LeadReserveError("target");

  const onReserved: ReservedHook = async (tx, r) => {
    const res = await tx.lead.updateMany({
      where: { id: lead.id, kind: lead.kind, status: { not: "CLOSED" }, reservationId: null },
      data: {
        status: "CLOSED",
        reservationId: r.reservationId,
        assignedManagerId: args.managerId,
        closeReason: null,
        dedupeKey: null,
      },
    });
    if (res.count !== 1) throw new LeadReserveError("handled");
    await tx.auditLog.create({
      data: {
        userId: args.managerId,
        action: "STATUS_CHANGE",
        entityType: "Lead",
        entityId: lead.id,
        payload: {
          kind: "lead.reserve",
          to: "CLOSED",
          reservationId: r.reservationId,
          expiresAt: r.expiresAt.toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
  };
  const common = {
    customerName: args.customerName,
    customerContact: lead.createdBy.phone ?? null,
    days: args.days,
    managerId: args.managerId,
    locale: args.locale,
    onReserved,
  };

  if (target.kind === "SLAB" || target.kind === "PIECE") {
    const unit =
      target.kind === "SLAB"
        ? await db.slab.findUnique({ where: { id: target.id }, select: { stoneTypeId: true } })
        : await db.piece.findUnique({ where: { id: target.id }, select: { stoneTypeId: true } });
    if (!unit || unit.stoneTypeId !== lead.stoneTypeId) throw new LeadReserveError("target");
    return fns.reserveUnit({ ...common, targetType: target.kind, unitId: target.id });
  }

  let batchId = target.id;
  let batchPatternId: string | null = null;
  if (target.kind === "PATTERN") {
    const p = await db.batchPattern.findUnique({
      where: { id: target.id },
      select: { id: true, batchId: true, batch: { select: { stoneTypeId: true } } },
    });
    if (!p || p.batch.stoneTypeId !== lead.stoneTypeId) throw new LeadReserveError("target");
    batchId = p.batchId;
    batchPatternId = p.id;
  } else {
    const b = await db.batch.findUnique({ where: { id: target.id }, select: { stoneTypeId: true } });
    if (!b || b.stoneTypeId !== lead.stoneTypeId) throw new LeadReserveError("target");
  }
  return fns.reserveBatchVolume({
    ...common,
    batchId,
    batchPatternId,
    qtySlabs: args.qtySlabs,
    qtyAreaM2: args.qtyAreaM2,
  });
}

/**
 * Отклонить запрос брони: CLOSED + причина (код «occupied» или короткий текст
 * менеджера). Условие в UPDATE — повторная отправка ничего не ломает.
 */
export async function declineReserveLead(
  db: Pick<PrismaClient, "$transaction">,
  args: { leadId: string; managerId: string; reason: string },
): Promise<void> {
  const reason = args.reason.trim().replace(/\s+/g, " ");
  if (!reason || reason.length > DECLINE_REASON_MAX) throw new LeadReserveError("reason");
  await db.$transaction(async (tx) => {
    const res = await tx.lead.updateMany({
      where: { id: args.leadId, kind: "RESERVE", status: { not: "CLOSED" }, reservationId: null },
      data: {
        status: "CLOSED",
        closeReason: reason,
        assignedManagerId: args.managerId,
        dedupeKey: null,
      },
    });
    if (res.count !== 1) {
      const exists = await tx.lead.findUnique({ where: { id: args.leadId }, select: { kind: true } });
      throw new LeadReserveError(exists?.kind === "RESERVE" ? "handled" : "notfound");
    }
    await tx.auditLog.create({
      data: {
        userId: args.managerId,
        action: "STATUS_CHANGE",
        entityType: "Lead",
        entityId: args.leadId,
        payload: { kind: "lead.decline", to: "CLOSED", reason } as Prisma.InputJsonValue,
      },
    });
  });
}

// ───────────────────── Что видит партнёр ─────────────────────

export type PartnerLeadState =
  | { kind: "sent" } // отправлена, ждёт менеджера
  | { kind: "contacted" } // менеджер связался
  | { kind: "occupied" } // камень уже занят
  | { kind: "reserved"; until: Date } // бронь до …
  | { kind: "reserveEnded"; how: "sold" | "cancelled" | "expired" }
  | { kind: "declined"; reason: string } // отклонена с причиной менеджера
  // Правка 36 — ответ менеджера одним нажатием (только слова, без остатков).
  | { kind: "answered"; answer: LeadAnswer; days: number | null }
  | { kind: "closed" };

/**
 * Статус заявки глазами партнёра. Запрос брони: «отправлена» → «бронь до …» /
 * «отклонена» / «уже занят». Остальные заявки — обычные три статуса.
 * `unitFree === false` — конкретная плита открытого запроса уже не свободна.
 */
export function partnerLeadState(l: {
  kind: LeadKind;
  status: LeadStatus;
  closeReason: string | null;
  reservation: { status: ReservationStatus; expiresAt: Date } | null;
  unitFree?: boolean | null;
  answer?: LeadAnswer | null;
  answerDays?: number | null;
}): PartnerLeadState {
  // Бронь по заявке (запрос брони или «Есть — забронировать» на заявку объёма).
  if (l.reservation && (l.kind === "RESERVE" || l.kind === "REQUEST")) {
    switch (l.reservation.status) {
      case "ACTIVE":
        return { kind: "reserved", until: l.reservation.expiresAt };
      case "COMPLETED":
        return { kind: "reserveEnded", how: "sold" };
      case "CANCELLED":
        return { kind: "reserveEnded", how: "cancelled" };
      default:
        return { kind: "reserveEnded", how: "expired" };
    }
  }
  if (l.kind === "RESERVE") {
    if (l.status === "CLOSED") {
      if (l.closeReason === DECLINE_OCCUPIED) return { kind: "occupied" };
      if (l.closeReason) return { kind: "declined", reason: l.closeReason };
      if (!l.answer) return { kind: "closed" };
    }
    if (l.status !== "CLOSED" && l.unitFree === false) return { kind: "occupied" };
  }
  if (l.answer) return { kind: "answered", answer: l.answer, days: l.answer === "LEAD_TIME" ? (l.answerDays ?? null) : null };
  if (l.status === "CLOSED") return { kind: "closed" };
  return l.status === "CONTACTED" ? { kind: "contacted" } : { kind: "sent" };
}
