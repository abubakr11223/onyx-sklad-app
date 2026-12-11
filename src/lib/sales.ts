// Onyx — продажа и списание (S2-B). Нормативная база: TZ §5.4, §6.1 (шаг 8),
// §6.2, §7.1, §7.5, §7.6; docs/data-model.md §2 (переходы 2 и 4, запреты,
// условный UPDATE), §3 (свободный остаток + охранные правила); ADR-005/006.
//
// Модуль вызывается и из server actions, и из будущего Telegram-бота —
// поэтому здесь нет ничего Next-специфичного. Чистые функции решений
// (decideUnitSale, checkVolumeSaleGuard, computeWholeBatchSale) вынесены
// отдельно и тестируются без БД (src/tests/sales.test.ts).

import { db } from "./db";
import { capabilitiesForUser } from "./permissions";
import { computeFreeRemainder, type FreeRemainder } from "./inventory";
import { lockBatchForUpdate } from "./batch-lock";
import { MAX_DECIMAL_FIELD, MAX_INT_FIELD } from "./validators/intake";
import { MAX_DECIMAL_14_2 } from "./decimal";
import {
  cancelDebtForReturnedSale,
  DebtLogicError,
} from "./debts";
import {
  cancelOpenShipmentForSale,
  createSaleShipment,
  type ShipmentPlanInput,
} from "./shipments";
import {
  cancelOpenShowroomShipmentForUnit,
  closeOpenShowroomPlacement,
} from "./showroom";
import type { Currency, PaymentMethod, Prisma } from "@prisma/client";
import { formatLocation } from "@/lib/locations";
import type { Locale } from "./i18n/locale";
import salesLabels from "@/i18n/sales-labels";
import {
  checkSalePayments,
  debtRemainingCents,
  netPaidCents,
  PaymentError,
  recordRefundInTx,
  settleSaleInTx,
  summaryMethod,
  type PaymentRowInput,
  type PayMethod,
} from "./payments";
import {
  allocateFromLocations,
  allocationLocationText,
  areaForSlabs,
  checkPatternAvailable,
  formatLocationsShort,
  loadPatternStock,
  patternsOfBatch,
  physicalBatchFree,
  takeFromLocationsInTx,
  type LocationAllocation,
  type PatternStock,
  type StockLocation,
} from "./pattern-stock";
import {
  computeBatchVolumeHolds,
  formatHoldQty,
  type BatchVolumeHolds,
} from "@/lib/volume-holds";
import {
  decideReturnAccess,
  ReturnLogicError,
  returnVolumeInTx,
  type ReturnDestination,
} from "./sale-returns";

// ───────────────────────── Типизированные ошибки ─────────────────────────

export type SaleErrorCode =
  | "NOT_FOUND" // объект/пользователь не найден
  | "FORBIDDEN_ROLE" // продаёт не OWNER/MANAGER (матрица ролей, data-model §1.7)
  | "NEEDS_CHECK" // TZ §7.4: «проверить» блокирует продажу
  | "ALREADY_SOLD" // TZ §7.1: условный UPDATE дал 0 строк / статус SOLD
  | "RESERVED_BY_OTHER" // data-model §2, запрет: бронь другого менеджера
  | "INVALID_STATUS" // BROKEN_OFFCUT / RETURNED — продавать нельзя
  | "INVALID_INPUT" // пустой клиент, некорректные количества/цена
  | "INSUFFICIENT_REMAINDER" // §3: остатка не хватает (с учётом чужих volume-броней)
  | "CONFLICT" // параллельное изменение — оптимистическая проверка не прошла
  | "ALREADY_RETURNED" // TZ §4.3: возврат уже оформлен (идемпотентность)
  | "CANNOT_RETURN" // TZ §4.3: единица не в статусе «продан» — реверс невозможен
  | "NOT_RETURNED"; // TZ §4.3: подтверждать «в наличии» можно только из «возврата»

/** Язык сообщений об ошибках (по умолчанию русский). */
const T = (locale: Locale | null | undefined) => salesLabels[locale ?? "ru"].sale;

export interface SaleError {
  code: SaleErrorCode;
  /** Русское сообщение для UI (TZ §8: язык интерфейса — русский). */
  message: string;
}

export type SaleFail = { ok: false; error: SaleError };

/** Ошибка внутри $transaction — откатывает её и превращается в SaleFail. */
class SaleLogicError extends Error {
  constructor(public readonly saleError: SaleError) {
    super(saleError.message);
  }
}

function fail(code: SaleErrorCode, message: string): SaleFail {
  return { ok: false, error: { code, message } };
}

// ───────────────────── Чистые решения (без БД) ─────────────────────

export type ActorRole =
  | "OWNER"
  | "MANAGER"
  | "WAREHOUSE"
  | "WAREHOUSE_LEAD"
  | "PARTNER";
export type SellableUnitStatus =
  | "AVAILABLE"
  | "RESERVED"
  | "SOLD"
  | "BROKEN_OFFCUT"
  | "RETURNED"
  | "SAMPLE"
  | "SHOWROOM"
  | "SPLIT"
  | "WRITTEN_OFF";

export interface UnitSaleDecisionInput {
  unitStatus: SellableUnitStatus;
  needsCheck: boolean;
  /**
   * managerId ЭФФЕКТИВНОЙ (ACTIVE и ещё НЕ истёкшей) брони на единицу;
   * null = эффективной брони нет (A2: истёкшая бронь сюда не попадает).
   */
  activeReservationManagerId: string | null;
  /**
   * A2: на единице есть ACTIVE-бронь, но она ИСТЕКЛА (sweep ещё не прошёл).
   * Истёкшая бронь фактически свободна и не должна блокировать продажу.
   */
  expiredReservationPresent?: boolean;
  actingManagerId: string;
  actingRole: ActorRole;
  /**
   * T-14 — эффективное право canSell актёра (настраиваемая роль). Не передано
   * — решает базовая роль (roleCanSell), как до T-14.
   */
  canSell?: boolean;
  /** Язык сообщения об отказе (по умолчанию русский). */
  locale?: Locale;
}

export type UnitSaleDecision =
  | {
      ok: true;
      /** Ожидаемый статус для условного UPDATE (data-model §2). */
      expectedStatus: "AVAILABLE" | "RESERVED" | "SHOWROOM";
      /** true → бронь переводится в COMPLETED той же транзакцией (переход №4). */
      viaReservation: boolean;
    }
  | SaleFail;

/** Матрица ролей (data-model §1.7): продажа — только OWNER и MANAGER. */
export function roleCanSell(role: ActorRole): boolean {
  return role === "OWNER" || role === "MANAGER";
}

/**
 * Можно ли продать единицу (Slab/Piece) — data-model §2:
 * переход №2 (AVAILABLE → SOLD), №4 (RESERVED → SOLD только владельцем брони
 * или Owner), запреты (needsCheck, BROKEN_OFFCUT терминален, SOLD повторно,
 * RETURNED — только через проверку).
 */
export function decideUnitSale(input: UnitSaleDecisionInput): UnitSaleDecision {
  const t = T(input.locale);
  if (!(input.canSell ?? roleCanSell(input.actingRole))) {
    return fail("FORBIDDEN_ROLE", t.forbiddenRole);
  }
  if (input.needsCheck) {
    return fail(
      "NEEDS_CHECK",
      t.needsCheck,
    );
  }
  switch (input.unitStatus) {
    case "AVAILABLE":
      return { ok: true, expectedStatus: "AVAILABLE", viaReservation: false };
    case "RESERVED": {
      if (input.activeReservationManagerId === null) {
        // A2: единственная бронь на единице ИСТЕКЛА → она фактически свободна,
        // продажу не блокирует. Единица в БД ещё RESERVED (sweep не прошёл),
        // поэтому условный UPDATE ждёт RESERVED; брони к погашению нет.
        if (input.expiredReservationPresent) {
          return { ok: true, expectedStatus: "RESERVED", viaReservation: false };
        }
        // Статус RESERVED, а активной брони нет — состояние меняется параллельно
        // (снятие брони). Пусть пользователь обновит данные.
        return fail("CONFLICT", t.reservationChanged);
      }
      const isOwnerOverride = input.actingRole === "OWNER";
      const isReservationOwner =
        input.activeReservationManagerId === input.actingManagerId;
      if (!isOwnerOverride && !isReservationOwner) {
        return fail(
          "RESERVED_BY_OTHER",
          t.reservedByOther,
        );
      }
      return { ok: true, expectedStatus: "RESERVED", viaReservation: true };
    }
    case "SOLD":
      return fail("ALREADY_SOLD", t.alreadySold);
    case "BROKEN_OFFCUT":
      return fail(
        "INVALID_STATUS",
        t.brokenOffcut,
      );
    case "RETURNED":
      return fail(
        "INVALID_STATUS",
        t.returnedStatus,
      );
    case "SAMPLE":
      return fail(
        "INVALID_STATUS",
        t.sampleStatus,
      );
    case "SHOWROOM":
      // TZ №15 Slice 3 — sell from showroom (SHOWROOM → SOLD, conditional).
      return { ok: true, expectedStatus: "SHOWROOM", viaReservation: false };
    case "SPLIT":
    case "WRITTEN_OFF":
      // Тендер ТЗ T-17/T-19: разделённая или списанная единица не продаётся.
      return fail("INVALID_STATUS", t.brokenOffcut);
  }
}

/** Допуск сравнения м² (Decimal → number даёт двоичную погрешность). */
const AREA_EPS = 1e-6;

export interface VolumeSaleGuardInput {
  /** Свободный остаток партии (computeFreeRemainder, data-model §3). */
  free: FreeRemainder;
  /**
   * W1-T1: Σ qtySlabs ВСЕХ блокирующих hold'ов — активные (не истёкшие)
   * volume-брони (чужие ВСЕГДА; свои — кроме одной явно погашаемой) +
   * активные BATCH_VOLUME-образцы. Имя поля историческое (раньше считались
   * только чужие брони); менять нельзя — samples.ts зовёт по этому имени.
   */
  othersReservedSlabs: number;
  /** Σ qtyAreaM2 тех же блокирующих hold'ов. */
  othersReservedAreaM2: number;
  qtySlabs: number | null;
  qtyAreaM2: number | null;
  /**
   * W1-T1: расшифровка «кто держит» для сообщения об ошибке
   * («бронь Азиз → Иван: 10 м²; в образцах: 2 плит»). null/пусто → без неё.
   */
  holdsDetail?: string | null;
  /** Язык сообщения об отказе (по умолчанию русский). */
  locale?: Locale;
}

/**
 * Охранная математика объёмной продажи (data-model §3):
 * остаток МИНУС активные hold'ы (брони, кроме явно погашаемой своей, +
 * образцы) должен покрывать продажу; ничего не может увести остаток в минус.
 * Если контроль по измерению отключён (slabsTotal/areaTotalM2 = null →
 * free = null) — по нему проверки нет (§3: «дона-назорат ўчади»).
 */
