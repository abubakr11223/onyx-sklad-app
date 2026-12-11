// S2-A — Бронь (reservations): TZ §4.4, §6.6, §7.5; data-model.md §1.6, §2, §3.
// Bu modul server action'lardan HAM kelajakdagi Telegram botdan HAM chaqiriladi —
// UI ga bog'liq narsa yo'q. Sof hisob-helperlar (DB-siz) alohida export qilinadi
// va unit-testlanadi; DB-amallar Prisma $transaction ichida:
//  • statusga o'tish — SHARTLI UPDATE (`updateMany WHERE status=…`, §2 oxiri),
//    0 qator = birlik allaqachon boshqa holatda → do'stona xato;
//  • DB partial unique (Reservation_slabId/pieceId_active_key) — poyga zaxirasi,
//    P2002 o'sha do'stona xatoga mapping qilinadi (TZ §7.5);
//  • AuditLog asosiy amal bilan BITTA tranzaksiyada (§1.10).

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  CUTTING_MARGIN_MM,
  computeFreeRemainder,
} from "@/lib/inventory";
import { lockBatchForUpdate } from "@/lib/batch-lock";
import { MAX_DECIMAL_FIELD, MAX_INT_FIELD } from "@/lib/validators/intake";
import { formatLocation } from "@/lib/locations";
import { compareNatural } from "@/lib/natural-sort";
import { slabName } from "@/lib/slab-name";
import { computeBatchVolumeHolds } from "@/lib/volume-holds";
import { areaForSlabs, checkPatternAvailable, loadPatternStock } from "@/lib/pattern-stock";
import type { Locale } from "@/lib/i18n/locale";
import salesLabels from "@/i18n/sales-labels";
import { formatTashkentDate, todayTashkentISO } from "@/lib/datetime";

// ─────────────────────────── Konstantalar / xatolar ───────────────────────────

/** ADR-003: default 3 kun; haqiqiy qiymat AppConfig.reservationDays da. */
export const DEFAULT_RESERVATION_DAYS = 3;
export const RESERVATION_DAYS_KEY = "reservationDays";
/** Sog'lom yuqori chegara — «vechniy rezerv»ga qarshi (TZ §4.4). */
export const MAX_RESERVATION_DAYS = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

export type ReservationErrorCode =
  | "VALIDATION" // kiritilgan ma'lumot noto'g'ri
  | "NOT_FOUND" // bron/partiya topilmadi
  | "UNIT_UNAVAILABLE" // birlik AVAILABLE emas yoki needsCheck (§2 taqiqlar)
  | "VOLUME_EXCEEDED" // BATCH_VOLUME invarianti (§1.6/§3)
  | "FORBIDDEN" // faqat bron egasi yoki OWNER (§2 o'tish №5)
  | "NOT_ACTIVE" // bron allaqachon ACTIVE emas
  | "CONFLICT"; // parallel tranzaksiya to'qnashuvi — qayta urinish kerak

/** Foydalanuvchiga ko'rsatsa bo'ladigan (ruscha) xabarli tipli xato. */
export class ReservationError extends Error {
  constructor(
    public readonly code: ReservationErrorCode,
    message: string,
    /** Поле формы, к которому относится ошибка (UI не парсит текст — он локализован). */
    public readonly field?: "days" | "customerName",
  ) {
    super(message);
    this.name = "ReservationError";
  }
}

const T = (locale: Locale | null | undefined) => salesLabels[locale ?? "ru"].res;

// ──────────────────── Sof helperlar (DB YO'Q — unit-test) ────────────────────

/** AppConfig.reservationDays qiymatini parse qiladi; buzuq/yo'q → default 3. */
export function parseReservationDaysConfig(
  value: string | null | undefined,
): number {
  if (value == null) return DEFAULT_RESERVATION_DAYS;
  const n = Number.parseInt(value.trim(), 10);
  return Number.isInteger(n) && n >= 1 && n <= MAX_RESERVATION_DAYS
    ? n
    : DEFAULT_RESERVATION_DAYS;
}

/**
 * Amaldagi bron muddati (kun): foydalanuvchi kiritgani ?? config ?? 3.
 * Foydalanuvchi qiymati chegaradan tashqarida bo'lsa — VALIDATION xato
 * (jim «to'g'irlab» yubormaymiz — menejer nima kiritganini bilishi kerak).
 */
export function resolveReservationDays(
  daysInput: number | null | undefined,
  configValue: string | null | undefined,
  locale: Locale = "ru",
): number {
  if (daysInput == null) return parseReservationDaysConfig(configValue);
  if (
    !Number.isInteger(daysInput) ||
    daysInput < 1 ||
    daysInput > MAX_RESERVATION_DAYS
  ) {
    throw new ReservationError("VALIDATION", T(locale).daysRange(MAX_RESERVATION_DAYS), "days");
  }
  return daysInput;
}

/** expiresAt = now + days (ADR-003). */
export function computeExpiresAt(now: Date, days: number): Date {
  return new Date(now.getTime() + days * DAY_MS);
}

// ───────────── Продление брони (даты — по Ташкенту, UTC+5 без DST) ─────────────