export function checkVolumeSaleGuard(
  input: VolumeSaleGuardInput,
): { ok: true } | SaleFail {
  const t = T(input.locale);
  const { free, qtySlabs, qtyAreaM2 } = input;
  if (qtySlabs === null && qtyAreaM2 === null) {
    return fail("INVALID_INPUT", t.volumeRequired);
  }
  if (qtySlabs !== null && (!Number.isSafeInteger(qtySlabs) || qtySlabs <= 0)) {
    return fail("INVALID_INPUT", t.slabsPositiveInt);
  }
  if (qtyAreaM2 !== null && (!Number.isFinite(qtyAreaM2) || qtyAreaM2 <= 0)) {
    return fail("INVALID_INPUT", t.areaPositive);
  }
  // A1-b: верхний предел ДО инкремента slabsSoldDirect/areaSoldDirectM2 —
  // для m²-only партий (slabsFree = null) slab-проверка ниже пропускается, и
  // огромный qtySlabs иначе переполнил бы Int4. Обычная ошибка, не 500.
  if (qtySlabs !== null && qtySlabs > MAX_INT_FIELD) {
    return fail("INVALID_INPUT", t.tooManySlabs);
  }
  if (qtyAreaM2 !== null && qtyAreaM2 > MAX_DECIMAL_FIELD) {
    return fail("INVALID_INPUT", t.tooLargeArea);
  }
  const detail = input.holdsDetail?.trim()
    ? ` (${input.holdsDetail.trim()})`
    : "";
  if (qtySlabs !== null && free.slabsFree !== null) {
    if (qtySlabs + input.othersReservedSlabs > free.slabsFree) {
      return fail(
        "INSUFFICIENT_REMAINDER",
        t.batchShortSlabs(free.slabsFree, input.othersReservedSlabs, detail),
      );
    }
  }
  if (qtyAreaM2 !== null && free.areaFreeM2 !== null) {
    if (qtyAreaM2 + input.othersReservedAreaM2 > free.areaFreeM2 + AREA_EPS) {
      const freeTxt = free.areaFreeM2.toFixed(3).replace(/\.?0+$/, "");
      return fail(
        "INSUFFICIENT_REMAINDER",
        t.batchShortArea(freeTxt, input.othersReservedAreaM2, detail),
      );
    }
  }
  return { ok: true };
}

/**
 * ТЗ №3 фаза 4 — охрана продажи ИЗ УЗОРА: продажа не может превысить остаток
 * подгруппы (slabsCount − slabsSold / areaM2 − areaSoldM2). Batch-охрана
 * (checkVolumeSaleGuard) применяется отдельно и дополнительно — узор-остаток
 * всегда ≤ batch-остатка, но проверяем оба для точной ошибки.
 */
export function checkPatternSaleGuard(input: {
  remainingSlabs: number;
  remainingArea: number;
  qtySlabs: number | null;
  qtyAreaM2: number | null;
  locale?: Locale;
}): { ok: true } | SaleFail {
  const t = T(input.locale);
  if (input.qtySlabs !== null && input.qtySlabs > input.remainingSlabs) {
    return fail(
      "INSUFFICIENT_REMAINDER",
      t.patternShortSlabs(input.remainingSlabs),
    );
  }
  if (input.qtyAreaM2 !== null && input.qtyAreaM2 > input.remainingArea + AREA_EPS) {
    const remTxt = input.remainingArea.toFixed(3).replace(/\.?0+$/, "");
    return fail("INSUFFICIENT_REMAINDER", t.patternShortArea(remTxt));
  }
  return { ok: true };
}

/**
 * «Партию выкупили оптом целиком» (TZ §7.6): весь текущий свободный остаток
 * одним действием уходит в slabsSoldDirect/areaSoldDirectM2. Плиты НЕ создаются
 * (ADR-004). Возвращает количества для продажи; нечего продавать → ошибка.
 * Площадь усекается до 3 знаков (Decimal(12,3) в БД).
 *
 * Аудит ТЗ №7 #21 — раньше Math.round мог округлить ВВЕРХ (когда после
 * average-slab-fallback возникает бесконечная дробь, напр. areaFreeM2=14.28571...
 * → 14.286). Затем executeVolumeSale инкрементил areaSoldDirectM2 на 14.286,
 * а свободный остаток становился −0.00029. checkVolumeSaleGuard пропускал
 * (AREA_EPS=0.001 > max round-up ≈0.0005), но breaking.ts:646 (guard `-1e-9`)
 * потом блокировал легитимный area-only registerDirectPiece («партия пуста, а
 * бой не даёт списать»). Math.floor гарантирует НИКОГДА не переконсумить —
 * остаток может обнулиться, но не уйти в минус.
 */
export function computeWholeBatchSale(
  free: FreeRemainder,
  locale: Locale = "ru",
): { ok: true; qtySlabs: number | null; qtyAreaM2: number | null } | SaleFail {
  const t = T(locale);
  const qtySlabs = free.slabsFree !== null && free.slabsFree > 0 ? free.slabsFree : null;
  const areaTruncated =
    free.areaFreeM2 !== null ? Math.floor(free.areaFreeM2 * 1000) / 1000 : null;
  const qtyAreaM2 = areaTruncated !== null && areaTruncated > 0 ? areaTruncated : null;
  if (qtySlabs === null && qtyAreaM2 === null) {
    return fail("INSUFFICIENT_REMAINDER", t.nothingFree);
  }
  return { ok: true, qtySlabs, qtyAreaM2 };
}

// ─────────────────── ВОЗВРАТ от клиента (TZ §4.3) — чистые решения ───────────────────

/**
 * Можно ли оформить возврат по продаже (TZ §4.3). Возврат реверсирует продажу,
 * поэтому право то же, что и на продажу (OWNER/MANAGER). Идемпотентность:
 * повторный возврат уже возвращённой продажи запрещён (returnedAt заполнён).
 */
export function decideReturn(input: {
  actingRole: ActorRole;
  /** T-14 — эффективное canSell; не передано — базовая роль. */
  canSell?: boolean;
  alreadyReturned: boolean;
  locale?: Locale;
}): { ok: true } | SaleFail {
  const t = T(input.locale);
  if (!(input.canSell ?? roleCanSell(input.actingRole))) {
    return fail("FORBIDDEN_ROLE", t.returnForbidden);
  }
  if (input.alreadyReturned) {
    return fail("ALREADY_RETURNED", t.alreadyReturned);
  }
  return { ok: true };
}

/**
 * Можно ли подтвердить «проверено → в наличии» для вернувшейся единицы
 * (TZ §4.3: «требует проверки перед возвратом в наличие»). Разрешено только из
 * статуса RETURNED — иначе AVAILABLE достигается в обход обязательной проверки.
 */
export function decideConfirmReturn(input: {
  actingRole: ActorRole;
  /** T-14 — эффективное canSell; не передано — базовая роль. */
  canSell?: boolean;
  unitStatus: SellableUnitStatus;
  locale?: Locale;
}): { ok: true } | SaleFail {
  const t = T(input.locale);
  if (!(input.canSell ?? roleCanSell(input.actingRole))) {
    return fail("FORBIDDEN_ROLE", t.confirmForbidden);
  }
  if (input.unitStatus !== "RETURNED") {
    return fail("NOT_RETURNED", t.notReturned);
  }
  return { ok: true };
}

// ─────────────── A2/A3: истечение и погашение volume-броней (чистое) ───────────────

/** Строка volume-брони, приведённая к number (Decimal → number вызывающим). */
export interface VolumeHoldRow {
  id: string;
  managerId: string;
  qtySlabs: number | null;
  qtyAreaM2: number | null;
  expiresAt: Date;
  createdAt: Date;
}

/**
 * A2: активная (ACTIVE) бронь учитывается, ТОЛЬКО пока не истекла (expiresAt >
 * now). Истёкшая бронь фактически свободна — не режет остаток и не гасится.
 */
export function isHoldEffective(expiresAt: Date, now: Date): boolean {
  return expiresAt.getTime() > now.getTime();
}

/**
 * W1-T1 — явное согласие вместо авто-погашения. Строка volume-брони с
 * атрибуцией для сообщений об ошибке и проверки принадлежности.
 */
export interface ResolvedVolumeHoldRow extends VolumeHoldRow {
  customerName: string;
  managerName: string;
}

export interface ResolvedVolumeHolds {
  /**
   * Своя бронь, которую клиент ЯВНО согласился закрыть этой продажей
   * (чекбокс в форме); null = согласия нет — все брони остаются hold'ами.
   */
  consumed: ResolvedVolumeHoldRow | null;
  /** Блокирующие hold'ы: все активные брони КРОМЕ consumed + все образцы. */
  holds: BatchVolumeHolds;
  /** «бронь Азиз → Иван: 10 м²; в образцах: 2 плит» для ошибки (или null). */
  holdsDetail: string | null;
}

/**
 * W1-T1 — чистое разрешение hold'ов продажи:
 *  • consumeReservationId задан → это ДОЛЖНА быть СВОЯ активная (не истёкшая)
 *    бронь; чужая → RESERVED_BY_OTHER (в т.ч. для OWNER — чужую бронь продажей
 *    не закрывает никто); не найдена/истекла → CONFLICT;
 *  • блокирующая сумма = все активные брони (кроме consumed) + образцы.
 * Никакая бронь БЕЗ согласия не гасится — она просто режет доступный остаток.
 */
export function resolveVolumeSaleHolds(args: {
  reservations: readonly ResolvedVolumeHoldRow[];
  samples: readonly { qtySlabs: number | null; qtyAreaM2: number | null }[];
  actorId: string;
  consumeReservationId: string | null;
  now: Date;
  locale?: Locale;
}): ResolvedVolumeHolds {
  const locale = args.locale ?? "ru";
  const t = T(locale);
  const active = args.reservations.filter((r) =>
    isHoldEffective(r.expiresAt, args.now),
  );

  let consumed: ResolvedVolumeHoldRow | null = null;
  const consumeId = args.consumeReservationId?.trim() || null;
  if (consumeId) {
    const target = active.find((r) => r.id === consumeId) ?? null;
    if (!target) {
      throw new SaleLogicError({
        code: "CONFLICT",
        message:
          t.consumeInactive,
      });
    }
    if (target.managerId !== args.actorId) {
      throw new SaleLogicError({
        code: "RESERVED_BY_OTHER",
        message: t.consumeOther(target.managerName, target.customerName),
      });
    }
    consumed = target;
  }

  const blocking = active.filter((r) => r.id !== consumed?.id);
  const holds = computeBatchVolumeHolds({
    reservations: blocking,
    samples: args.samples,
    now: args.now,
  });

  const detailParts = blocking.map(
    (r) =>
      t.holdReservation(
        r.managerName,
        r.customerName,
        formatHoldQty(r.qtySlabs ?? 0, r.qtyAreaM2 ?? 0, locale),
      ),
  );
  if (holds.sampleSlabs > 0 || holds.sampleAreaM2 > 0) {
    detailParts.push(
      t.holdSamples(formatHoldQty(holds.sampleSlabs, holds.sampleAreaM2, locale)),
    );
  }

  return {
    consumed,
    holds,
    holdsDetail: detailParts.length > 0 ? detailParts.join("; ") : null,
  };
}

// ───────────────────── Транзакционные операции (БД) ─────────────────────

/** Prisma Decimal | null → number | null. */
function toNum(d: { toString(): string } | null): number | null {
  return d === null ? null : Number(d.toString());
}

interface ActorRow {
  id: string;
  role: ActorRole;
  /** T-14 — эффективное canSell (базовая роль + настраиваемая). */
  canSell?: boolean;
}

async function loadActor(
  tx: Prisma.TransactionClient,
  managerId: string,
  locale: Locale = "ru",
): Promise<ActorRow> {
  const t = T(locale);
  const actor = await tx.user.findUnique({
    where: { id: managerId },
    select: { id: true, role: true, isActive: true, roleDefinition: { select: { baseRole: true, overrides: true, isArchived: true } } },
  });
  if (!actor || !actor.isActive) {
    throw new SaleLogicError({
      code: "NOT_FOUND",
      message: t.userNotFound,
    });
  }
  // T-14 — право продажи с учётом настраиваемой роли (не только enum).
  const canSell = capabilitiesForUser(actor).canSell;
  if (!canSell) {
    throw new SaleLogicError({
      code: "FORBIDDEN_ROLE",
      message: t.forbiddenRole,
    });
  }
  return { id: actor.id, role: actor.role, canSell };
}

function validateCustomer(customerName: string, locale: Locale = "ru"): string {
  const t = T(locale);
  const name = customerName.trim();
  if (!name) {
    throw new SaleLogicError({
      code: "INVALID_INPUT",
      message: t.customerRequired,
    });
  }
  return name;
}

/**
 * Legacy price gate: null still allowed when paymentMethod is omitted
 * (old callers / history-only paths). When paymentMethod is set,
 * validateSalePayment requires a positive price. o2 form uses sale-payment.ts
 * which always requires price — but any direct sell* call without paymentMethod
 * can still write SaleRecord.price = null (QA flag / dual-validator risk).
 */
function validatePrice(
  price: number | null | undefined,
  locale: Locale = "ru",
): number | null {
  const t = T(locale);
  if (price === null || price === undefined) return null;
  if (!Number.isFinite(price) || price <= 0) {
    throw new SaleLogicError({
      code: "INVALID_INPUT",
      message: t.pricePositive,
    });
  }
  // Sale total — Decimal(14,2), not area MAX_DECIMAL_FIELD (12,3).
  if (price > MAX_DECIMAL_14_2) {
    throw new SaleLogicError({
      code: "INVALID_INPUT",
      message: t.priceTooLarge,
    });
  }
  return price;
}

/** TZ №9 — payment fields. When paymentMethod is set, currency + price required. */
export interface SalePaymentFields {
  paymentMethod?: PaymentMethod | null;
  /**
   * ТЗ №20 A — платежи при продаже (50/50, предоплата). Задано → способ
   * считается по ним, долг = цена − Σ. Не задано (старые вызовы) → один
   * платёж на всю цену способом paymentMethod; CREDIT — без платежей.
   */
  payments?: PaymentRowInput[] | null;
  currency?: Currency | null;
  /** Due date for CREDIT debts (optional). */
  debtDueDate?: Date | null;
  debtComment?: string | null;
  /** Язык сообщений об ошибках продажи (по умолчанию русский). */
  locale?: Locale;
}

/** TZ №10+11 — optional directory links (nullable for legacy / pre-directory rows). */
export interface SaleClientFields {
  clientId?: string | null;
  siteId?: string | null;
  /** ТЗ №20 B — когда клиент заберёт (в задачу на отгрузку). */
  shipmentPlan?: ShipmentPlanInput | null;
}

export interface ValidatedSalePayment {
  paymentMethod: PaymentMethod | null;
  currency: Currency | null;
  debtDueDate: Date | null;
  debtComment: string | null;
  /** ТЗ №20 A — строки оплаты при продаже (пусто = всё в долг). */
  rows?: PaymentRowInput[];
}

/**
 * TZ №9 validation. Legacy callers omit paymentMethod → nulls (no debt).
 * New UI always passes paymentMethod; then price + currency are required.
 * CREDIT also requires customer phone (customerContact).
 */
export function validateSalePayment(
  fields: SalePaymentFields,
  price: number | null,
  customerContact: string | null,
): ValidatedSalePayment {
  const t = T(fields.locale);
  // ТЗ №20 A — список платежей задаёт способ сам (долг = остаток).
  const explicitRows = fields.payments ?? null;
  const method =
    explicitRows !== null
      ? price === null
        ? null
        : summaryMethod(explicitRows.filter((r) => r.amount > 0))
      : (fields.paymentMethod ?? null);
  if (method == null && explicitRows === null) {
    return {
      paymentMethod: null,
      currency: null,
      debtDueDate: null,
      debtComment: null,
    };
  }
  if (
    method !== "CASH" &&
    method !== "CARD" &&
    method !== "CREDIT" &&
    method !== "TRANSFER"
  ) {
    throw new SaleLogicError({
      code: "INVALID_INPUT",
      message: t.payMethodInvalid,
    });
  }
  if (price === null) {
    throw new SaleLogicError({
      code: "INVALID_INPUT",
      message: t.priceRequired,
    });
  }
  const currency = fields.currency ?? null;
  if (currency !== "UZS" && currency !== "USD") {
    throw new SaleLogicError({
      code: "INVALID_INPUT",
      message: t.currencyRequired,
    });
  }
  const rows: PaymentRowInput[] =
    explicitRows ?? (method === "CREDIT" ? [] : [{ amount: price, method }]);
  const check = checkSalePayments(price, rows, fields.locale ?? "ru");
  if (!check.ok) {
    throw new SaleLogicError({ code: "INVALID_INPUT", message: check.message });
  }
  if (check.debtCents > 0) {
    const phone = customerContact?.trim() ?? "";
    if (!phone) {
      throw new SaleLogicError({
        code: "INVALID_INPUT",
        message: t.creditPhone,
      });
    }
  }
  return {
    paymentMethod: method,
    currency,
    debtDueDate: check.debtCents > 0 ? (fields.debtDueDate ?? null) : null,
    debtComment: check.debtCents > 0 ? fields.debtComment?.trim() || null : null,
    rows: check.rows,
  };
}

/**
 * After saleRecord.create — ТЗ №20 A: платежи продажи + долг на остаток
 * (same tx). Legacy-вызов без способа оплаты — ничего не пишет.
 */
async function maybeCreateDebtForCreditSale(
  tx: Prisma.TransactionClient,
  args: {
    saleId: string;
    payment: ValidatedSalePayment;
    price: number | null;
    clientId?: string | null;
    receivedById: string;
    paidAt: Date;
    locale?: Locale;
  },
): Promise<void> {
  const t = T(args.locale);
  if (args.payment.paymentMethod == null) return;
  if (args.price === null || args.payment.currency == null) {
    throw new SaleLogicError({
      code: "INVALID_INPUT",
      message: t.priceAndCurrency,
    });
  }
  const rows =
    args.payment.rows ??
    (args.payment.paymentMethod === "CREDIT"
      ? []
      : [{ amount: args.price, method: args.payment.paymentMethod as PayMethod }]);
  try {
    await settleSaleInTx(tx, {
      saleId: args.saleId,
      price: args.price,
      currency: args.payment.currency,
      rows,
      receivedById: args.receivedById,
      paidAt: args.paidAt,
      debtDueDate: args.payment.debtDueDate,
      debtComment: args.payment.debtComment,
      clientId: args.clientId ?? null,
      locale: args.locale,
    });
  } catch (e) {
    if (e instanceof PaymentError) {
      throw new SaleLogicError({ code: "INVALID_INPUT", message: e.message });
    }
    if (e instanceof DebtLogicError) {
      // Map debt codes into SaleError surface (same INVALID_INPUT / NOT_FOUND).
      const code =
        e.debtError.code === "NOT_FOUND" ? "NOT_FOUND" : "INVALID_INPUT";
      throw new SaleLogicError({ code, message: e.debtError.message });
    }
    throw e;
  }
}

export interface SellUnitInput extends SalePaymentFields, SaleClientFields {
  targetType: "SLAB" | "PIECE";
  unitId: string;
  customerName: string;
  customerContact?: string | null;
  price?: number | null;
  managerId: string;
}

export interface SellUnitOk {
  ok: true;
  saleId: string;
  unitId: string;
  viaReservation: boolean;
  /** id брони, переведённой в COMPLETED (переход №4), иначе null. */
  completedReservationId: string | null;
  /**
   * ТЗ №15 §8.2 — id созданной задачи на отгрузку. Нужен вызывающему, чтобы
   * ПОСЛЕ коммита уведомить складчика в Telegram: сама отправка — внешний
   * I/O и внутри транзакции ей не место.
   */
  shipmentId: string;
}

/**
 * Продажа конкретной единицы (Slab / Piece) — ОДНА транзакция:
 * условный UPDATE статуса (+ COMPLETED брони при продаже из-под своей брони)
 * + SaleRecord + AuditLog(SALE) (ADR-006). 0 строк условного UPDATE →
 * типизированная ошибка «уже продан» (TZ §7.1).
 */