const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** «YYYY-MM-DD» — настоящая календарная дата (2026-02-31 → false). */
export function isValidYmd(ymd: string): boolean {
  if (!YMD_RE.test(ymd)) return false;
  const t = Date.parse(`${ymd}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === ymd;
}

/** YYYY-MM-DD + n календарных дней. */
export function addDaysYmd(ymd: string, n: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/**
 * Самый поздний день брони: дата оформления + MAX_RESERVATION_DAYS (60) —
 * тот же предел, что и у срока при оформлении (resolveReservationDays):
 * продление не делает бронь «вечной».
 */
export function maxReservationExpiryYmd(createdAt: Date): string {
  return todayTashkentISO(
    new Date(createdAt.getTime() + MAX_RESERVATION_DAYS * DAY_MS),
  );
}

/** Новый срок: выбранный день, то же время суток по Ташкенту, что у текущего срока. */
export function expiresAtOnDay(current: Date, ymd: string): Date {
  const timeOfDay = (current.getTime() + TASHKENT_OFFSET_MS) % DAY_MS;
  return new Date(Date.parse(`${ymd}T00:00:00+05:00`) + timeOfDay);
}

/**
 * Поле «Продлить до» на /bron: min — следующий день после текущего срока,
 * max — предел 60 дней, по умолчанию — текущий срок + reservationDays
 * (не дальше max). null — продлевать уже некуда.
 */
export function extendDatePicker(
  r: { expiresAt: Date; createdAt: Date },
  reservationDays: number,
): { min: string; max: string; defaultValue: string } | null {
  const current = todayTashkentISO(r.expiresAt);
  const min = addDaysYmd(current, 1);
  const max = maxReservationExpiryYmd(r.createdAt);
  if (min > max) return null;
  const want = addDaysYmd(current, reservationDays);
  return { min, max, defaultValue: want > max ? max : want };
}

/** Partiya bo'yicha «hajm broni mumkinmi» qarori uchun oddiy kirish. */
export interface VolumeAvailability {
  /** computeFreeRemainder natijasi; null = shu o'lchov nazorati o'chgan (§3). */
  slabsFree: number | null;
  areaFreeM2: number | null;
  /**
   * W1-T1: faol hold'lar yig'indisi — BATCH_VOLUME bronlar + faol
   * BATCH_VOLUME obraztsy (shu partiya bo'yicha, volume-holds helperi).
   */
  reservedSlabs: number;
  reservedAreaM2: number;
}

export type VolumeReserveDecision =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * §1.6 invarianti: faol volume-bronlar yig'indisi ≤ erkin qoldiq.
 * So'ralgan miqdor (istalgan o'lchovda) «erkin − band» dan oshsa — rad.
 * slabsFree/areaFreeM2 = null → o'sha o'lchov nazorati o'chgan (§3) —
 * tekshirilmaydi, lekin kamida bitta miqdor ko'rsatilishi shart (DB CHECK).
 */
export function canReserveVolume(
  avail: VolumeAvailability,
  qtySlabs: number | null,
  qtyAreaM2: number | null,
  locale: Locale = "ru",
): VolumeReserveDecision {
  const t = T(locale);
  const ts = salesLabels[locale].sale;
  if (qtySlabs == null && qtyAreaM2 == null) {
    return { ok: false, reason: t.qtyRequired };
  }
  if (qtySlabs != null && (!Number.isInteger(qtySlabs) || qtySlabs < 1)) {
    return { ok: false, reason: t.slabsFrom1 };
  }
  if (qtyAreaM2 != null && (!Number.isFinite(qtyAreaM2) || qtyAreaM2 <= 0)) {
    return { ok: false, reason: t.areaGt0 };
  }
  // A1-b: верхний предел ДО записи брони — иначе qtySlabs/qtyAreaM2 переполнят
  // Int4 / Decimal(12,3). Обычный отказ валидации, а не 500 из БД.
  if (qtySlabs != null && qtySlabs > MAX_INT_FIELD) {
    return { ok: false, reason: ts.tooManySlabs };
  }
  if (qtyAreaM2 != null && qtyAreaM2 > MAX_DECIMAL_FIELD) {
    return { ok: false, reason: ts.tooLargeArea };
  }
  if (qtySlabs != null && avail.slabsFree != null) {
    const freeLeft = avail.slabsFree - avail.reservedSlabs;
    if (qtySlabs > freeLeft) {
      return {
        ok: false,
        reason: t.notEnoughSlabs(Math.max(freeLeft, 0), qtySlabs),
      };
    }
  }
  if (qtyAreaM2 != null && avail.areaFreeM2 != null) {
    const freeLeft = avail.areaFreeM2 - avail.reservedAreaM2;
    if (qtyAreaM2 > freeLeft) {
      return {
        ok: false,
        reason: t.notEnoughArea(Math.max(freeLeft, 0).toFixed(1), qtyAreaM2),
      };
    }
  }
  return { ok: true };
}

/**
 * A2: Σ активных volume-броней, ещё НЕ истёкших (expiresAt > now). Истёкшая
 * бронь фактически свободна — она не должна урезать свободный остаток при
 * расчёте новой брони (иначе «висит», пока кто-то не откроет /bron и не
 * запустит sweep). Чистая — тестируется без БД.
 */
export function sumActiveVolumeHolds(
  holds: readonly {
    qtySlabs: number | null;
    qtyAreaM2: number | null;
    expiresAt: Date;
  }[],
  now: Date,
): { reservedSlabs: number; reservedAreaM2: number } {
  // W1-T1: bitta formula — volume-holds.ts (obraztsysiz varianti).
  const h = computeBatchVolumeHolds({ reservations: holds, samples: [], now });
  return { reservedSlabs: h.totalSlabs, reservedAreaM2: h.totalAreaM2 };
}

/**
 * §2 o'tish №4/№5: bron ustida amal — faqat bron egasi (managerId) yoki OWNER.
 * STUB eslatmasi: to'liq rol-tekshiruv auth sprintida keladi; hozir shu qoida
 * server action'dagi stub-foydalanuvchi bilan ishlaydi.
 */
export function canManageReservation(
  actor: { id: string; role: string },
  reservation: { managerId: string },
): boolean {
  return actor.role === "OWNER" || actor.id === reservation.managerId;
}

/**
 * /bron ro'yxat filtri (TZ §4.4 «Владелец … видит все», §3 menejer o'z kesimi).
 * Home KPI bilan bir xil: canSeeAllReservations → hammasi; aks holda faqat
 * actorId ning bronlari. Actor yo'q bo'lsa — hech narsa (boshqa odamning
 * mijoz ismlarini sizdirmaslik).
 *
 * Natija Prisma `where` ga yoyiladi: `{ status: "ACTIVE", ...scope }`.
 */
export function reservationListScope(args: {
  canSeeAllReservations: boolean;
  actorId: string | null;
}): { managerId?: string } {
  if (args.canSeeAllReservations) return {};
  if (args.actorId) return { managerId: args.actorId };
  // Hech qachon «filtr yo'q = hammasi» ga tushmasin.
  return { managerId: "__no_actor__" };
}

// ─────────────────────────────── DB amallar ───────────────────────────────

export interface ReserveUnitInput {
  targetType: "SLAB" | "PIECE";
  unitId: string;
  customerName: string;
  customerContact?: string | null;
  /** ТЗ №19 B2 — клиент из справочника (имя/телефон уже подставлены вызывающим). */
  clientId?: string | null;
  /** null/undefined → AppConfig.reservationDays (default 3). */
  days?: number | null;
  managerId: string;
  locale?: Locale;
  /**
   * Вызывается В ТОЙ ЖЕ транзакции сразу после создания брони (например,
   * закрыть запрос партнёра со ссылкой на бронь). Бросит — бронь откатится.
   */
  onReserved?: ReservedHook;
}

/** Хук «бронь создана» — внутри транзакции брони. */
export type ReservedHook = (
  tx: Prisma.TransactionClient,
  result: { reservationId: string; expiresAt: Date },
) => Promise<void>;

export interface ReserveResult {
  reservationId: string;
  expiresAt: Date;
}

function requireCustomerName(customerName: string, locale: Locale = "ru"): string {
  const name = customerName.trim();
  if (!name) {
    throw new ReservationError("VALIDATION", T(locale).customerRequired, "customerName");
  }
  return name;
}

/**
 * Konkret plita/qoldiqni bron qilish (§2 o'tish №1, TZ §6.6).
 * BITTA tranzaksiya: shartli status-flip → Reservation ACTIVE → AuditLog.
 */
export async function reserveUnit(
  input: ReserveUnitInput,
): Promise<ReserveResult> {
  const t = T(input.locale);
  const customerName = requireCustomerName(input.customerName, input.locale);
  try {
    return await db.$transaction(async (tx) => {
      const cfg = await tx.appConfig.findUnique({
        where: { key: RESERVATION_DAYS_KEY },
        select: { value: true },
      });
      const days = resolveReservationDays(input.days ?? null, cfg?.value, input.locale);
      const expiresAt = computeExpiresAt(new Date(), days);

      // Shartli o'tish AVAILABLE → RESERVED (needsCheck=true blokda, §2 taqiq).
      const where = {
        id: input.unitId,
        status: "AVAILABLE" as const,
        needsCheck: false,
      };
      const flipped =
        input.targetType === "SLAB"
          ? await tx.slab.updateMany({ where, data: { status: "RESERVED" } })
          : await tx.piece.updateMany({ where, data: { status: "RESERVED" } });
      if (flipped.count === 0) {
        throw new ReservationError("UNIT_UNAVAILABLE", t.unitUnavailable);
      }

      const reservation = await tx.reservation.create({
        data: {
          targetType: input.targetType,
          slabId: input.targetType === "SLAB" ? input.unitId : null,
          pieceId: input.targetType === "PIECE" ? input.unitId : null,
          clientId: input.clientId?.trim() || null,
          managerId: input.managerId,
          customerName,
          customerContact: input.customerContact?.trim() || null,
          expiresAt,
          status: "ACTIVE",
        },
        select: { id: true },
      });

      await tx.auditLog.create({
        data: {
          userId: input.managerId,
          action: "RESERVE",
          entityType: input.targetType === "SLAB" ? "Slab" : "Piece",
          entityId: input.unitId,
          payload: {
            reservationId: reservation.id,
            targetType: input.targetType,
            customerName,
            customerContact: input.customerContact?.trim() || null,
            days,
            expiresAt: expiresAt.toISOString(),
          },
        },
      });

      await input.onReserved?.(tx, { reservationId: reservation.id, expiresAt });
      return { reservationId: reservation.id, expiresAt };
    });
  } catch (e) {
    // Poyga zaxirasi: partial unique (bitta birlikka bitta faol bron, TZ §7.5).
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new ReservationError("UNIT_UNAVAILABLE", t.unitUnavailable);
    }
    throw e;
  }
}

export interface ReserveBatchVolumeInput {
  batchId: string;
  /**
   * ТЗ №19 B2 — бронь из узора. У партии с узорами обязателен: бронь режет
   * «свободно» конкретного узора, не абстрактной партии.
   */
  batchPatternId?: string | null;
  /** ТЗ №19 B2 — клиент из справочника (ТЗ №11): бронь видна в его карточке. */
  clientId?: string | null;
  qtySlabs?: number | null;
  qtyAreaM2?: number | null;
  customerName: string;
  customerContact?: string | null;
  days?: number | null;
  managerId: string;
  locale?: Locale;
  /** Как у reserveUnit: в той же транзакции после создания брони. */
  onReserved?: ReservedHook;
}

/** Prisma Decimal | null → number | null. */
function toNum(d: { toString(): string } | null): number | null {
  return d === null ? null : Number(d.toString());
}

/**
 * B2B hajm broni (ADR-006 BATCH_VOLUME): partiya + ajratilganlar + faol
 * volume-bronlar bitta tranzaksiyada o'qiladi, erkin qoldiq HISOBLANADI
 * (ADR-005, inventory.computeFreeRemainder) va invariant tekshiriladi.
 * Volume uchun partial-unique zaxira yo'q — Serializable izolyatsiya
 * parallel ikki bron oversell qilmasligini kafolatlaydi.
 */
export async function reserveBatchVolume(
  input: ReserveBatchVolumeInput,
): Promise<ReserveResult> {
  const t = T(input.locale);
  const ts = salesLabels[input.locale ?? "ru"].sale;
  let customerName = requireCustomerName(input.customerName, input.locale);
  let customerContact = input.customerContact?.trim() || null;
  const qtySlabs = input.qtySlabs ?? null;
  let qtyAreaM2 = input.qtyAreaM2 ?? null;
  const batchPatternId = input.batchPatternId?.trim() || null;
  const clientId = input.clientId?.trim() || null;
  try {
    return await db.$transaction(
      async (tx) => {
        // S2-conc: замок на строку партии ПЕРВЫМ — сериализует объёмную бронь
        // с продажей/выделением/прямым боем, чтобы Σ активных volume-броней не
        // могла превысить свободный остаток из-за параллельного изменения
        // ДРУГОГО входа формулы §3. (Serializable оставлен как есть — замок и
        // изоляция дополняют друг друга; замок закрывает межоперационную гонку.)
        await lockBatchForUpdate(tx, input.batchId);
        const cfg = await tx.appConfig.findUnique({
          where: { key: RESERVATION_DAYS_KEY },
          select: { value: true },
        });
        const now = new Date();
        const days = resolveReservationDays(input.days ?? null, cfg?.value, input.locale);
        const expiresAt = computeExpiresAt(now, days);

        const batch = await tx.batch.findUnique({
          where: { id: input.batchId },
          include: {
            slabs: { select: { areaM2: true } },
            // §3: faqat to'g'ridan-to'g'ri boy (originSlabId IS NULL) formulada.
            pieces: {
              where: { originSlabId: null },
              select: { areaM2: true },
            },
            // A2: грузим все активные брони с expiresAt; истёкшие отсекаем ниже
            // чистым computeBatchVolumeHolds (не режут остаток до sweep).
            reservations: {
              where: { status: "ACTIVE", targetType: "BATCH_VOLUME" },
              select: { qtySlabs: true, qtyAreaM2: true, expiresAt: true },
            },
            // W1-T1: активные BATCH_VOLUME-образцы держат объём как брони
            // (та же формула, что и в issueSample / охране продажи).
            samples: {
              where: { status: "ACTIVE", targetType: "BATCH_VOLUME" },
              select: { qtySlabs: true, qtyAreaM2: true },
            },
          },
        });
        if (!batch) {
          throw new ReservationError("NOT_FOUND", ts.batchNotFound);
        }
        if (batch.needsCheck) {
          throw new ReservationError(
            "UNIT_UNAVAILABLE",
            t.batchNeedsCheck,
          );
        }

        const free = computeFreeRemainder(
          {
            slabsTotal: batch.slabsTotal,
            areaTotalM2: toNum(batch.areaTotalM2),
            slabsAdjusted: batch.slabsAdjusted,
            areaAdjustedM2: Number(batch.areaAdjustedM2),
            slabsSoldDirect: batch.slabsSoldDirect,
            areaSoldDirectM2: Number(batch.areaSoldDirectM2),
          },
          batch.slabs.map((s) => ({ areaM2: toNum(s.areaM2) })),
          batch.pieces.map((p) => ({ areaM2: toNum(p.areaM2) })),
        );
        // W1-T1: yagona hold-formula (bronlar + obraztsy) — volume-holds.ts.
        const holds = computeBatchVolumeHolds({
          reservations: batch.reservations.map((r) => ({
            qtySlabs: r.qtySlabs,
            qtyAreaM2: toNum(r.qtyAreaM2),
            expiresAt: r.expiresAt,
          })),
          samples: batch.samples.map((s) => ({
            qtySlabs: s.qtySlabs,
            qtyAreaM2: toNum(s.qtyAreaM2),
          })),
          now,
        });

        const decision = canReserveVolume(
          {
            slabsFree: free.slabsFree,
            areaFreeM2: free.areaFreeM2,
            reservedSlabs: holds.totalSlabs,
            reservedAreaM2: holds.totalAreaM2,
          },
          qtySlabs,
          qtyAreaM2,
          input.locale,
        );
        if (!decision.ok) {
          throw new ReservationError("VOLUME_EXCEEDED", decision.reason);
        }

        // ТЗ №19 B2 — смешанная партия бронируется ТОЛЬКО узором; «Сколько
        // плит» обязательно, площадь — по формату узора (как в продаже).
        const patterns = await tx.batchPattern.count({ where: { batchId: batch.id } });
        if (patterns > 0 && !batchPatternId) {
          throw new ReservationError(
            "VALIDATION",
            t.pickPattern,
          );
        }
        if (batchPatternId) {
          const ps = (await loadPatternStock(tx, [batch.id], now)).get(batchPatternId);
          if (!ps) throw new ReservationError("NOT_FOUND", t.patternNotFound);
          if (qtySlabs === null && batch.slabsTotal !== null) {
            throw new ReservationError("VALIDATION", t.slabsHowMany);
          }
          if (qtySlabs !== null && qtyAreaM2 === null) {
            qtyAreaM2 = areaForSlabs(ps, qtySlabs, ps.areaFreeM2);
          }
          const err = checkPatternAvailable(ps, qtySlabs, qtyAreaM2, undefined, input.locale);
          if (err) throw new ReservationError("VOLUME_EXCEEDED", err);
        }
        if (clientId) {
          const client = await tx.client.findUnique({
            where: { id: clientId },
            select: { name: true, phone: true },
          });
          if (!client) throw new ReservationError("NOT_FOUND", t.clientNotFound);
          customerName = client.name;
          customerContact = client.phone;
        }

        const reservation = await tx.reservation.create({
          data: {
            targetType: "BATCH_VOLUME",
            batchId: batch.id,
            batchPatternId,
            clientId,
            qtySlabs,
            qtyAreaM2: qtyAreaM2 === null ? null : qtyAreaM2.toFixed(3),
            managerId: input.managerId,
            customerName,
            customerContact,
            expiresAt,
            status: "ACTIVE",
          },
          select: { id: true },
        });

        await tx.auditLog.create({
          data: {
            userId: input.managerId,
            action: "RESERVE",
            entityType: "Batch",
            entityId: batch.id,
            payload: {
              reservationId: reservation.id,
              targetType: "BATCH_VOLUME",
              batchPatternId,
              clientId,
              qtySlabs,
              qtyAreaM2,
              customerName,
              customerContact,
              days,
              expiresAt: expiresAt.toISOString(),
            },
          },
        });

        await input.onReserved?.(tx, { reservationId: reservation.id, expiresAt });
        return { reservationId: reservation.id, expiresAt };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034") {
      throw new ReservationError(
        "CONFLICT",
        t.txConflict,
      );
    }
    throw e;
  }
}

/**
 * Bronni qo'lda bekor qilish (§2 o'tish №5): faqat bron egasi yoki OWNER.
 * BITTA tranzaksiya: bron ACTIVE→CANCELLED + resolvedAt, birlik shartli
 * RESERVED→AVAILABLE, AuditLog(RESERVE_CANCEL). BATCH_VOLUME hech qanday
 * birlik statusiga tegmaydi.
 */
export async function cancelReservation(
  id: string,
  byUserId: string,
  locale: Locale = "ru",
): Promise<void> {
  const t = T(locale);
  await db.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({
      where: { id },
      select: {
        id: true,
        targetType: true,
        slabId: true,
        pieceId: true,
        batchId: true,
        managerId: true,
        customerName: true,
      },
    });
    if (!reservation) {
      throw new ReservationError("NOT_FOUND", t.notFound);
    }

    // STUB (auth — keyingi sprint): amaldagi foydalanuvchi id bo'yicha olinadi,
    // qoidaning o'zi (egasi yoki OWNER) allaqachon amalda.
    const actor = await tx.user.findUnique({
      where: { id: byUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!actor || !actor.isActive) {
      throw new ReservationError("FORBIDDEN", t.userNotFound);
    }
    if (!canManageReservation(actor, reservation)) {
      throw new ReservationError(
        "FORBIDDEN",
        t.cancelForbidden,
      );
    }

    const resolved = await tx.reservation.updateMany({
      where: { id, status: "ACTIVE" },
      data: { status: "CANCELLED", resolvedAt: new Date() },
    });
    if (resolved.count === 0) {
      throw new ReservationError(
        "NOT_ACTIVE",
        t.notActive,
      );
    }

    // Birlikni qaytarish — shartli (§2 oxiri). BATCH_VOLUME: birlik yo'q.
    let unitReverted: boolean | null = null;
    const revertWhere = { status: "RESERVED" as const };
    if (reservation.targetType === "SLAB" && reservation.slabId) {
      const r = await tx.slab.updateMany({
        where: { id: reservation.slabId, ...revertWhere },
        data: { status: "AVAILABLE" },
      });
      unitReverted = r.count === 1;
    } else if (reservation.targetType === "PIECE" && reservation.pieceId) {
      const r = await tx.piece.updateMany({
        where: { id: reservation.pieceId, ...revertWhere },
        data: { status: "AVAILABLE" },
      });
      unitReverted = r.count === 1;
    }

    await tx.auditLog.create({
      data: {
        userId: byUserId,
        action: "RESERVE_CANCEL",
        entityType:
          reservation.targetType === "SLAB"
            ? "Slab"
            : reservation.targetType === "PIECE"
              ? "Piece"
              : "Batch",
        entityId:
          reservation.slabId ?? reservation.pieceId ?? reservation.batchId ?? "",
        payload: {
          reservationId: reservation.id,
          targetType: reservation.targetType,
          customerName: reservation.customerName,
          unitReverted,
        },
      },
    });
  });
}

/**
 * Продление брони: тот же круг лиц, что у снятия (её менеджер или OWNER).
 * Новый день `newDate` (YYYY-MM-DD) — позже текущего срока и не дальше
 * 60 дней с оформления; время суток срока сохраняется. Истёкшую или
 * закрытую бронь продлить нельзя. Запись — условный UPDATE (статус ACTIVE,
 * срок прежний и ещё не наступил), поэтому гонка с sweep'ом или вторым
 * продлением не пишет ничего. remindedExpiresAt сбрасывается — напоминание
 * в Telegram придёт уже о новом сроке. AuditLog(RESERVE_EXTEND) в той же
 * транзакции.
 */
export async function extendReservation(args: {
  id: string;
  byUserId: string;
  newDate: string;
  locale?: Locale;
  now?: Date;
}): Promise<{ expiresAt: Date }> {
  const t = T(args.locale);
  return db.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({
      where: { id: args.id },
      select: {
        id: true,
        targetType: true,
        slabId: true,
        pieceId: true,
        batchId: true,
        managerId: true,
        customerName: true,
        status: true,
        expiresAt: true,
        createdAt: true,
      },
    });
    if (!reservation) {
      throw new ReservationError("NOT_FOUND", t.notFound);
    }

    const actor = await tx.user.findUnique({
      where: { id: args.byUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!actor || !actor.isActive) {
      throw new ReservationError("FORBIDDEN", t.userNotFound);
    }
    if (!canManageReservation(actor, reservation)) {
      throw new ReservationError("FORBIDDEN", t.extendForbidden);
    }

    const now = args.now ?? new Date();
    if (reservation.status !== "ACTIVE" || reservation.expiresAt <= now) {
      throw new ReservationError("NOT_ACTIVE", t.extendNotActive);
    }

    const ymd = args.newDate.trim();
    if (!isValidYmd(ymd)) {
      throw new ReservationError("VALIDATION", t.extendBadDate);
    }
    const expiresAt = expiresAtOnDay(reservation.expiresAt, ymd);
    if (expiresAt <= reservation.expiresAt || expiresAt <= now) {
      throw new ReservationError(
        "VALIDATION",
        t.extendNotLater(formatTashkentDate(reservation.expiresAt)),
      );
    }
    const maxYmd = maxReservationExpiryYmd(reservation.createdAt);
    if (ymd > maxYmd) {
      throw new ReservationError(
        "VALIDATION",
        t.extendTooFar(maxYmd.split("-").reverse().join("."), MAX_RESERVATION_DAYS),
      );
    }

    const updated = await tx.reservation.updateMany({
      where: {
        id: reservation.id,
        status: "ACTIVE",
        expiresAt: { equals: reservation.expiresAt, gt: now },
      },
      data: { expiresAt, remindedExpiresAt: null },
    });
    if (updated.count === 0) {
      throw new ReservationError("NOT_ACTIVE", t.extendNotActive);
    }

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: "RESERVE_EXTEND",
        entityType:
          reservation.targetType === "SLAB"
            ? "Slab"
            : reservation.targetType === "PIECE"
              ? "Piece"
              : "Batch",
        entityId:
          reservation.slabId ?? reservation.pieceId ?? reservation.batchId ?? "",
        payload: {
          reservationId: reservation.id,
          targetType: reservation.targetType,
          customerName: reservation.customerName,
          previousExpiresAt: reservation.expiresAt.toISOString(),
          expiresAt: expiresAt.toISOString(),
        },
      },
    });

    return { expiresAt };
  });
}

/**
 * Muddati o'tgan bronlarni yopish (ADR-003, §1.6 «lazy tekshiruv»).
 * /bron sahifasi render boshida chaqiriladi (kelajakda cron ham shu funksiyani
 * ishlatadi). Har bron ALOHIDA tranzaksiyada — bitta buzuq yozuv qolganlarini
 * to'xtatmaydi; shartli UPDATE parallel ishga tushgan ikkinchi sweep bilan
 * to'qnashmaydi. AuditLog.userId = null — tizim amali (§1.10).
 * @returns nechta bron EXPIRED qilindi.
 */
export async function expireOverdueReservations(): Promise<number> {
  const overdue = await db.reservation.findMany({
    where: { status: "ACTIVE", expiresAt: { lt: new Date() } },
    select: {
      id: true,
      targetType: true,
      slabId: true,
      pieceId: true,
      batchId: true,
      customerName: true,
      expiresAt: true,
    },
  });

  let expired = 0;
  for (const r of overdue) {
    const done = await db.$transaction(async (tx) => {
      const resolved = await tx.reservation.updateMany({
        where: { id: r.id, status: "ACTIVE" },
        data: { status: "EXPIRED", resolvedAt: new Date() },
      });
      if (resolved.count === 0) return false; // parallel sweep yopib bo'lgan

      let unitReverted: boolean | null = null;
      if (r.targetType === "SLAB" && r.slabId) {
        const u = await tx.slab.updateMany({
          where: { id: r.slabId, status: "RESERVED" },
          data: { status: "AVAILABLE" },
        });
        unitReverted = u.count === 1;
      } else if (r.targetType === "PIECE" && r.pieceId) {
        const u = await tx.piece.updateMany({
          where: { id: r.pieceId, status: "RESERVED" },
          data: { status: "AVAILABLE" },
        });
        unitReverted = u.count === 1;
      }

      await tx.auditLog.create({
        data: {
          userId: null, // avtomatik amal — bajaruvchi yo'q (§1.10)
          action: "RESERVE_EXPIRE",
          entityType:
            r.targetType === "SLAB"
              ? "Slab"
              : r.targetType === "PIECE"
                ? "Piece"
                : "Batch",
          entityId: r.slabId ?? r.pieceId ?? r.batchId ?? "",
          payload: {
            reservationId: r.id,
            targetType: r.targetType,
            customerName: r.customerName,
            expiresAt: r.expiresAt.toISOString(),
            unitReverted,
          },
        },
      });
      return true;
    });
    if (done) expired += 1;
  }
  return expired;
}

// ───────────── §7 «похожие варианты» (bron rad etilganda) ─────────────
// TZ §7: «Один камень нужен двум клиентам → … Второму система предлагает
// похожие варианты.» Bron baribir FAIL qiladi — bu faqat ma'lumot.
//
// «Похожие» = /poisk bilan bir xil domen:
//   • bir xil stoneTypeId (aniq vid, matn qidiruvidan qattiqroq);
//   • gabarit: CUTTING_MARGIN_CM (2 cm; legacy alias CUTTING_MARGIN_MM) + 90°
//     burish — poisk-search.piecesWhere / inventory.pieceFitsRequest bilan bir xil.

/** UI/query cap — cheksiz findMany taqiqlangan. */
export const MAX_RESERVATION_ALTERNATIVES = 5;


/**
 * So'ralgan L×W dan poisk needMax/needMin (margin qo'shilgan).
 * O'lcham yo'q yoki yaroqsiz → null (faqat stoneType bo'yicha qidiriladi).
 */
export function gabaritNeedFromDims(
  lengthMm: number | null | undefined,
  widthMm: number | null | undefined,
  marginMm: number = CUTTING_MARGIN_MM,
): { needMax: number; needMin: number } | null {
  if (
    lengthMm == null ||
    widthMm == null ||
    !Number.isFinite(lengthMm) ||
    !Number.isFinite(widthMm) ||
    lengthMm <= 0 ||
    widthMm <= 0
  ) {
    return null;
  }
  return {
    needMax: Math.max(lengthMm, widthMm) + marginMm,
    needMin: Math.min(lengthMm, widthMm) + marginMm,
  };
}

/**
 * AVAILABLE piece where — /poisk piecesWhere gabarit OR-i bilan bir xil,
 * lekin material filtri matn emas, aniq stoneTypeId (failed unit vid).
 */
export function similarAvailablePiecesWhere(
  stoneTypeId: string,
  excludeId: string,
  need: { needMax: number; needMin: number } | null,
): Prisma.PieceWhereInput {
  const base: Prisma.PieceWhereInput = {
    status: "AVAILABLE",
    needsCheck: false,
    stoneTypeId,
    id: { not: excludeId },
  };
  if (!need) return base;
  // piecesWhere (poisk-search.ts:50-53) bilan bir xil 90° ekvivalenti.
  return {
    ...base,
    OR: [
      {
        boundingLengthMm: { gte: need.needMax },
        boundingWidthMm: { gte: need.needMin },
      },
      {
        boundingLengthMm: { gte: need.needMin },
        boundingWidthMm: { gte: need.needMax },
      },
    ],
  };
}

/** DB qatori (to'liq) — rol redaksiyasidan OLDIN. */
export type ReservationAlternativeRaw = {
  target: string; // "SLAB:id" | "PIECE:id" | "BATCH:id"
  kind: "SLAB" | "PIECE" | "BATCH";
  stoneTypeName: string;
  kindRu: string;
  detail: string | null;
  /** «Блок X, ор. Y» — aniq lokatsiya. */
  place: string | null;
  /** Partiya erkin hajmi matni. */
  freeText: string | null;
};

/** UI uchun — canSeeExactRemainder=false da lokatsiya/aniq sonlar yo'q. */
export type ReservationAlternative = {
  target: string;
  kind: "SLAB" | "PIECE" | "BATCH";
  stoneTypeName: string;
  kindRu: string;
  detail: string | null;
  place: string | null;
  freeText: string | null;
  /** Past ko'rinish: faqat «В наличии» (poisk PARTNER uslubi). */
  inStockLabel: string | null;
};

/**
 * §3 / §4.6 / poisk aa1b517: aniq qoldiq va lokatsiya faqat canSeeExactRemainder.
 * Gabarit (detail) — o'lcham, ombor sirri emas; saqlanadi.
 */
export function presentReservationAlternative(
  raw: ReservationAlternativeRaw,
  canSeeExactRemainder: boolean,
  locale: Locale = "ru",
): ReservationAlternative {
  if (canSeeExactRemainder) {
    return {
      target: raw.target,
      kind: raw.kind,
      stoneTypeName: raw.stoneTypeName,
      kindRu: raw.kindRu,
      detail: raw.detail,
      place: raw.place,
      freeText: raw.freeText,
      inStockLabel: null,
    };
  }
  return {
    target: raw.target,
    kind: raw.kind,
    stoneTypeName: raw.stoneTypeName,
    kindRu: raw.kindRu,
    detail: raw.detail,
    place: null,
    freeText: null,
    inStockLabel: salesLabels[locale].inStock,
  };
}

export function presentReservationAlternatives(
  raws: ReservationAlternativeRaw[],
  canSeeExactRemainder: boolean,
  locale: Locale = "ru",
): ReservationAlternative[] {
  return raws.map((r) => presentReservationAlternative(r, canSeeExactRemainder, locale));
}

/**
 * Сколько свободных плит вида читаем, чтобы выбрать первые по НОМЕРУ: ORDER BY
 * label в БД строковый («№1, №10, №2»), естественный порядок считаем в памяти.
 */
const ALT_SLAB_SCAN = 500;

type AltSlabRow = {
  id: string;
  label: string;
  code?: string | null;
  lengthMm: number | null;
  widthMm: number | null;
  block: string;
  landmark: string;
  stoneType: { name: string };
};

/** Первые `take` плит в естественном порядке номеров («№2» раньше «№10»). */
export function naturalSlabs<T extends { id: string; label: string }>(rows: readonly T[], take: number): T[] {
  return [...rows]
    .sort((a, b) => compareNatural(a.label, b.label) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, Math.max(0, take));
}

/**
 * Плита как «похожий вариант»: имя — тем же slabName, что в бронях и долгах
 * («Плита №3 · 276×148 см · ONX-…»), чтобы её отличили от соседней.
 */
function slabAlternative(s: AltSlabRow, locale: Locale | undefined): ReservationAlternativeRaw {
  return {
    target: `SLAB:${s.id}`,
    kind: "SLAB",
    stoneTypeName: s.stoneType.name,
    kindRu: slabName(s, locale ?? "ru"),
    // Размер уже в имени плиты.
    detail: null,
    place: formatLocation(s.block, s.landmark, locale),
    freeText: null,
  };
}

type AltDb = {
  slab: {
    findUnique: (args: unknown) => Promise<{
      id: string;
      lengthMm: number | null;
      widthMm: number | null;
      stoneTypeId: string;
      stoneType: { name: string };
    } | null>;
    findMany: (args: unknown) => Promise<AltSlabRow[]>;
  };
  piece: {
    findUnique: (args: unknown) => Promise<{
      id: string;
      boundingLengthMm: number;
      boundingWidthMm: number;
      stoneTypeId: string;
      stoneType: { name: string };
    } | null>;
    findMany: (args: unknown) => Promise<
      Array<{
        id: string;
        kind: string;
        boundingLengthMm: number;
        boundingWidthMm: number;
        block: string;
        landmark: string;
        stoneType: { name: string };
      }>
    >;
  };
  batch: {
    findUnique: (args: unknown) => Promise<{
      id: string;
      stoneTypeId: string;
      stoneType: { name: string };
    } | null>;
  };
};

/**
 * Bron muvaffaqiyatsiz (UNIT_UNAVAILABLE / VOLUME_EXCEEDED) bo'lganda
 * o'xshash AVAILABLE variantlar. Hech narsani rezerv qilmaydi.
 */
export async function findReservationAlternatives(
  args: {
    targetType: "SLAB" | "PIECE" | "BATCH";
    unitId: string;
    canSeeExactRemainder: boolean;
    limit?: number;
    locale?: Locale;
  },
  deps: { db: AltDb } = { db: db as unknown as AltDb },
): Promise<ReservationAlternative[]> {
  const limit = Math.min(
    Math.max(1, args.limit ?? MAX_RESERVATION_ALTERNATIVES),
    MAX_RESERVATION_ALTERNATIVES,
  );
  const raws: ReservationAlternativeRaw[] = [];
  const L = salesLabels[args.locale ?? "ru"];

  if (args.targetType === "SLAB") {
    const failed = await deps.db.slab.findUnique({
      where: { id: args.unitId },
      select: {
        id: true,
        lengthMm: true,
        widthMm: true,
        stoneTypeId: true,
        stoneType: { select: { name: true } },
      },
    });
    if (!failed) return [];

    const need = gabaritNeedFromDims(failed.lengthMm, failed.widthMm);

    // 1) Boshqa AVAILABLE plitalar (shu vid).
    const slabs = await deps.db.slab.findMany({
      where: {
        status: "AVAILABLE",
        needsCheck: false,
        stoneTypeId: failed.stoneTypeId,
        id: { not: failed.id },
      },
      orderBy: { label: "asc" },
      take: ALT_SLAB_SCAN,
      select: {
        id: true,
        label: true,
        code: true,
        lengthMm: true,
        widthMm: true,
        block: true,
        landmark: true,
        stoneType: { select: { name: true } },
      },
    });
    for (const s of naturalSlabs(slabs, limit)) {
      raws.push(slabAlternative(s, args.locale));
    }

    // 2) Joy bo'sh qolsa — mos boy/qoldiq (poisk gabarit).
    const rest = limit - raws.length;
    if (rest > 0) {
      const pieces = await deps.db.piece.findMany({
        where: similarAvailablePiecesWhere(failed.stoneTypeId, failed.id, need),
        orderBy: { boundingAreaMm2: "asc" },
        take: rest,
        select: {
          id: true,
          kind: true,
          boundingLengthMm: true,
          boundingWidthMm: true,
          block: true,
          landmark: true,
          stoneType: { select: { name: true } },
        },
      });
      for (const p of pieces) {
        raws.push({
          target: `PIECE:${p.id}`,
          kind: "PIECE",
          stoneTypeName: p.stoneType.name,
          kindRu: L.pieceKind[p.kind] ?? p.kind,
          detail: L.dims(p.boundingLengthMm, p.boundingWidthMm),
          place: formatLocation(p.block, p.landmark, args.locale),
          freeText: null,
        });
      }
    }
  } else if (args.targetType === "PIECE") {
    const failed = await deps.db.piece.findUnique({
      where: { id: args.unitId },
      select: {
        id: true,
        boundingLengthMm: true,
        boundingWidthMm: true,
        stoneTypeId: true,
        stoneType: { select: { name: true } },
      },
    });
    if (!failed) return [];

    const need = gabaritNeedFromDims(
      failed.boundingLengthMm,
      failed.boundingWidthMm,
    );

    // Avval o'xshash gabaritli boy/qoldiq (poisk «предложить первыми»).
    const pieces = await deps.db.piece.findMany({
      where: similarAvailablePiecesWhere(failed.stoneTypeId, failed.id, need),
      orderBy: { boundingAreaMm2: "asc" },
      take: limit,
      select: {
        id: true,
        kind: true,
        boundingLengthMm: true,
        boundingWidthMm: true,
        block: true,
        landmark: true,
        stoneType: { select: { name: true } },
      },
    });
    for (const p of pieces) {
      raws.push({
        target: `PIECE:${p.id}`,
        kind: "PIECE",
        stoneTypeName: p.stoneType.name,
        kindRu: L.pieceKind[p.kind] ?? p.kind,
        detail: L.dims(p.boundingLengthMm, p.boundingWidthMm),
        place: formatLocation(p.block, p.landmark, args.locale),
        freeText: null,
      });
    }

    const rest = limit - raws.length;
    if (rest > 0) {
      const slabs = await deps.db.slab.findMany({
        where: {
          status: "AVAILABLE",
          needsCheck: false,
          stoneTypeId: failed.stoneTypeId,
        },
        orderBy: { label: "asc" },
        take: ALT_SLAB_SCAN,
        select: {
          id: true,
          label: true,
          code: true,
          lengthMm: true,
          widthMm: true,
          block: true,
          landmark: true,
          stoneType: { select: { name: true } },
        },
      });
      for (const s of naturalSlabs(slabs, rest)) {
        raws.push(slabAlternative(s, args.locale));
      }
    }
  } else {
    // BATCH volume yetmadi / partiya yopiq: shu vidning AVAILABLE plita/qoldiqlari
    // (aniq erkin m² hisobi bu yerda qayta ixtiro qilinmaydi — formadagi
    // getBatchRemainders yo‘li; taklif — konkret birliklar, bound take).
    const failed = await deps.db.batch.findUnique({
      where: { id: args.unitId },
      select: {
        id: true,
        stoneTypeId: true,
        stoneType: { select: { name: true } },
      },
    });
    if (!failed) return [];

    const slabs = await deps.db.slab.findMany({
      where: {
        status: "AVAILABLE",
        needsCheck: false,
        stoneTypeId: failed.stoneTypeId,
      },
      orderBy: { label: "asc" },
      take: ALT_SLAB_SCAN,
      select: {
        id: true,
        label: true,
        code: true,
        lengthMm: true,
        widthMm: true,
        block: true,
        landmark: true,
        stoneType: { select: { name: true } },
      },
    });
    for (const s of naturalSlabs(slabs, limit)) {
      raws.push(slabAlternative(s, args.locale));
    }

    const rest = limit - raws.length;
    if (rest > 0) {
      const pieces = await deps.db.piece.findMany({
        where: similarAvailablePiecesWhere(failed.stoneTypeId, failed.id, null),
        orderBy: { boundingAreaMm2: "asc" },
        take: rest,
        select: {
          id: true,
          kind: true,
          boundingLengthMm: true,
          boundingWidthMm: true,
          block: true,
          landmark: true,
          stoneType: { select: { name: true } },
        },
      });
      for (const p of pieces) {
        raws.push({
          target: `PIECE:${p.id}`,
          kind: "PIECE",
          stoneTypeName: p.stoneType.name,
          kindRu: L.pieceKind[p.kind] ?? p.kind,
          detail: L.dims(p.boundingLengthMm, p.boundingWidthMm),
          place: formatLocation(p.block, p.landmark, args.locale),
          freeText: null,
        });
      }
    }
  }

  return presentReservationAlternatives(
    raws.slice(0, limit),
    args.canSeeExactRemainder,
    args.locale,
  );
}