export async function sellUnit(input: SellUnitInput): Promise<SellUnitOk | SaleFail> {
  const t = T(input.locale);
  try {
    return await db.$transaction(async (tx) => {
      const actor = await loadActor(tx, input.managerId, input.locale);
      const customerName = validateCustomer(input.customerName, input.locale);
      const price = validatePrice(input.price, input.locale);
      const customerContact = input.customerContact?.trim() || null;
      const payment = validateSalePayment(input, price, customerContact);

      const now = new Date();
      const unitSelect = {
        id: true,
        status: true,
        needsCheck: true,
        block: true,
        landmark: true,
        reservations: {
          where: { status: "ACTIVE" as const },
          select: { id: true, managerId: true, expiresAt: true },
        },
      };
      const unit =
        input.targetType === "SLAB"
          ? await tx.slab.findUnique({ where: { id: input.unitId }, select: unitSelect })
          : await tx.piece.findUnique({ where: { id: input.unitId }, select: unitSelect });
      if (!unit) {
        throw new SaleLogicError({ code: "NOT_FOUND", message: t.stoneNotFound });
      }

      // A2: истёкшая ACTIVE-бронь (sweep ещё не прошёл) фактически свободна —
      // не блокирует продажу и не гасится как выполненная. Эффективная — только
      // ещё не истёкшая; истёкшие закрываем EXPIRED в этой же транзакции.
      const effectiveReservation =
        unit.reservations.find((r) => isHoldEffective(r.expiresAt, now)) ?? null;
      const expiredReservations = unit.reservations.filter(
        (r) => !isHoldEffective(r.expiresAt, now),
      );
      const decision = decideUnitSale({
        unitStatus: unit.status,
        needsCheck: unit.needsCheck,
        activeReservationManagerId: effectiveReservation?.managerId ?? null,
        expiredReservationPresent: expiredReservations.length > 0,
        actingManagerId: actor.id,
        actingRole: actor.role,
        canSell: actor.canSell,
        locale: input.locale,
      });
      if (!decision.ok) throw new SaleLogicError(decision.error);

      // Условный UPDATE (data-model §2, требование к реализации): WHERE фиксирует
      // ожидаемый статус и needsCheck=false. 0 строк = параллельная продажа/бронь.
      const where = {
        id: unit.id,
        status: decision.expectedStatus,
        needsCheck: false,
      };
      const updated =
        input.targetType === "SLAB"
          ? await tx.slab.updateMany({ where, data: { status: "SOLD" } })
          : await tx.piece.updateMany({ where, data: { status: "SOLD" } });
      if (updated.count === 0) {
        throw new SaleLogicError({
          code: "ALREADY_SOLD",
          message: t.soldFirst,
        });
      }

      // TZ №15 Slice 3 — selling from showroom closes placement + cancels OPEN showroom ship.
      if (decision.expectedStatus === "SHOWROOM") {
        await cancelOpenShowroomShipmentForUnit(tx, {
          slabId: input.targetType === "SLAB" ? unit.id : null,
          pieceId: input.targetType === "PIECE" ? unit.id : null,
          now,
        });
        await closeOpenShowroomPlacement(tx, {
          slabId: input.targetType === "SLAB" ? unit.id : null,
          pieceId: input.targetType === "PIECE" ? unit.id : null,
          now,
        });
      }

      // Переход №4: бронь → COMPLETED той же транзакцией.
      let completedReservationId: string | null = null;
      if (decision.viaReservation && effectiveReservation) {
        const res = await tx.reservation.updateMany({
          where: { id: effectiveReservation.id, status: "ACTIVE" },
          data: { status: "COMPLETED", resolvedAt: new Date() },
        });
        if (res.count === 0) {
          throw new SaleLogicError({
            code: "CONFLICT",
            message: t.reservationRace,
          });
        }
        completedReservationId = effectiveReservation.id;
      }

      // A2: продали из-под ИСТЁКШИХ броней (viaReservation=false) — закрываем их
      // EXPIRED в этой же транзакции, чтобы на проданной единице не осталась
      // «висящая» ACTIVE-бронь до следующего sweep.
      if (!decision.viaReservation && expiredReservations.length > 0) {
        await tx.reservation.updateMany({
          where: {
            id: { in: expiredReservations.map((r) => r.id) },
            status: "ACTIVE",
          },
          data: { status: "EXPIRED", resolvedAt: new Date() },
        });
      }

      const clientId = input.clientId?.trim() || null;
      const siteId = input.siteId?.trim() || null;

      const sale = await tx.saleRecord.create({
        data: {
          managerId: actor.id,
          customerName,
          customerContact,
          targetType: input.targetType,
          slabId: input.targetType === "SLAB" ? unit.id : null,
          pieceId: input.targetType === "PIECE" ? unit.id : null,
          price: price === null ? null : price.toFixed(2),
          paymentMethod: payment.paymentMethod,
          currency: payment.currency,
          clientId,
          siteId,
          soldAt: now,
        },
        select: { id: true },
      });

      // TZ №9 — CREDIT: Debt in the SAME transaction as SaleRecord.
      await maybeCreateDebtForCreditSale(tx, {
        saleId: sale.id,
        payment,
        price,
        clientId,
        receivedById: actor.id,
        paidAt: now,
        locale: input.locale,
      });

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "SALE",
          entityType: input.targetType === "SLAB" ? "Slab" : "Piece",
          entityId: unit.id,
          payload: {
            saleId: sale.id,
            customerName,
            customerContact,
            price,
            paymentMethod: payment.paymentMethod,
            currency: payment.currency,
            prevStatus: unit.status,
            newStatus: "SOLD",
            viaReservation: decision.viaReservation,
            completedReservationId,
          },
        },
      });

      // TZ №15 Slice 1 — OPEN shipment same TX (stock already SOLD above).
      const loc =
        "block" in unit && "landmark" in unit
          ? formatLocation(unit.block, unit.landmark)
          : null;
      const { shipmentId } = await createSaleShipment(tx, {
        saleRecordId: sale.id,
        managerId: actor.id,
        clientId,
        siteId,
        plan: input.shipmentPlan ?? null,
        line: {
          targetType: input.targetType,
          slabId: input.targetType === "SLAB" ? unit.id : null,
          pieceId: input.targetType === "PIECE" ? unit.id : null,
          locationSnapshot: loc,
        },
      });

      return {
        ok: true as const,
        saleId: sale.id,
        unitId: unit.id,
        viaReservation: decision.viaReservation,
        completedReservationId,
        shipmentId,
      };
    });
  } catch (e) {
    if (e instanceof SaleLogicError) return { ok: false, error: e.saleError };
    throw e;
  }
}

export interface SellBatchVolumeInput extends SalePaymentFields, SaleClientFields {
  batchId: string;
  qtySlabs?: number | null;
  qtyAreaM2?: number | null;
  customerName: string;
  customerContact?: string | null;
  price?: number | null;
  managerId: string;
  /** W1-T1: явное согласие закрыть СВОЮ бронь этой продажей (id брони). */
  consumeReservationId?: string | null;
  /** ТЗ №19 — из какого места брать (если партия лежит в нескольких). */
  batchLocationId?: string | null;
}

export interface SellVolumeOk {
  ok: true;
  saleId: string;
  batchId: string;
  qtySlabs: number | null;
  qtyAreaM2: number | null;
  /** Свои volume-брони, погашенные продажей (COMPLETED). */
  completedReservationIds: string[];
  /** ТЗ №15 §8.2 — задача на отгрузку; уведомление шлём после коммита. */
  shipmentId: string;
}

interface BatchForVolume {
  id: string;
  needsCheck: boolean;
  slabsTotal: number | null;
  areaTotalM2: { toString(): string } | null;
  slabsAdjusted: number;
  areaAdjustedM2: { toString(): string };
  slabsSoldDirect: number;
  areaSoldDirectM2: { toString(): string };
  /** ТЗ №19 — формат плиты однородной партии (см). Мок-тесты могут не задавать. */
  lengthMm?: number | null;
  widthMm?: number | null;
  slabs: { areaM2: { toString(): string } | null }[];
  pieces: { areaM2: { toString(): string } | null }[];
  reservations: {
    id: string;
    managerId: string;
    customerName?: string | null;
    manager?: { name: string } | null;
    qtySlabs: number | null;
    qtyAreaM2: { toString(): string } | null;
    expiresAt: Date;
    createdAt: Date;
    /** ТЗ №19 — бронь из узора (для «своя бронь освобождает узор»). */
    batchPatternId?: string | null;
  }[];
  /** W1-T1: активные BATCH_VOLUME-образцы — держат объём как брони. */
  samples: {
    qtySlabs: number | null;
    qtyAreaM2: { toString(): string } | null;
  }[];
}

async function loadBatchForVolume(
  tx: Prisma.TransactionClient,
  batchId: string,
  locale: Locale = "ru",
): Promise<BatchForVolume> {
  const t = T(locale);
  const batch = await tx.batch.findUnique({
    where: { id: batchId },
    select: {
      id: true,
      needsCheck: true,
      slabsTotal: true,
      areaTotalM2: true,
      slabsAdjusted: true,
      areaAdjustedM2: true,
      slabsSoldDirect: true,
      areaSoldDirectM2: true,
      // ТЗ №19 — формат плиты однородной партии (площадь списания по месту).
      lengthMm: true,
      widthMm: true,
      // §3: выделенные плиты — в ЛЮБОМ статусе; куски — только прямые (originSlabId null).
      slabs: { select: { areaM2: true } },
      pieces: { where: { originSlabId: null }, select: { areaM2: true } },
      // A2: грузим ВСЕ активные volume-брони (в т.ч. истёкшие — статус ещё
      // ACTIVE до sweep) вместе с expiresAt/createdAt; фильтрация по истечению
      // и порядок «старейшие вперёд» — в чистых хелперах ниже.
      reservations: {
        where: { status: "ACTIVE", targetType: "BATCH_VOLUME" },
        select: {
          id: true,
          managerId: true,
          customerName: true,
          manager: { select: { name: true } },
          qtySlabs: true,
          qtyAreaM2: true,
          expiresAt: true,
          createdAt: true,
          batchPatternId: true,
        },
      },
      // W1-T1: активные образцы из объёма партии — тоже hold (как в issueSample).
      samples: {
        where: { status: "ACTIVE", targetType: "BATCH_VOLUME" },
        select: { qtySlabs: true, qtyAreaM2: true },
      },
    },
  });
  if (!batch) {
    throw new SaleLogicError({ code: "NOT_FOUND", message: t.batchNotFound });
  }
  if (batch.needsCheck) {
    throw new SaleLogicError({
      code: "NEEDS_CHECK",
      message: t.batchNeedsCheck,
    });
  }
  return batch;
}

/** W1-T1: брони партии → строки для resolveVolumeSaleHolds (Decimal → number). */
function mapReservationRows(
  batch: BatchForVolume,
  locale: Locale = "ru",
): ResolvedVolumeHoldRow[] {
  const t = T(locale);
  return batch.reservations.map((r) => ({
    id: r.id,
    managerId: r.managerId,
    customerName: r.customerName ?? t.noCustomer,
    managerName: r.manager?.name ?? t.otherManager,
    qtySlabs: r.qtySlabs,
    qtyAreaM2: toNum(r.qtyAreaM2),
    expiresAt: r.expiresAt,
    createdAt: r.createdAt,
  }));
}

function batchFreeRemainder(batch: BatchForVolume): FreeRemainder {
  return computeFreeRemainder(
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
}

/**
 * Общее ядро объёмной продажи: охранная проверка → оптимистический условный
 * UPDATE счётчиков → погашение своих volume-броней → SaleRecord + AuditLog.
 * Вызывается ВНУТРИ транзакции.
 */
/** ТЗ №3 фаза 4 — узор-подгруппа для продажи (остаток = count − sold). */
interface PatternForSale {
  id: string;
  slabsCount: number;
  slabsSold: number;
  areaM2: number;
  areaSoldM2: number;
}

// eksport: узор-ветвь integratsion test'i (sales.test.ts §7.5) uchun — tx
// mock bilan chaqiriladi (lock/loadActor/loadBatch mock qilinmaydi).
export async function executeVolumeSale(
  tx: Prisma.TransactionClient,
  params: {
    actor: ActorRow;
    batch: BatchForVolume;
    free: FreeRemainder;
    qtySlabs: number | null;
    qtyAreaM2: number | null;
    customerName: string;
    customerContact: string | null;
    price: number | null;
    wholeBatch: boolean;
    now: Date;
    // ТЗ №3 — продажа ИЗ УЗОРА (иначе null → обычная batch-volume продажа).
    pattern?: PatternForSale | null;
    /**
     * ТЗ №19 — списание по нескольким узорам одной продажей («Выкупить
     * целиком» смешанной партии). Не задано → один узор `pattern` на весь объём.
     */
    patternParts?: { pattern: PatternForSale; qtySlabs: number | null; qtyAreaM2: number | null }[];
    /** ТЗ №19 C1 — строки задачи на отгрузку (узор · место). Не задано → одна строка. */
    shipmentLines?: VolumeShipmentLine[];
    /** ТЗ №19 §D — уменьшение slabsHere мест, откуда берут плиты. */
    locationTakes?: { allocations: LocationAllocation[]; unitAreaM2: number }[];
    /** TZ №9 — already validated payment (null method = legacy). */
    payment?: ValidatedSalePayment;
    /** TZ №10+11 — directory links (optional / legacy null). */
    clientId?: string | null;
    siteId?: string | null;
    /** ТЗ №20 B — плановая отгрузка. */
    shipmentPlan?: ShipmentPlanInput | null;
    /**
     * W1-T1: id СВОЕЙ активной volume-брони, которую клиент явно согласился
     * закрыть этой продажей (чекбокс). null/нет → все брони остаются hold'ами.
     */
    consumeReservationId?: string | null;
    /** Язык сообщений об ошибках (по умолчанию русский). */
    locale?: Locale;
  },
): Promise<SellVolumeOk> {
  const { actor, batch, free, qtySlabs, qtyAreaM2, now } = params;
  const locale = params.locale ?? "ru";
  const t = T(locale);
  const payment: ValidatedSalePayment = params.payment ?? {
    paymentMethod: null,
    currency: null,
    debtDueDate: null,
    debtComment: null,
  };

  // W1-T1: hold'ы = ВСЕ активные volume-брони (свои — тоже, кроме одной явно
  // погашаемой) + активные образцы. Авто-погашение отменено: без галочки
  // «закрыть мою бронь» продажа НИКОГДА не трогает бронь молча.
  const { consumed, holds, holdsDetail } = resolveVolumeSaleHolds({
    reservations: mapReservationRows(batch, locale),
    samples: batch.samples.map((s) => ({
      qtySlabs: s.qtySlabs,
      qtyAreaM2: toNum(s.qtyAreaM2),
    })),
    actorId: actor.id,
    consumeReservationId: params.consumeReservationId ?? null,
    now,
    locale,
  });
  const guard = checkVolumeSaleGuard({
    free,
    othersReservedSlabs: holds.totalSlabs,
    othersReservedAreaM2: holds.totalAreaM2,
    qtySlabs,
    qtyAreaM2,
    holdsDetail,
    locale,
  });
  if (!guard.ok) throw new SaleLogicError(guard.error);

  // ТЗ №3 — узор-охрана: продажа не превышает остаток подгруппы (ДО записи).
  if (params.pattern) {
    const pg = checkPatternSaleGuard({
      remainingSlabs: params.pattern.slabsCount - params.pattern.slabsSold,
      remainingArea: params.pattern.areaM2 - params.pattern.areaSoldM2,
      qtySlabs,
      qtyAreaM2,
      locale,
    });
    if (!pg.ok) throw new SaleLogicError(pg.error);
  }

  // Условная запись (data-model §2 по духу, ADR-005): WHERE фиксирует
  // прочитанные счётчики — параллельная объёмная продажа даст 0 строк,
  // и охранная проверка не будет обойдена.
  const updated = await tx.batch.updateMany({
    where: {
      id: batch.id,
      needsCheck: false,
      slabsSoldDirect: batch.slabsSoldDirect,
      areaSoldDirectM2: batch.areaSoldDirectM2.toString(),
    },
    data: {
      ...(qtySlabs !== null ? { slabsSoldDirect: { increment: qtySlabs } } : {}),
      ...(qtyAreaM2 !== null
        ? { areaSoldDirectM2: { increment: qtyAreaM2.toFixed(3) } }
        : {}),
    },
  });
  if (updated.count === 0) {
    throw new SaleLogicError({
      code: "CONFLICT",
      message: t.batchRace,
    });
  }

  // ТЗ №3 — синхронно инкрементим счётчики УЗОРА (условно, как batch выше).
  // Batch-остаток уже уменьшен; узор-остаток тоже, чтобы карточка сходилась.
  // ТЗ №19 — «Выкупить целиком» смешанной партии списывает несколько узоров.
  const parts =
    params.patternParts ??
    (params.pattern ? [{ pattern: params.pattern, qtySlabs, qtyAreaM2 }] : []);
  for (const part of parts) {
    if (part.qtySlabs === null && part.qtyAreaM2 === null) continue;
    const patUpdated = await tx.batchPattern.updateMany({
      where: {
        id: part.pattern.id,
        slabsSold: part.pattern.slabsSold,
        areaSoldM2: part.pattern.areaSoldM2.toFixed(3),
      },
      data: {
        ...(part.qtySlabs !== null ? { slabsSold: { increment: part.qtySlabs } } : {}),
        ...(part.qtyAreaM2 !== null
          ? { areaSoldM2: { increment: part.qtyAreaM2.toFixed(3) } }
          : {}),
      },
    });
    if (patUpdated.count === 0) {
      throw new SaleLogicError({
        code: "CONFLICT",
        message: t.patternRace,
      });
    }
  }

  // ТЗ №19 §D — карта: место, откуда берут плиты, уменьшается сразу.
  for (const take of params.locationTakes ?? []) {
    await takeFromLocationsInTx(tx, take.allocations, take.unitAreaM2);
  }

  // W1-T1: гасим РОВНО ту бронь, которую клиент явно согласился закрыть
  // (чекбокс в форме) — и никакую другую. Молчаливое авто-COMPLETED отменено:
  // бронь другого клиента без согласия никогда не освобождается продажей.
  const completedReservationIds: string[] = [];
  if (consumed) {
    const res = await tx.reservation.updateMany({
      where: { id: consumed.id, status: "ACTIVE" },
      data: { status: "COMPLETED", resolvedAt: new Date() },
    });
    if (res.count === 0) {
      throw new SaleLogicError({
        code: "CONFLICT",
        message: t.reservationRace,
      });
    }
    completedReservationIds.push(consumed.id);
  }

  const clientId = params.clientId?.trim() || null;
  const siteId = params.siteId?.trim() || null;

  const sale = await tx.saleRecord.create({
    data: {
      managerId: actor.id,
      customerName: params.customerName,
      customerContact: params.customerContact,
      targetType: "BATCH_VOLUME",
      batchId: batch.id,
      batchPatternId: params.pattern?.id ?? null,
      qtySlabs,
      qtyAreaM2: qtyAreaM2 === null ? null : qtyAreaM2.toFixed(3),
      price: params.price === null ? null : params.price.toFixed(2),
      paymentMethod: payment.paymentMethod,
      currency: payment.currency,
      clientId,
      siteId,
      soldAt: now,
    },
    select: { id: true },
  });

  // TZ №9 — CREDIT debt same tx as volume sale.
  await maybeCreateDebtForCreditSale(tx, {
    saleId: sale.id,
    payment,
    price: params.price,
    clientId,
    receivedById: actor.id,
    paidAt: now,
    locale,
  });

  await tx.auditLog.create({
    data: {
      userId: actor.id,
      action: "SALE",
      entityType: "Batch",
      entityId: batch.id,
      payload: {
        saleId: sale.id,
        customerName: params.customerName,
        customerContact: params.customerContact,
        price: params.price,
        paymentMethod: payment.paymentMethod,
        currency: payment.currency,
        qtySlabs,
        qtyAreaM2,
        wholeBatch: params.wholeBatch,
        batchPatternId: params.pattern?.id ?? null,
        // ТЗ №19 E2 — история: что, сколько, из какого узора и места.
        lines: (params.shipmentLines ?? []).map((l) => ({
          batchPatternId: l.batchPatternId ?? null,
          patternLabel: l.patternLabel ?? null,
          qtySlabs: l.qtyOrderedSlabs ?? null,
          qtyAreaM2: l.qtyOrderedAreaM2 ?? null,
          location: l.locationSnapshot ?? null,
        })),
        freeBefore: { slabsFree: free.slabsFree, areaFreeM2: free.areaFreeM2 },
        completedReservationIds,
      },
    },
  });

  // TZ №15 Slice 1 — volume sale shipment (same TX; soldDirect already incremented).
  const { shipmentId } = await createSaleShipment(tx, {
    saleRecordId: sale.id,
    managerId: actor.id,
    clientId,
    siteId,
    plan: params.shipmentPlan ?? null,
    lines:
      params.shipmentLines && params.shipmentLines.length > 0
        ? params.shipmentLines.map((l) => ({
            targetType: "BATCH_VOLUME" as const,
            batchId: batch.id,
            batchPatternId: l.batchPatternId ?? null,
            batchLocationId: l.batchLocationId ?? null,
            qtyOrderedSlabs: l.qtyOrderedSlabs,
            qtyOrderedAreaM2: l.qtyOrderedAreaM2,
            locationSnapshot: l.locationSnapshot ?? null,
          }))
        : [
            {
              targetType: "BATCH_VOLUME" as const,
              batchId: batch.id,
              batchPatternId: params.pattern?.id ?? null,
              qtyOrderedSlabs: qtySlabs,
              qtyOrderedAreaM2: qtyAreaM2,
            },
          ],
  });

  return {
    ok: true as const,
    saleId: sale.id,
    batchId: batch.id,
    qtySlabs,
    qtyAreaM2,
    completedReservationIds,
    shipmentId,
  };
}

// ─────────────── ТЗ №19 — строки отгрузки и раскладка по местам ───────────────

/** ТЗ №19 C1 — строка задачи на отгрузку объёмной продажи (узор · место). */
export interface VolumeShipmentLine {
  batchPatternId?: string | null;
  batchLocationId?: string | null;
  /** Описание узора — для истории (E2). */
  patternLabel?: string | null;
  qtyOrderedSlabs: number | null;
  qtyOrderedAreaM2: number | null;
  locationSnapshot?: string | null;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Чистая: объём продажи → места, откуда брать, и строки отгрузки. Площадь по
 * строкам — по формату плиты (N × S), последняя строка добирает остаток, чтобы
 * сумма строк была ровно объёмом продажи.
 */
export function planVolumeLines(args: {
  batchPatternId: string | null;
  patternLabel: string | null;
  locations: readonly StockLocation[];
  qtySlabs: number | null;
  qtyAreaM2: number | null;
  unitAreaM2: number;
  preferredLocationId?: string | null;
}): { lines: VolumeShipmentLine[]; allocations: LocationAllocation[] } {
  const { qtySlabs, qtyAreaM2, unitAreaM2 } = args;
  const slabsToPlace =
    qtySlabs ??
    (unitAreaM2 > 0 && qtyAreaM2 !== null
      ? Math.floor(qtyAreaM2 / unitAreaM2 + 1e-6)
      : 0);
  const allocations = allocateFromLocations(
    args.locations,
    slabsToPlace,
    args.preferredLocationId ?? null,
  );
  const base = {
    batchPatternId: args.batchPatternId,
    patternLabel: args.patternLabel,
  };
  if (allocations.length === 0) {
    return {
      allocations,
      lines: [
        {
          ...base,
          batchLocationId: null,
          qtyOrderedSlabs: qtySlabs,
          qtyOrderedAreaM2: qtyAreaM2,
          locationSnapshot:
            args.locations.length > 0 ? formatLocationsShort(args.locations) : null,
        },
      ],
    };
  }
  let areaLeft = qtyAreaM2 ?? 0;
  const lines = allocations.map((a, i) => {
    let area: number | null = null;
    if (qtyAreaM2 !== null) {
      if (i === allocations.length - 1) {
        area = round3(areaLeft);
      } else {
        const share =
          unitAreaM2 > 0
            ? a.slabs * unitAreaM2
            : (qtyAreaM2 * a.slabs) / Math.max(1, slabsToPlace);
        area = round3(Math.min(areaLeft, share));
        areaLeft -= area;
      }
    }
    return {
      ...base,
      batchLocationId: a.locationId,
      qtyOrderedSlabs: qtySlabs === null ? null : a.slabs,
      qtyOrderedAreaM2: area,
      locationSnapshot: allocationLocationText(a),
    };
  });
  return { allocations, lines };
}

/** Площадь одной плиты однородной партии: габарит, иначе средняя по приёмке. */
/**
 * ТЗ №21 А1 — площадь, уходящая вместе с N плитами однородной партии.
 * null — площадь не считается (нет учёта м² или площади плиты).
 */
export function areaForHomogeneousSlabs(
  qtySlabs: number,
  unitAreaM2: number,
  areaFreeM2: number | null,
): number | null {
  if (areaFreeM2 === null || unitAreaM2 <= 0 || qtySlabs <= 0) return null;
  const raw = Math.floor(qtySlabs * unitAreaM2 * 1000) / 1000;
  const cap = Math.floor(Math.max(0, areaFreeM2) * 1000) / 1000;
  const v = Math.min(raw, cap);
  return v > 0 ? v : null;
}

/**
 * Площадь одной плиты однородной партии. Габарит — только если площадь
 * партии и есть плит × габарит; если м² вписаны руками (обмер меньше
 * номинала) — средняя по приёмке, как у узоров (patternUnitAreaM2).
 */
export function homogeneousUnitAreaM2(
  batch: Pick<BatchForVolume, "lengthMm" | "widthMm" | "slabsTotal" | "areaTotalM2">,
): number {
  const area = toNum(batch.areaTotalM2) ?? 0;
  const avg = batch.slabsTotal && area > 0 ? area / batch.slabsTotal : 0;
  const nominal =
    batch.lengthMm && batch.widthMm && batch.lengthMm > 0 && batch.widthMm > 0
      ? (batch.lengthMm * batch.widthMm) / 10_000
      : 0;
  if (nominal <= 0) return avg;
  if (avg <= 0) return nominal;
  return Math.abs(avg - nominal) > 1e-9 ? avg : nominal;
}

async function loadBatchStockLocations(
  tx: Prisma.TransactionClient,
  batchId: string,
): Promise<(StockLocation & { batchPatternId: string | null })[]> {
  const rows = await tx.batchLocation.findMany({
    where: { batchId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      block: true,
      landmark: true,
      slabsHere: true,
      areaHereM2: true,
      batchPatternId: true,
    },
  });
  return rows.map((r) => ({ ...r, areaHereM2: toNum(r.areaHereM2) }));
}

/** Своя погашаемая бронь этого узора возвращает в доступное то, что держала. */
function releasedForPattern(
  batch: BatchForVolume,
  consumeReservationId: string | null | undefined,
  patternId: string,
): { slabs: number; areaM2: number } {
  const id = consumeReservationId?.trim();
  const r = id ? batch.reservations.find((x) => x.id === id) : undefined;
  if (!r || r.batchPatternId !== patternId) return { slabs: 0, areaM2: 0 };
  return { slabs: r.qtySlabs ?? 0, areaM2: toNum(r.qtyAreaM2) ?? 0 };
}

function patternCounters(ps: PatternStock): PatternForSale {
  return {
    id: ps.id,
    slabsCount: ps.slabsCount,
    slabsSold: ps.slabsSold,
    areaM2: ps.areaM2,
    areaSoldM2: ps.areaSoldM2,
  };
}

/**
 * B2B: продажа объёма прямо из партии, БЕЗ выделения плит (TZ §6.2, ADR-004).
 * Одна транзакция: свободный остаток (computeFreeRemainder) → охранная
 * проверка (минус чужие активные volume-брони) → инкремент
 * slabsSoldDirect/areaSoldDirectM2 → SaleRecord(BATCH_VOLUME) + AuditLog(SALE).
 */
export async function sellBatchVolume(
  input: SellBatchVolumeInput,
): Promise<SellVolumeOk | SaleFail> {
  const t = T(input.locale);
  try {
    return await db.$transaction(async (tx) => {
      // S2-conc: пессимистический замок на строку партии ДО чтения счётчиков —
      // сериализует все операции, меняющие свободный остаток (§3), исключая
      // межоперационный oversell (продажа vs выделение/прямой бой).
      await lockBatchForUpdate(tx, input.batchId);
      const now = new Date();
      const actor = await loadActor(tx, input.managerId, input.locale);
      const customerName = validateCustomer(input.customerName, input.locale);
      const price = validatePrice(input.price, input.locale);
      const customerContact = input.customerContact?.trim() || null;
      const payment = validateSalePayment(input, price, customerContact);
      const batch = await loadBatchForVolume(tx, input.batchId, input.locale);
      const rawFree = batchFreeRemainder(batch);
      // ТЗ №19 B1 — у смешанной партии путь «объём из партии» закрыт: продажа
      // не может обойти узор (иначе остатки узоров снова разойдутся с партией).
      const locations = await loadBatchStockLocations(tx, batch.id);
      if ((await tx.batchPattern.count({ where: { batchId: batch.id } })) > 0) {
        throw new SaleLogicError({
          code: "INVALID_INPUT",
          message:
            t.pickPattern,
        });
      }
      const qtySlabs = input.qtySlabs ?? null;
      const unitAreaM2 = homogeneousUnitAreaM2(batch);
      // §2 п.4 (QA D): продажа «только м²» уносит плиты с мест (floor(м²/S)),
      // но slabsSoldDirect не трогает — охрана считает плиты не больше
      // floor(свободно м² / S). Раньше после «10 м²» из 4 плит по 5 м² проходила
      // продажа всех 4 плит (площадь молча срезалась до остатка).
      const free = physicalBatchFree(rawFree, [], unitAreaM2);
      // ТЗ №21 А1 — продажа плитами списывает и площадь (как у узора, §2 п.4):
      // N × площадь плиты, усечение до 3 знаков, не больше свободной площади.
      // Раньше площадь партии при продаже плитами не уменьшалась.
      const qtyAreaM2 =
        input.qtyAreaM2 ??
        (qtySlabs !== null && qtySlabs > 0
          ? areaForHomogeneousSlabs(qtySlabs, unitAreaM2, free.areaFreeM2)
          : null);
      const plan = planVolumeLines({
        batchPatternId: null,
        patternLabel: null,
        locations,
        qtySlabs,
        qtyAreaM2,
        unitAreaM2,
        preferredLocationId: input.batchLocationId ?? null,
      });
      return executeVolumeSale(tx, {
        actor,
        batch,
        free,
        qtySlabs,
        qtyAreaM2,
        customerName,
        customerContact,
        price,
        wholeBatch: false,
        now,
        payment,
        clientId: input.clientId,
        siteId: input.siteId,
        shipmentPlan: input.shipmentPlan ?? null,
        consumeReservationId: input.consumeReservationId ?? null,
        locale: input.locale,
        shipmentLines: plan.lines,
        locationTakes: [{ allocations: plan.allocations, unitAreaM2 }],
      });
    });
  } catch (e) {
    if (e instanceof SaleLogicError) return { ok: false, error: e.saleError };
    throw e;
  }
}

export interface SellPatternVolumeInput extends SalePaymentFields, SaleClientFields {
  batchPatternId: string;
  qtySlabs?: number | null;
  qtyAreaM2?: number | null;
  customerName: string;
  customerContact?: string | null;
  price?: number | null;
  managerId: string;
  /** W1-T1: явное согласие закрыть СВОЮ бронь этой продажей (id брони). */
  consumeReservationId?: string | null;
  /** ТЗ №19 B1 — из какого места узора брать (если узор лежит в нескольких). */
  batchLocationId?: string | null;
}

/**
 * ТЗ №3 фаза 4 — продажа объёма ИЗ УЗОР-подгруппы (B2C). Как sellBatchVolume, но
 * дополнительно: проверяет остаток узора (checkPatternSaleGuard) и синхронно
 * инкрементит счётчики узора вместе с batch.slabsSoldDirect (executeVolumeSale с
 * pattern) — единый остаток. SaleRecord несёт batchPatternId.
 */
export async function sellPatternVolume(
  input: SellPatternVolumeInput,
): Promise<SellVolumeOk | SaleFail> {
  const t = T(input.locale);
  try {
    return await db.$transaction(async (tx) => {
      // Узор грузим ПЕРВЫМ — узнаём его batchId, затем лочим партию (как batch-volume).
      const pat = await tx.batchPattern.findUnique({
        where: { id: input.batchPatternId },
        select: {
          id: true,
          batchId: true,
          slabsCount: true,
          slabsSold: true,
          areaM2: true,
          areaSoldM2: true,
        },
      });
      if (!pat) {
        throw new SaleLogicError({
          code: "NOT_FOUND",
          message: t.patternNotFound,
        });
      }
      await lockBatchForUpdate(tx, pat.batchId);
      const now = new Date();
      const actor = await loadActor(tx, input.managerId, input.locale);
      const customerName = validateCustomer(input.customerName, input.locale);
      const price = validatePrice(input.price, input.locale);
      const customerContact = input.customerContact?.trim() || null;
      const payment = validateSalePayment(input, price, customerContact);
      const batch = await loadBatchForVolume(tx, pat.batchId, input.locale);
      const free = batchFreeRemainder(batch);
      // ТЗ №19 §D — единый остаток узора (продажи + выделенные плиты + бой +
      // брони/образцы узора) — то же число, что видят карточка, бронь, разбить.
      const ps = (await loadPatternStock(tx, [pat.batchId], now)).get(pat.id);
      if (!ps) {
        throw new SaleLogicError({
          code: "NOT_FOUND",
          message: t.patternNotFound,
        });
      }
      const qtySlabs = input.qtySlabs ?? null;
      // §2 п.4 — площадь списывается вместе с плитами: 2 пл. × 4,48 = 8,96 м².
      const qtyAreaM2 =
        input.qtyAreaM2 ??
        (qtySlabs !== null && qtySlabs > 0
          ? areaForSlabs(ps, qtySlabs, ps.areaFreeM2)
          : null);
      const patternErr = checkPatternAvailable(
        ps,
        qtySlabs !== null && qtySlabs > 0 ? qtySlabs : null,
        qtyAreaM2 !== null && qtyAreaM2 > 0 ? qtyAreaM2 : null,
        releasedForPattern(batch, input.consumeReservationId, ps.id),
        input.locale,
      );
      if (patternErr) {
        throw new SaleLogicError({ code: "INSUFFICIENT_REMAINDER", message: patternErr });
      }
      const plan = planVolumeLines({
        batchPatternId: ps.id,
        patternLabel: ps.description,
        locations: ps.locations,
        qtySlabs,
        qtyAreaM2,
        unitAreaM2: ps.unitAreaM2,
        preferredLocationId: input.batchLocationId ?? null,
      });
      return executeVolumeSale(tx, {
        actor,
        batch,
        free,
        qtySlabs,
        qtyAreaM2,
        customerName,
        customerContact,
        price,
        wholeBatch: false,
        now,
        payment,
        clientId: input.clientId,
        siteId: input.siteId,
        shipmentPlan: input.shipmentPlan ?? null,
        consumeReservationId: input.consumeReservationId ?? null,
        locale: input.locale,
        pattern: patternCounters(ps),
        shipmentLines: plan.lines,
        locationTakes: [{ allocations: plan.allocations, unitAreaM2: ps.unitAreaM2 }],
      });
    });
  } catch (e) {
    if (e instanceof SaleLogicError) return { ok: false, error: e.saleError };
    throw e;
  }
}

export interface SellWholeBatchInput extends SalePaymentFields, SaleClientFields {
  batchId: string;
  customerName: string;
  customerContact?: string | null;
  price?: number | null;
  managerId: string;
  /** W1-T1: явное согласие закрыть СВОЮ бронь этой продажей (id брони). */
  consumeReservationId?: string | null;
}

/**
 * «Партию выкупили оптом целиком» (TZ §7.6) — ОДНО действие: весь текущий
 * свободный остаток уходит в slabsSoldDirect/areaSoldDirectM2, плиты НЕ
 * создаются (ADR-004). Один SaleRecord + один AuditLog(SALE).
 */
export async function sellWholeBatch(
  input: SellWholeBatchInput,
): Promise<SellVolumeOk | SaleFail> {
  try {
    return await db.$transaction(async (tx) => {
      // S2-conc: замок на строку партии ДО чтения счётчиков (см. sellBatchVolume).
      await lockBatchForUpdate(tx, input.batchId);
      const now = new Date();
      const actor = await loadActor(tx, input.managerId, input.locale);
      const customerName = validateCustomer(input.customerName, input.locale);
      const price = validatePrice(input.price, input.locale);
      const customerContact = input.customerContact?.trim() || null;
      const payment = validateSalePayment(input, price, customerContact);
      const batch = await loadBatchForVolume(tx, input.batchId, input.locale);
      // §2 п.4 (QA D): плиты, ушедшие продажей «только м²», не продаются второй
      // раз «целиком» — однородная партия: floor(м²/S), смешанная: минус то, что
      // узоры уже потеряли по площади (иначе — фантом «не разнесено»).
      const stock = patternsOfBatch(await loadPatternStock(tx, [batch.id], now), batch.id);
      const free = physicalBatchFree(
        batchFreeRemainder(batch),
        stock,
        homogeneousUnitAreaM2(batch),
      );
      // W1-T1: «целиком» = весь остаток БЕЗ занятого бронями/образцами.
      // Раньше qty = весь free, а свои брони молча гасились; теперь hold'ы
      // (кроме явно погашаемой своей) остаются в силе и в выкуп не входят.
      const { holds } = resolveVolumeSaleHolds({
        reservations: mapReservationRows(batch, input.locale),
        samples: batch.samples.map((s) => ({
          qtySlabs: s.qtySlabs,
          qtyAreaM2: toNum(s.qtyAreaM2),
        })),
        actorId: actor.id,
        consumeReservationId: input.consumeReservationId ?? null,
        now,
        locale: input.locale,
      });
      const whole = computeWholeBatchSale({
        slabsFree:
          free.slabsFree === null ? null : free.slabsFree - holds.totalSlabs,
        areaFreeM2:
          free.areaFreeM2 === null
            ? null
            : free.areaFreeM2 - holds.totalAreaM2,
      }, input.locale);
      if (!whole.ok) throw new SaleLogicError(whole.error);
      const split = await planWholeBatchSplit(
        tx,
        batch,
        stock,
        whole,
        input.consumeReservationId,
        input.locale,
      );
      return executeVolumeSale(tx, {
        actor,
        batch,
        free,
        qtySlabs: whole.qtySlabs,
        qtyAreaM2: whole.qtyAreaM2,
        customerName,
        customerContact,
        price,
        wholeBatch: true,
        now,
        payment,
        clientId: input.clientId,
        siteId: input.siteId,
        shipmentPlan: input.shipmentPlan ?? null,
        consumeReservationId: input.consumeReservationId ?? null,
        locale: input.locale,
        ...split,
      });
    });
  } catch (e) {
    if (e instanceof SaleLogicError) return { ok: false, error: e.saleError };
    throw e;
  }
}

/**
 * ТЗ №19 B1 — «Выкупить целиком»: смешанная партия списывает КАЖДЫЙ узор его
 * доступным остатком (и каждое его место); однородная — все места партии.
 * Объём сверх суммы узоров (legacy-движения до ТЗ №19) — строкой «не разнесено».
 */
async function planWholeBatchSplit(
  tx: Prisma.TransactionClient,
  batch: BatchForVolume,
  stock: readonly PatternStock[],
  whole: { qtySlabs: number | null; qtyAreaM2: number | null },
  consumeReservationId: string | null | undefined,
  locale: Locale = "ru",
): Promise<{
  patternParts?: { pattern: PatternForSale; qtySlabs: number | null; qtyAreaM2: number | null }[];
  shipmentLines: VolumeShipmentLine[];
  locationTakes: { allocations: LocationAllocation[]; unitAreaM2: number }[];
}> {
  const t = T(locale);
  if (stock.length === 0) {
    const unitAreaM2 = homogeneousUnitAreaM2(batch);
    const plan = planVolumeLines({
      batchPatternId: null,
      patternLabel: null,
      locations: await loadBatchStockLocations(tx, batch.id),
      qtySlabs: whole.qtySlabs,
      qtyAreaM2: whole.qtyAreaM2,
      unitAreaM2,
    });
    return {
      shipmentLines: plan.lines,
      locationTakes: [{ allocations: plan.allocations, unitAreaM2 }],
    };
  }

  const patternParts: { pattern: PatternForSale; qtySlabs: number | null; qtyAreaM2: number | null }[] = [];
  const shipmentLines: VolumeShipmentLine[] = [];
  const locationTakes: { allocations: LocationAllocation[]; unitAreaM2: number }[] = [];
  let sumSlabs = 0;
  let sumArea = 0;
  for (const ps of stock) {
    const rel = releasedForPattern(batch, consumeReservationId, ps.id);
    const s = Math.max(0, ps.slabsFree - (ps.hold.slabs - rel.slabs));
    const a =
      Math.floor(Math.max(0, ps.areaFreeM2 - (ps.hold.areaM2 - rel.areaM2)) * 1000) / 1000;
    const qtySlabs = whole.qtySlabs !== null && s > 0 ? s : null;
    const qtyAreaM2 = whole.qtyAreaM2 !== null && a > 0 ? a : null;
    if (qtySlabs === null && qtyAreaM2 === null) continue;
    patternParts.push({ pattern: patternCounters(ps), qtySlabs, qtyAreaM2 });
    const plan = planVolumeLines({
      batchPatternId: ps.id,
      patternLabel: ps.description,
      locations: ps.locations,
      qtySlabs,
      qtyAreaM2,
      unitAreaM2: ps.unitAreaM2,
    });
    shipmentLines.push(...plan.lines);
    locationTakes.push({ allocations: plan.allocations, unitAreaM2: ps.unitAreaM2 });
    sumSlabs += qtySlabs ?? 0;
    sumArea += qtyAreaM2 ?? 0;
  }
  const extraSlabs = whole.qtySlabs === null ? 0 : whole.qtySlabs - sumSlabs;
  const extraArea = whole.qtyAreaM2 === null ? 0 : round3(whole.qtyAreaM2 - sumArea);
  if (extraSlabs < 0 || extraArea < -0.001) {
    throw new SaleLogicError({
      code: "CONFLICT",
      message:
        t.patternsMismatch,
    });
  }
  if (extraSlabs > 0 || extraArea > 0.0005) {
    shipmentLines.push({
      batchPatternId: null,
      patternLabel: null,
      qtyOrderedSlabs: extraSlabs > 0 ? extraSlabs : null,
      qtyOrderedAreaM2: extraArea > 0.0005 ? extraArea : null,
      locationSnapshot: "не разнесено по узорам",
    });
  }
  return { patternParts, shipmentLines, locationTakes };
}

// ─────────────────── ВОЗВРАТ от клиента (TZ §4.3) — транзакции ───────────────────

export interface ReturnSaleInput {
  saleRecordId: string;
  managerId: string;
  /** ТЗ №20 F — способ возврата денег клиенту (по умолчанию наличные). */
  method?: PayMethod;
  /** ТЗ №20 F — куда камень (объёмная продажа). */
  destination?: ReturnDestination;
  reason?: string | null;
  /** Язык сообщений об ошибках (по умолчанию русский). */
  locale?: Locale;
}

export interface ReturnSaleOk {
  ok: true;
  saleId: string;
  targetType: "SLAB" | "PIECE" | "BATCH_VOLUME";
  /** Возвращённая единица (для SLAB/PIECE) — её нужно «проверить» → в наличие. */
  slabId: string | null;
  pieceId: string | null;
  batchId: string | null;
  /** ТЗ №20 F — объёмная продажа: сколько вернулось сразу / ждёт приёма складом. */
  immediateSlabs?: number;
  immediateAreaM2?: number;
  pendingSlabs?: number;
  pendingAreaM2?: number;
}

/**
 * Возврат от клиента (TZ §4.3) — ОДНА транзакция, реверс продажи:
 *  • SLAB/PIECE: условный UPDATE SOLD → RETURNED + needsCheck=true (единица
 *    требует проверки перед возвратом в наличие; §3-остаток пересчитается сам
 *    по статусу). 0 строк ⇒ единица уже не «продан» (разбита/возвращена) —
 *    CANNOT_RETURN.
 *  • BATCH_VOLUME (ТЗ №20 F, sale-returns.ts): весь ОСТАТОК продажи (за вычетом
 *    частичных возвратов). Неотгруженное — сразу в остаток (узор и место),
 *    отгруженное — ждёт приёма складом в «Отгрузках» (раздел 1 ТЗ №20:
 *    «продано 2, отгружено 1, полный возврат»).
 * Менеджер — только по своим продажам (ТЗ №20 §15).
 * Идемпотентность: returnedAt на SaleRecord ставится условно (WHERE returnedAt
 * IS NULL); 0 строк ⇒ параллельный/повторный возврат — ALREADY_RETURNED.
 * Пишет AuditLog(RETURN) той же транзакцией (§1.10).
 */
export async function returnSale(
  input: ReturnSaleInput,
): Promise<ReturnSaleOk | SaleFail> {
  const t = T(input.locale);
  try {
    return await db.$transaction(async (tx) => {
      const actor = await loadActor(tx, input.managerId, input.locale);
      const now = new Date();

      const sale = await tx.saleRecord.findUnique({
        where: { id: input.saleRecordId },
        select: {
          id: true,
          managerId: true,
          price: true,
          targetType: true,
          slabId: true,
          pieceId: true,
          batchId: true,
          batchPatternId: true,
          qtySlabs: true,
          qtyAreaM2: true,
          returnedAt: true,
          paymentMethod: true,
          currency: true,
        },
      });
      if (!sale) {
        throw new SaleLogicError({ code: "NOT_FOUND", message: t.saleNotFound });
      }

      const decision = decideReturn({
        actingRole: actor.role,
        canSell: actor.canSell,
        alreadyReturned: sale.returnedAt !== null,
        locale: input.locale,
      });
      if (!decision.ok) throw new SaleLogicError(decision.error);
      const access = decideReturnAccess({
        actingRole: actor.role,
        canSell: actor.canSell,
        actingUserId: actor.id,
        saleManagerId: sale.managerId,
        locale: input.locale,
      });
      if (!access.ok) throw new SaleLogicError(access.error);

      if (sale.targetType === "BATCH_VOLUME") {
        // ТЗ №20 F — та же логика, что у частичного возврата: «вернуть всё».
        const r = await returnVolumeInTx(tx, {
          saleId: sale.id,
          actor: { id: actor.id, role: actor.role, canSell: actor.canSell },
          opts: {
            qtySlabs: null,
            qtyAreaM2: null,
            refundCents: null,
            method: input.method ?? "CASH",
            destination: input.destination ?? "SAME_PATTERN",
            reason: input.reason ?? null,
            full: true,
          },
          now,
          locale: input.locale,
        });
        return {
          ok: true as const,
          saleId: sale.id,
          targetType: sale.targetType,
          slabId: null,
          pieceId: null,
          batchId: r.batchId,
          immediateSlabs: r.immediateSlabs,
          immediateAreaM2: r.immediateAreaM2,
          pendingSlabs: r.pendingSlabs,
          pendingAreaM2: r.pendingAreaM2,
        };
      }

      // Идемпотентность: условная пометка returnedAt (гонка/повтор → 0 строк).
      const marked = await tx.saleRecord.updateMany({
        where: { id: sale.id, returnedAt: null },
        data: {
          returnedAt: now,
          ...(sale.price !== null ? { returnedAmount: sale.price } : {}),
        },
      });
      if (marked.count === 0) {
        throw new SaleLogicError({
          code: "ALREADY_RETURNED",
          message: t.returnRace,
        });
      }

      // ТЗ №20 F — остаток долга до отмены (для записи возврата).
      const debtBefore = await tx.debt.findUnique({
        where: { saleRecordId: sale.id },
        select: { status: true, amount: true, repaidAmount: true },
      });
      const debtLeftCents =
        debtBefore?.status === "ACTIVE" ? debtRemainingCents(debtBefore) : 0;
      // TZ №9 — credit sale: close ACTIVE debt (REPAID left as REPAID).
      const debtCancel = await cancelDebtForReturnedSale(tx, {
        saleRecordId: sale.id,
        actorId: actor.id,
        now,
      });

      // ТЗ №20 A §2.5 — платежи остаются в истории; возврат денег клиенту —
      // отдельная запись на всё, что он фактически заплатил.
      const paidBack = await netPaidCents(tx, sale.id);
      if (paidBack > 0 && sale.currency) {
        await recordRefundInTx(tx, {
          saleId: sale.id,
          amountCents: paidBack,
          currency: sale.currency,
          method: input.method ?? "CASH",
          paidAt: now,
          actorId: actor.id,
          comment: "возврат продажи",
        });
      }
      // ТЗ №20 F — запись возврата (деньги; камень — через «проверено → в наличии»).
      const cashBack = paidBack > 0 && sale.currency ? paidBack : 0;
      await tx.saleReturn.create({
        data: {
          saleRecordId: sale.id,
          refundAmount: ((debtLeftCents + cashBack) / 100).toFixed(2),
          debtReduction: (debtLeftCents / 100).toFixed(2),
          cashRefund: (cashBack / 100).toFixed(2),
          method: cashBack > 0 ? (input.method ?? "CASH") : null,
          reason: input.reason?.trim().slice(0, 500) || null,
          isFull: true,
          parts: [],
          createdById: actor.id,
        },
      });

      // TZ №15 — cancel OPEN shipment task (stock reverse below is independent).
      await cancelOpenShipmentForSale(tx, sale.id, now);

      if (sale.targetType === "SLAB" || sale.targetType === "PIECE") {
        const unitId = sale.targetType === "SLAB" ? sale.slabId : sale.pieceId;
        if (!unitId) {
          // CHECK-constraint гарантирует наличие FK; защита от рассинхрона.
          throw new SaleLogicError({ code: "NOT_FOUND", message: t.saleStoneNotFound });
        }
        // Условный реверс SOLD → RETURNED (§2, обратный переход). 0 строк ⇒
        // единица уже не «продан» (разбита/возвращена) — реверс невозможен.
        const where = { id: unitId, status: "SOLD" as const };
        const data = { status: "RETURNED" as const, needsCheck: true };
        const reversed =
          sale.targetType === "SLAB"
            ? await tx.slab.updateMany({ where, data })
            : await tx.piece.updateMany({ where, data });
        if (reversed.count === 0) {
          throw new SaleLogicError({
            code: "CANNOT_RETURN",
            message:
              t.cannotReturn,
          });
        }
      }

      const entityType =
        sale.targetType === "SLAB"
          ? "Slab"
          : sale.targetType === "PIECE"
            ? "Piece"
            : "Batch";
      const entityId =
        sale.targetType === "SLAB"
          ? sale.slabId!
          : sale.targetType === "PIECE"
            ? sale.pieceId!
            : sale.batchId!;

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "RETURN",
          entityType,
          entityId,
          payload: {
            saleId: sale.id,
            targetType: sale.targetType,
            qtySlabs: sale.qtySlabs,
            qtyAreaM2: sale.qtyAreaM2 === null ? null : Number(sale.qtyAreaM2.toString()),
            needsCheck: true,
            paymentMethod: sale.paymentMethod,
            debtCancelOutcome: debtCancel.outcome,
            debtId: debtCancel.debtId,
          },
        },
      });

      return {
        ok: true as const,
        saleId: sale.id,
        targetType: sale.targetType,
        slabId: sale.slabId,
        pieceId: sale.pieceId,
        batchId: sale.batchId,
      };
    });
  } catch (e) {
    if (e instanceof SaleLogicError) return { ok: false, error: e.saleError };
    if (e instanceof ReturnLogicError) return { ok: false, error: e.saleError };
    throw e;
  }
}

export interface ConfirmReturnedUnitInput {
  targetType: "SLAB" | "PIECE";
  unitId: string;
  managerId: string;
  /** Язык сообщений об ошибках (по умолчанию русский). */
  locale?: Locale;
}

export interface ConfirmReturnedUnitOk {
  ok: true;
  unitId: string;
  targetType: "SLAB" | "PIECE";
}

/**
 * «Проверено → в наличии» (TZ §4.3): вернувшаяся единица прошла проверку —
 * RETURNED + needsCheck снимаются, единица снова AVAILABLE. Условный UPDATE
 * WHERE status = RETURNED (0 строк ⇒ уже не в возврате — NOT_RETURNED). Прямой
 * путь RETURNED → AVAILABLE существует ТОЛЬКО здесь (в обход проверки нельзя).
 *
 * TZ №9 / QA #3: does NOT touch Debt. Money was already settled in returnSale
 * (cancelDebtForReturnedSale). Cancelling again here would corrupt the ledger.
 */
export async function confirmReturnedUnit(
  input: ConfirmReturnedUnitInput,
): Promise<ConfirmReturnedUnitOk | SaleFail> {
  const t = T(input.locale);
  try {
    return await db.$transaction(async (tx) => {
      const actor = await loadActor(tx, input.managerId, input.locale);

      const unit =
        input.targetType === "SLAB"
          ? await tx.slab.findUnique({
              where: { id: input.unitId },
              select: { id: true, status: true },
            })
          : await tx.piece.findUnique({
              where: { id: input.unitId },
              select: { id: true, status: true },
            });
      if (!unit) {
        throw new SaleLogicError({ code: "NOT_FOUND", message: t.stoneNotFound });
      }

      const decision = decideConfirmReturn({
        actingRole: actor.role,
        canSell: actor.canSell,
        unitStatus: unit.status,
        locale: input.locale,
      });
      if (!decision.ok) throw new SaleLogicError(decision.error);

      const where = { id: unit.id, status: "RETURNED" as const };
      const data = { status: "AVAILABLE" as const, needsCheck: false };
      const updated =
        input.targetType === "SLAB"
          ? await tx.slab.updateMany({ where, data })
          : await tx.piece.updateMany({ where, data });
      if (updated.count === 0) {
        throw new SaleLogicError({
          code: "NOT_RETURNED",
          message: t.notReturnedRace,
        });
      }

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "STATUS_CHANGE",
          entityType: input.targetType === "SLAB" ? "Slab" : "Piece",
          entityId: unit.id,
          payload: {
            from: "RETURNED",
            to: "AVAILABLE",
            needsCheck: false,
            checked: true, // проверка после возврата подтверждена
          },
        },
      });

      return { ok: true as const, unitId: unit.id, targetType: input.targetType };
    });
  } catch (e) {
    if (e instanceof SaleLogicError) return { ok: false, error: e.saleError };
    throw e;
  }
}
