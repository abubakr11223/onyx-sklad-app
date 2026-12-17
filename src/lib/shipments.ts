// TZ №15 — SALE (slice 1) + SAMPLE (slice 2) shipments.
// Stock / Sample row leave free stock at commercial TX (sale or issueSample).
// Confirm records physical hand-over only — never UnitStatus, never Sample create.

import { stoneSlabName } from "@/lib/slab-name";
import type { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { capabilitiesForUser } from "@/lib/permissions";
import { THICKNESS_UNKNOWN_LABEL, formatArea2, formatGabarit, thicknessToNumber } from "@/lib/dimensions";
import {
  parseTashkentDayEnd,
  parseTashkentDayStart,
} from "@/lib/sale-history";
import {
  formatTashkentDate,
  formatTashkentDateTime,
  todayTashkentISO,
} from "@/lib/datetime";
import type { Locale } from "@/lib/i18n/locale";
import { countRu } from "@/lib/list-summary";
import otgruzki from "@/i18n/otgruzki";

type Db = PrismaClient | Prisma.TransactionClient;

export type DerivedShipmentStatus = "OPEN" | "PARTIAL" | "DONE" | "CANCELLED";

/** ТЗ №20 B — плановая отгрузка. */
export type ShipmentPlanInput = {
  plannedAt: Date | null;
  plannedHasTime: boolean;
  deliveryMode: "PICKUP" | "DELIVERY" | null;
};

export type ShipmentLineInput = {
  targetType: "SLAB" | "PIECE" | "BATCH_VOLUME";
  slabId?: string | null;
  pieceId?: string | null;
  batchId?: string | null;
  qtyOrderedSlabs?: number | null;
  qtyOrderedAreaM2?: number | null;
  locationSnapshot?: string | null;
  /** ТЗ №19 C1 — узор и место, откуда брать (возврат — туда же). */
  batchPatternId?: string | null;
  batchLocationId?: string | null;
};

function lineCreateData(line: ShipmentLineInput) {
  return {
    targetType: line.targetType,
    slabId: line.slabId ?? null,
    pieceId: line.pieceId ?? null,
    batchId: line.batchId ?? null,
    batchPatternId: line.batchPatternId ?? null,
    batchLocationId: line.batchLocationId ?? null,
    qtyOrderedSlabs:
      line.targetType === "BATCH_VOLUME" ? (line.qtyOrderedSlabs ?? null) : 1,
    qtyOrderedAreaM2:
      line.targetType === "BATCH_VOLUME" && line.qtyOrderedAreaM2 != null
        ? line.qtyOrderedAreaM2.toFixed(3)
        : null,
    qtyShippedSlabs: 0,
    qtyShippedAreaM2: 0,
    locationSnapshot: line.locationSnapshot ?? null,
  };
}

const AREA_EPS = 1e-6;

/** Queue / badge: OPEN or PARTIAL still needs warehouse hand-over. */
export function shipmentAwaitsWarehouse(
  shipment: {
    cancelledAt: Date | null;
    completedAt: Date | null;
    lines: Array<{
      targetType: string;
      qtyOrderedSlabs: number | null;
      qtyOrderedAreaM2: number | null;
      qtyShippedSlabs: number;
      qtyShippedAreaM2: number;
    }>;
  } | null,
): boolean {
  const s = deriveShipmentStatus(shipment);
  return s === "OPEN" || s === "PARTIAL";
}

/** Pure: line fully shipped? Units: ordered 1 / shipped ≥1; volume: shipped ≥ ordered. */
export function lineIsFullyShipped(line: {
  targetType: string;
  qtyOrderedSlabs: number | null;
  qtyOrderedAreaM2: number | null;
  qtyShippedSlabs: number;
  qtyShippedAreaM2: number;
}): boolean {
  if (line.targetType === "SLAB" || line.targetType === "PIECE") {
    // Unit line: ordered as 1 slab conceptually
    return line.qtyShippedSlabs >= 1;
  }
  const oS = line.qtyOrderedSlabs ?? 0;
  const oA = line.qtyOrderedAreaM2 ?? 0;
  const sS = line.qtyShippedSlabs;
  const sA = line.qtyShippedAreaM2;
  const slabsDone = oS <= 0 || sS >= oS;
  const areaDone = oA <= 0 || sA + AREA_EPS >= oA;
  return slabsDone && areaDone;
}

/** Pure derived status (design §2.4). Legacy null shipment → DONE. */
export function deriveShipmentStatus(
  shipment: {
    cancelledAt: Date | null;
    completedAt: Date | null;
    lines: Array<{
      targetType: string;
      qtyOrderedSlabs: number | null;
      qtyOrderedAreaM2: number | null;
      qtyShippedSlabs: number;
      qtyShippedAreaM2: number;
    }>;
  } | null,
): DerivedShipmentStatus {
  if (!shipment) return "DONE"; // grandfather legacy sales
  if (shipment.cancelledAt) return "CANCELLED";
  if (shipment.completedAt) return "DONE";
  const anyShipped = shipment.lines.some(
    (l) =>
      l.qtyShippedSlabs > 0 ||
      (l.qtyShippedAreaM2 != null && l.qtyShippedAreaM2 > AREA_EPS),
  );
  if (shipment.lines.length > 0 && shipment.lines.every(lineIsFullyShipped)) {
    return "DONE";
  }
  if (anyShipped) return "PARTIAL";
  return "OPEN";
}

export function shipmentStatusLabelRu(s: DerivedShipmentStatus): string {
  return shipmentStatusLabel(s, "ru");
}

/** Подпись статуса задачи на языке интерфейса (src/i18n/otgruzki.ts). */
export function shipmentStatusLabel(
  s: DerivedShipmentStatus,
  locale: Locale = "ru",
): string {
  return otgruzki[locale].status[s];
}

/** Габарит «120×60×2 см» → «… sm» на узбекском (единица — из dimensions). */
function gabaritLoc(g: string, locale: Locale): string {
  return locale === "uz" ? g.replace(/ см$/, " sm") : g;
}

/**
 * Create OPEN SALE shipment + line(s) in the same TX as SaleRecord.
 * Does NOT touch UnitStatus / sold counters.
 */
export async function createSaleShipment(
  tx: Db,
  args: {
    saleRecordId: string;
    managerId: string;
    clientId?: string | null;
    siteId?: string | null;
    note?: string | null;
    /** ТЗ №20 B — когда клиент заберёт и как (необязательно). */
    plan?: ShipmentPlanInput | null;
  } & (
    | { line: ShipmentLineInput; lines?: never }
    /** ТЗ №19 C1 — продажа затронула два узора/места → две строки в одной задаче. */
    | { lines: ShipmentLineInput[]; line?: never }
  ),
): Promise<{ shipmentId: string }> {
  const lines = args.lines ?? [args.line];
  const shipment = await tx.shipment.create({
    data: {
      kind: "SALE",
      saleRecordId: args.saleRecordId,
      managerId: args.managerId,
      clientId: args.clientId?.trim() || null,
      siteId: args.siteId?.trim() || null,
      note: args.note?.trim() || null,
      plannedAt: args.plan?.plannedAt ?? null,
      plannedHasTime: args.plan?.plannedHasTime ?? false,
      deliveryMode: args.plan?.deliveryMode ?? null,
      lines:
        lines.length === 1
          ? { create: lineCreateData(lines[0]) }
          : { create: lines.map(lineCreateData) },
    },
    select: { id: true },
  });
  return { shipmentId: shipment.id };
}

/**
 * Create OPEN SHOWROOM shipment + line in the same TX as AVAILABLE→SHOWROOM.
 * Confirm is physical move only — does NOT change UnitStatus again.
 */
export async function createShowroomShipment(
  tx: Db,
  args: {
    managerId: string;
    note?: string | null;
    line: ShipmentLineInput;
  },
): Promise<{ shipmentId: string }> {
  const line = args.line;
  const shipment = await tx.shipment.create({
    data: {
      kind: "SHOWROOM",
      managerId: args.managerId,
      note: args.note?.trim() || null,
      lines: {
        create: {
          targetType: line.targetType,
          slabId: line.slabId ?? null,
          pieceId: line.pieceId ?? null,
          batchId: null,
          qtyOrderedSlabs: 1,
          qtyOrderedAreaM2: null,
          qtyShippedSlabs: 0,
          qtyShippedAreaM2: 0,
          locationSnapshot: line.locationSnapshot ?? null,
        },
      },
    },
    select: { id: true },
  });
  return { shipmentId: shipment.id };
}

/**
 * Create OPEN SAMPLE shipment + line in the same TX as Sample.create.
 * Does NOT create/update Sample — issueSample is the single Sample writer (design §4.4).
 * Does NOT touch UnitStatus (already SAMPLE / volume hold at issue).
 */
export async function createSampleShipment(
  tx: Db,
  args: {
    sampleId: string;
    managerId: string;
    clientId?: string | null;
    note?: string | null;
    line: ShipmentLineInput;
  },
): Promise<{ shipmentId: string }> {
  const line = args.line;
  const shipment = await tx.shipment.create({
    data: {
      kind: "SAMPLE",
      sampleId: args.sampleId,
      managerId: args.managerId,
      clientId: args.clientId?.trim() || null,
      note: args.note?.trim() || null,
      lines: { create: lineCreateData(line) },
    },
    select: { id: true },
  });
  return { shipmentId: shipment.id };
}

/** Cancel OPEN shipment when sale is returned (minimal Slice 1). */
export async function cancelOpenShipmentForSale(
  tx: Db,
  saleRecordId: string,
  now: Date = new Date(),
): Promise<boolean> {
  return cancelOpenShipmentByKey(tx, { saleRecordId }, now);
}

/** Cancel OPEN SAMPLE shipment when sample is returned (Slice 2). */
export async function cancelOpenShipmentForSample(
  tx: Db,
  sampleId: string,
  now: Date = new Date(),
): Promise<boolean> {
  return cancelOpenShipmentByKey(tx, { sampleId }, now);
}

async function cancelOpenShipmentByKey(
  tx: Db,
  key: { saleRecordId: string } | { sampleId: string },
  now: Date,
): Promise<boolean> {
  const ship = await tx.shipment.findUnique({
    where: key,
    select: {
      id: true,
      cancelledAt: true,
      completedAt: true,
      lines: {
        select: {
          qtyShippedSlabs: true,
          qtyShippedAreaM2: true,
        },
      },
    },
  });
  if (!ship || ship.cancelledAt || ship.completedAt) return false;
  const anyShipped = ship.lines.some(
    (l) =>
      l.qtyShippedSlabs > 0 ||
      Number(l.qtyShippedAreaM2.toString()) > AREA_EPS,
  );
  // Partial already shipped: still cancel the task header (stock reverse is commercial path).
  void anyShipped;
  const res = await tx.shipment.updateMany({
    where: { id: ship.id, cancelledAt: null },
    data: { cancelledAt: now },
  });
  return res.count > 0;
}

export type ShipmentErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "ALREADY_DONE"
  | "CANCELLED"
  | "INVALID_QTY"
  | "CONFLICT";

export class ShipmentError extends Error {
  constructor(
    public readonly code: ShipmentErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Текст ошибки неверного количества (тот же — в словаре otgruzki.domain.badQty). */
export const SHIP_BAD_QTY =
  "Неверное количество: плиты — целым числом, м² — числом больше нуля";

/**
 * «Отгрузить часть» — разбор поля формы. Пусто → null (поле не заполнено,
 * «весь остаток»). Всё, что не неотрицательное десятичное число («abc», «-1»,
 * «1e3»), → NaN: домен такое отвергает, а НЕ принимает за «весь остаток».
 * Запятая — как точка («1,5»).
 */
export function parseShipQtyInput(raw: string | null | undefined): number | null {
  const s = (raw ?? "").replace(/\s/g, "");
  if (!s) return null;
  if (!/^\d+([.,]\d+)?$/.test(s)) return Number.NaN;
  return Number(s.replace(",", "."));
}

/**
 * Проверка запрошенного количества: null/undefined — поле пустое (можно);
 * иначе плиты — целое > 0, м² — конечное > 0. Возвращает текст ошибки или null.
 */
export function shipQtyInputError(
  qtySlabs: number | null | undefined,
  qtyAreaM2: number | null | undefined,
): string | null {
  if (qtySlabs != null && !(Number.isInteger(qtySlabs) && qtySlabs > 0)) {
    return SHIP_BAD_QTY;
  }
  if (qtyAreaM2 != null && !(Number.isFinite(qtyAreaM2) && qtyAreaM2 > 0)) {
    return SHIP_BAD_QTY;
  }
  return null;
}

type ConfirmShipmentArgs = {
  shipmentId: string;
  actorId: string;
  /**
   * Volume: optional partial. BOTH omitted/null = ship all remaining.
   * Given values must be valid (slabs: integer > 0, m²: > 0) — otherwise
   * INVALID_QTY, never a silent fallback to «all remaining».
   */
  qtySlabs?: number | null;
  qtyAreaM2?: number | null;
  /**
   * ТЗ №19 C1 — продажа из двух узоров/мест: складчик отмечает каждую строку.
   * Не задано → первая не отгруженная строка (одна строка — как раньше).
   */
  lineId?: string | null;
};

/**
 * Сколько раз перечитать строку и повторить, если её параллельно изменили
 * (оптимистичная блокировка не сработала). Каждый повтор заново считает
 * остаток, поэтому параллельные частичные отгрузки складываются, но не
 * превышают заказ.
 */
const CONFIRM_MAX_ATTEMPTS = 5;

/**
 * Confirm hand-over. NEVER changes UnitStatus / batch sold counters.
 * NEVER creates, re-creates, or re-activates Sample (design §4.4 single writer).
 * Unit: full only. Volume: partial allowed, never above remaining ordered.
 */
export async function confirmShipment(
  args: ConfirmShipmentArgs,
): Promise<{ status: DerivedShipmentStatus }> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await confirmShipmentOnce(args);
    } catch (e) {
      if (
        e instanceof ShipmentError &&
        e.code === "CONFLICT" &&
        attempt < CONFIRM_MAX_ATTEMPTS
      ) {
        continue;
      }
      throw e;
    }
  }
}

async function confirmShipmentOnce(
  args: ConfirmShipmentArgs,
): Promise<{ status: DerivedShipmentStatus }> {
  return await db.$transaction(async (tx) => {
    const actor = await tx.user.findUnique({
      where: { id: args.actorId },
      select: { id: true, role: true, isActive: true, roleDefinition: { select: { baseRole: true, overrides: true, isArchived: true } } },
    });
    if (!actor?.isActive) {
      throw new ShipmentError("FORBIDDEN", "Пользователь не найден");
    }
    // T-14 — canConfirmShipment (OWNER + склад в базовой матрице) с учётом роли.
    if (!capabilitiesForUser(actor).canConfirmShipment) {
      throw new ShipmentError(
        "FORBIDDEN",
        "Отгрузку подтверждает складчик или владелец",
      );
    }

    const ship = await tx.shipment.findUnique({
      where: { id: args.shipmentId },
      select: {
        id: true,
        kind: true,
        cancelledAt: true,
        completedAt: true,
        lines: {
          select: {
            id: true,
            targetType: true,
            qtyOrderedSlabs: true,
            qtyOrderedAreaM2: true,
            qtyShippedSlabs: true,
            qtyShippedAreaM2: true,
            collectedSlabs: true,
          },
        },
      },
    });
    if (!ship) throw new ShipmentError("NOT_FOUND", "Отгрузка не найдена");
    if (ship.cancelledAt) {
      throw new ShipmentError(
        "CANCELLED",
        "Отгрузка отменена (возврат продажи/образца)",
      );
    }
    if (ship.completedAt) {
      throw new ShipmentError("ALREADY_DONE", "Уже отгружено полностью");
    }
    if (ship.lines.length === 0) {
      throw new ShipmentError("NOT_FOUND", "Нет строк отгрузки");
    }

    const now = new Date();
    // ТЗ №19 C1 — строк может быть несколько (узор × место). Выбранная или
    // первая ещё не отгруженная.
    const asLine = (l: (typeof ship.lines)[number]) => ({
      targetType: l.targetType,
      qtyOrderedSlabs: l.qtyOrderedSlabs,
      qtyOrderedAreaM2:
        l.qtyOrderedAreaM2 == null ? null : Number(l.qtyOrderedAreaM2.toString()),
      qtyShippedSlabs: l.qtyShippedSlabs,
      qtyShippedAreaM2: Number(l.qtyShippedAreaM2.toString()),
    });
    const line = args.lineId
      ? ship.lines.find((l) => l.id === args.lineId)
      : (ship.lines.find((l) => !lineIsFullyShipped(asLine(l))) ?? ship.lines[0]);
    if (!line) throw new ShipmentError("NOT_FOUND", "Строка отгрузки не найдена");
    const orderedSlabs = line.qtyOrderedSlabs ?? 0;
    const orderedArea =
      line.qtyOrderedAreaM2 == null
        ? 0
        : Number(line.qtyOrderedAreaM2.toString());
    const shippedSlabs = line.qtyShippedSlabs;
    const shippedArea = Number(line.qtyShippedAreaM2.toString());
    const remSlabs = Math.max(0, orderedSlabs - shippedSlabs);
    const remArea = Math.max(0, orderedArea - shippedArea);

    let addSlabs = 0;
    let addArea = 0;

    if (line.targetType === "SLAB" || line.targetType === "PIECE") {
      if (shippedSlabs >= 1) {
        throw new ShipmentError("ALREADY_DONE", "Единица уже отгружена");
      }
      addSlabs = 1;
    } else {
      // Неверный ввод («1,5» плиты, «-1»/«abc» м², 0) — ошибка, а не
      // «весь остаток»: отгрузку в интерфейсе не отменить.
      const bad = shipQtyInputError(args.qtySlabs, args.qtyAreaM2);
      if (bad) throw new ShipmentError("INVALID_QTY", bad);
      const reqS = args.qtySlabs ?? null;
      const reqA = args.qtyAreaM2 ?? null;
      if (reqS == null && reqA == null) {
        // Оба поля пустые — весь остаток.
        addSlabs = remSlabs;
        addArea = remArea;
      } else {
        addSlabs = reqS ?? 0;
        addArea = reqA ?? 0;
      }
      if (addSlabs <= 0 && addArea <= AREA_EPS) {
        throw new ShipmentError(
          "INVALID_QTY",
          "Укажите количество к отгрузке",
        );
      }
      if (addSlabs > remSlabs + 0 || addArea > remArea + AREA_EPS) {
        throw new ShipmentError(
          "INVALID_QTY",
          "Нельзя отгрузить больше остатка по заказу",
        );
      }
    }

    const newShippedSlabs = shippedSlabs + addSlabs;
    const newShippedArea = shippedArea + addArea;

    const updated = await tx.shipmentLine.updateMany({
      where: {
        id: line.id,
        // Optimistic lock на ОБА счётчика: у заказа по м² плиты не меняются,
        // и без м² параллельные частичные отгрузки затирали друг друга.
        qtyShippedSlabs: shippedSlabs,
        qtyShippedAreaM2: line.qtyShippedAreaM2,
        // ТЗ №20 F — частичный возврат уменьшает заказ: не отгрузить «старый» остаток.
        qtyOrderedSlabs: line.qtyOrderedSlabs,
        qtyOrderedAreaM2: line.qtyOrderedAreaM2,
      },
      data: {
        qtyShippedSlabs: newShippedSlabs,
        qtyShippedAreaM2: newShippedArea.toFixed(3),
        // Правка №40 — отгруженное больше не «собрано, ждёт выдачи».
        ...(addSlabs > 0 && line.collectedSlabs > 0
          ? { collectedSlabs: Math.max(0, line.collectedSlabs - addSlabs) }
          : {}),
      },
    });
    if (updated.count === 0) {
      throw new ShipmentError(
        "CONFLICT",
        "Отгрузку изменили параллельно — обновите страницу",
      );
    }

    const afterLine = {
      targetType: line.targetType,
      qtyOrderedSlabs: line.qtyOrderedSlabs,
      qtyOrderedAreaM2:
        line.qtyOrderedAreaM2 == null
          ? null
          : Number(line.qtyOrderedAreaM2.toString()),
      qtyShippedSlabs: newShippedSlabs,
      qtyShippedAreaM2: newShippedArea,
    };
    const allLines = ship.lines.map((l) => (l.id === line.id ? afterLine : asLine(l)));
    const fully = allLines.every(lineIsFullyShipped);
    if (fully) {
      await tx.shipment.update({
        where: { id: ship.id },
        data: { completedAt: now },
      });
    }

    // Intentionally NO tx.sample.* and NO slab/piece status writes (design §4).
    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: "SHIPMENT_CONFIRM",
        entityType: "Shipment",
        entityId: ship.id,
        payload: {
          kind: ship.kind,
          lineId: line.id,
          addSlabs,
          addArea,
          fully,
          // Explicit: confirm is physical hand-over only.
          unitStatusTouched: false,
          sampleTouched: false,
        },
      },
    });

    return {
      status: deriveShipmentStatus({
        cancelledAt: null,
        completedAt: fully ? now : null,
        lines: allLines,
      }),
    };
  });
}

export const MAX_SHIPMENTS_PAGE = 100;

export type ShipmentListItem = {
  id: string;
  status: DerivedShipmentStatus;
  statusLabel: string;
  kind: string;
  /** True when kind === SAMPLE (warehouse UI «ОБРАЗЕЦ»). */
  isSample: boolean;
  /** True when kind === SHOWROOM (warehouse UI «ШОУ-РУМ»). */
  isShowroom: boolean;
  createdAt: Date;
  completedAt: Date | null;
  managerId: string;
  managerName: string;
  clientName: string | null;
  siteName: string | null;
  saleId: string | null;
  sampleId: string | null;
  soldAt: Date | null;
  /** Sample return due (warehouse queue, design §3.1). */
  returnDueDate: Date | null;
  stoneLabel: string;
  /** ТЗ №15 §3.1 — габарит выдаваемого камня, «118×64×2 см» или null. */
  gabarit: string | null;
  /** ТЗ №15 §3.1 — комментарий менеджера к задаче. */
  note: string | null;
  /** ТЗ №15 §8.5 — клиент ждёт: складчик берёт такую задачу первой. */
  isUrgent: boolean;
  /** ТЗ №20 B — когда клиент заберёт (null = как можно скорее). */
  plannedAt: Date | null;
  plannedHasTime: boolean;
  deliveryMode: "PICKUP" | "DELIVERY" | null;
  /** ТЗ №20 B — плановая дата наступила, а отгрузки нет. */
  planOverdue: boolean;
  locationSnapshot: string | null;
  qtyOrderedSlabs: number | null;
  qtyOrderedAreaM2: number | null;
  qtyShippedSlabs: number;
  qtyShippedAreaM2: number;
  lineId: string;
  targetType: string;
  /**
   * ТЗ №19 C1 — все строки задачи (узор · размер · место). Одна строка —
   * поля выше её же; две и больше — складчик отмечает каждую.
   */
  lines: ShipmentListLine[];
};

/** ТЗ №19 C1 — строка задачи складчику. */
export type ShipmentListLine = {
  id: string;
  /** «ТЕСТ светлый 2см · 280×160×2 см» или null (однородная партия / единица). */
  patternLabel: string | null;
  locationSnapshot: string | null;
  qtyOrderedSlabs: number | null;
  qtyOrderedAreaM2: number | null;
  qtyShippedSlabs: number;
  qtyShippedAreaM2: number;
  fullyShipped: boolean;
  /** Правка №40 — для «Собрано N из M». */
  targetType: string;
  collectedSlabs: number;
};

/** ТЗ №15 §3.2 — тип задачи в фильтре. Пусто → все. */
export type ShipmentKindFilter = "" | "SALE" | "SAMPLE" | "SHOWROOM";

/** ТЗ №15 §3.2/§7.7 — «Поиск / фильтр: по клиенту, по типу, по дате, по менеджеру». */
export type ShipmentFilters = {
  /** Имя клиента (частичное, без учёта регистра). Для шоу-рума клиента нет. */
  client?: string;
  kind?: ShipmentKindFilter;
  /** Начало периода по дате создания задачи (включительно). */
  from?: Date | null;
  /** Конец периода (включительно — вызывающий передаёт конец дня). */
  to?: Date | null;
  /** Только владелец/склад: сузить до одного менеджера. */
  managerId?: string;
  /** ТЗ №20 B — «На сегодня»: плановая дата отгрузки — сегодня (Ташкент). */
  today?: boolean;
};

/** Поиск отгрузки по камню: название вида или код плиты/куска/партии в строках. */
function shipmentStoneSearch(q: string): Prisma.ShipmentWhereInput[] {
  const ci = { contains: q, mode: "insensitive" } as const;
  const stone = { stoneType: { name: ci } };
  return [
    { lines: { some: { slab: { OR: [{ code: ci }, stone] } } } },
    { lines: { some: { piece: { OR: [{ code: ci }, stone] } } } },
    { lines: { some: { batch: { OR: [{ code: ci }, stone] } } } },
  ];
}

/**
 * Чистый where-builder (без БД) — ТЗ №15 §3.2/§7.7.
 *
 * Раньше `listShipments` не принимала фильтров вообще: архив показывал
 * «последние 100» и всё. Для склада это значит, что вопрос «когда мы отдали
 * Ахмаду плиту?» отвечался прокруткой, а после сотни отгрузок — никак.
 *
 * Область видимости (`canSeeAll`) — НЕ фильтр, а гейт: менеджер видит только
 * свои отгрузки, и `managerId` из формы применяется лишь тем, кто видит все.
 * Иначе фильтр стал бы способом посмотреть чужие задачи.
 */
export function shipmentsListWhere(args: {
  canSeeAll: boolean;
  actorId: string | null;
  tab: "open" | "archive";
  filters?: ShipmentFilters;
}): Prisma.ShipmentWhereInput {
  const f = args.filters ?? {};
  const where: Prisma.ShipmentWhereInput = {
    // Slice 3: sales + samples + showroom physical moves.
    kind: { in: ["SALE", "SAMPLE", "SHOWROOM"] },
    ...(args.canSeeAll
      ? {}
      : args.actorId
        ? { managerId: args.actorId }
        : { managerId: "__none__" }),
    ...(args.tab === "open"
      ? { cancelledAt: null, completedAt: null }
      : { OR: [{ completedAt: { not: null } }, { cancelledAt: { not: null } }] }),
  };

  // Тип задачи — сужает список kind'ов, не расширяет.
  if (f.kind === "SALE" || f.kind === "SAMPLE" || f.kind === "SHOWROOM") {
    where.kind = f.kind;
  }

  // ТЗ №20 B — «На сегодня»: всё, что нужно отгрузить к концу сегодняшнего
  // дня. Q1 — сюда же задачи БЕЗ даты (их можно отгрузить в любой день) и
  // просроченные: раньше склад видел «Нет задач», хотя работа была.
  // Задачи на будущие дни — во вкладке «К отгрузке».
  if (f.today) {
    const day = parseTashkentDayStart(todayTashkentISO());
    if (day) {
      const tomorrow = new Date(day.getTime() + 24 * 60 * 60 * 1000);
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { OR: [{ plannedAt: null }, { plannedAt: { lt: tomorrow } }] },
      ];
    }
  }

  // Менеджер — только для тех, кто и так видит все (иначе обход области).
  const mgr = f.managerId?.trim();
  if (mgr && args.canSeeAll) {
    where.managerId = mgr;
  }

  // Дата создания задачи. gte/lte — вызывающий передаёт границы дня.
  if (f.from || f.to) {
    where.createdAt = {
      ...(f.from ? { gte: f.from } : {}),
      ...(f.to ? { lte: f.to } : {}),
    };
  }

  // Клиент. Имя живёт в трёх местах: справочник (client), карточка образца
  // (sample.client) и текстовое имя в продаже (saleRecord.customerName) —
  // legacy-продажи до справочника. Ищем во всех трёх, иначе поиск «работает,
  // но не находит» на части данных.
  const q = f.client?.trim();
  if (q) {
    where.AND = [
      ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
      {
        OR: [
          { client: { name: { contains: q, mode: "insensitive" } } },
          { sample: { client: { name: { contains: q, mode: "insensitive" } } } },
          {
            saleRecord: {
              customerName: { contains: q, mode: "insensitive" },
            },
          },
          // Тот же поиск — по камню и коду с этикетки (ONX-…): склад ищет
          // задачу по тому, что видит на плите, а не по имени клиента.
          ...shipmentStoneSearch(q),
        ],
      },
    ];
  }

  return where;
}

/**
 * URL-параметры → фильтры (чистая функция, ТЗ №15 §3.2).
 * Мусорные значения молча игнорируются: фильтр не должен ронять страницу
 * склада из-за кривой ссылки — он просто не сужает список.
 */
export function shipmentFiltersFromSearchParams(sp: {
  client?: string;
  kind?: string;
  from?: string;
  to?: string;
  manager?: string;
  today?: string;
}): ShipmentFilters {
  const kindRaw = (sp.kind ?? "").trim().toUpperCase();
  const kind: ShipmentKindFilter =
    kindRaw === "SALE" || kindRaw === "SAMPLE" || kindRaw === "SHOWROOM"
      ? kindRaw
      : "";
  return {
    client: (sp.client ?? "").trim(),
    kind,
    from: parseTashkentDayStart(sp.from ?? ""),
    to: parseTashkentDayEnd(sp.to ?? ""),
    managerId: (sp.manager ?? "").trim(),
    today: (sp.today ?? "") === "1",
  };
}

/** True когда хоть один фильтр реально сужает список (для подписи «сброс»). */
export function shipmentFiltersActive(f: ShipmentFilters): boolean {
  return Boolean(
    f.client?.trim() || f.kind || f.from || f.to || f.managerId?.trim() || f.today,
  );
}

/**
 * Общий select строки списка — используют и `listShipments` (легаси, «последние
 * N»), и `listShipmentsPage` (keyset-страницы). Один набор полей: список не
 * должен расходиться между вызовами.
 */
const shipmentListSelect = {
  id: true,
  kind: true,
  createdAt: true,
  completedAt: true,
  cancelledAt: true,
  managerId: true,
  manager: { select: { name: true } },
  client: { select: { name: true } },
  site: { select: { name: true } },
  saleRecord: {
    select: {
      id: true,
      soldAt: true,
      customerName: true,
      targetType: true,
      qtySlabs: true,
      qtyAreaM2: true,
      slab: {
        select: {
          label: true,
          code: true,
          stoneType: { select: { name: true } },
        },
      },
      piece: {
        select: {
          kind: true,
          stoneType: { select: { name: true } },
        },
      },
      batch: { select: { stoneType: { select: { name: true } } } },
    },
  },
  sample: {
    select: {
      id: true,
      returnDueDate: true,
      targetType: true,
      qtySlabs: true,
      qtyAreaM2: true,
      client: { select: { name: true } },
      slab: {
        select: {
          label: true,
          code: true,
          stoneType: { select: { name: true } },
        },
      },
      piece: {
        select: {
          kind: true,
          stoneType: { select: { name: true } },
        },
      },
      batch: { select: { stoneType: { select: { name: true } } } },
    },
  },
  // ТЗ №15 §3.1 — «Комментарий менеджера (если есть)». Писался при создании
  // отгрузки, но в очередь не выбирался, поэтому складчик его не видел.
  note: true,
  isUrgent: true,
  plannedAt: true,
  plannedHasTime: true,
  deliveryMode: true,
  lines: {
    select: {
      id: true,
      targetType: true,
      qtyOrderedSlabs: true,
      qtyOrderedAreaM2: true,
      qtyShippedSlabs: true,
      qtyShippedAreaM2: true,
      collectedSlabs: true,
      locationSnapshot: true,
      // ТЗ №19 C1 — узор строки: описание + формат плиты.
      batchPattern: {
        select: { description: true, lengthMm: true, widthMm: true, thicknessMm: true },
      },
      batch: { select: { lengthMm: true, widthMm: true, thicknessMm: true } },
      slab: {
        select: {
          label: true,
          code: true,
          // ТЗ №15 §3.1 — «размеры (см)»: складчик должен видеть габарит
          // того, что выдаёт, не открывая карточку камня.
          lengthMm: true,
          widthMm: true,
          thicknessMm: true,
          stoneType: { select: { name: true } },
        },
      },
      piece: {
        select: {
          kind: true,
          boundingLengthMm: true,
          boundingWidthMm: true,
          thicknessMm: true,
          stoneType: { select: { name: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
    take: 10,
  },
} satisfies Prisma.ShipmentSelect;

type ShipmentListRow = Prisma.ShipmentGetPayload<{
  select: typeof shipmentListSelect;
}>;

function mapShipmentListRow(
  r: ShipmentListRow,
  locale: Locale = "ru",
): ShipmentListItem {
  const t = otgruzki[locale];
  const lines = r.lines.map((l) => ({
    targetType: l.targetType,
    qtyOrderedSlabs: l.qtyOrderedSlabs,
    qtyOrderedAreaM2:
      l.qtyOrderedAreaM2 == null
        ? null
        : Number(l.qtyOrderedAreaM2.toString()),
    qtyShippedSlabs: l.qtyShippedSlabs,
    qtyShippedAreaM2: Number(l.qtyShippedAreaM2.toString()),
  }));
  const status = deriveShipmentStatus({
    cancelledAt: r.cancelledAt,
    completedAt: r.completedAt,
    lines,
  });
  const sale = r.saleRecord;
  const sample = r.sample;
  const line0 = r.lines[0];
  let stoneLabel = "—";
  if (sale?.slab) {
    stoneLabel = stoneSlabName(sale.slab.stoneType.name, { label: sale.slab.label, code: sale.slab.code });
  } else if (sale?.piece) {
    const k = sale.piece.kind === "BROKEN" ? t.unitBroken : t.unitRemainder;
    stoneLabel = `${sale.piece.stoneType.name} — ${k}`;
  } else if (sale?.batch) {
    // ТЗ №19 C1 — «Травертин Классик · ТЕСТ светлый 2см», а не «— объём».
    const pats = [
      ...new Set(r.lines.map((l) => l.batchPattern?.description).filter(Boolean)),
    ];
    stoneLabel =
      pats.length === 1
        ? `${sale.batch.stoneType.name} · ${pats[0]}`
        : `${sale.batch.stoneType.name} — ${t.unitVolume}`;
  } else if (sample?.slab) {
    stoneLabel = stoneSlabName(sample.slab.stoneType.name, { label: sample.slab.label, code: sample.slab.code });
  } else if (sample?.piece) {
    const k = sample.piece.kind === "BROKEN" ? t.unitBroken : t.unitRemainder;
    stoneLabel = `${sample.piece.stoneType.name} — ${k}`;
  } else if (sample?.batch) {
    stoneLabel = `${sample.batch.stoneType.name} — ${t.unitVolumeSample}`;
  } else if (line0?.slab) {
    stoneLabel = stoneSlabName(line0.slab.stoneType.name, { label: line0.slab.label, code: line0.slab.code });
  } else if (line0?.piece) {
    const k = line0.piece.kind === "BROKEN" ? t.unitBroken : t.unitRemainder;
    stoneLabel = `${line0.piece.stoneType.name} — ${k}`;
  }
  // ТЗ №15 §3.1 «размеры (см)». Берём с СТРОКИ отгрузки — это ровно та
  // единица, которую складчик несёт. Объёмная продажа габарита не имеет
  // (партия, а не конкретная плита) → null, и в UI строка просто не рисуется.
  const gabarit = line0?.slab
    ? formatGabarit(
        line0.slab.lengthMm,
        line0.slab.widthMm,
        thicknessToNumber(line0.slab.thicknessMm),
      )
    : line0?.piece
      ? formatGabarit(
          line0.piece.boundingLengthMm,
          line0.piece.boundingWidthMm,
          thicknessToNumber(line0.piece.thicknessMm),
        )
      : line0
        ? volumeLineGabarit(line0, locale)
        : null;
  return {
    id: r.id,
    status,
    statusLabel: shipmentStatusLabel(status, locale),
    kind: r.kind,
    isSample: r.kind === "SAMPLE",
    isShowroom: r.kind === "SHOWROOM",
    createdAt: r.createdAt,
    completedAt: r.completedAt,
    managerId: r.managerId,
    managerName: r.manager.name,
    clientName:
      r.kind === "SHOWROOM"
        ? t.kindShowroom
        : (r.client?.name ??
          sample?.client?.name ??
          sale?.customerName ??
          null),
    siteName: r.site?.name ?? null,
    saleId: sale?.id ?? null,
    sampleId: sample?.id ?? null,
    soldAt: sale?.soldAt ?? null,
    returnDueDate: sample?.returnDueDate ?? null,
    stoneLabel,
    // formatGabarit отдаёт «—», когда длина/ширина не заданы: в списке это
    // шум, поэтому приводим к null и не рисуем строку вовсе.
    gabarit: gabarit && gabarit !== "—" ? gabaritLoc(gabarit, locale) : null,
    note: r.note ?? null,
    isUrgent: r.isUrgent === true,
    plannedAt: r.plannedAt ?? null,
    plannedHasTime: r.plannedHasTime === true,
    deliveryMode: r.deliveryMode ?? null,
    planOverdue: isPlanOverdue({
      plannedAt: r.plannedAt ?? null,
      plannedHasTime: r.plannedHasTime === true,
      completedAt: r.completedAt,
      cancelledAt: r.cancelledAt,
    }),
    locationSnapshot: line0?.locationSnapshot ?? null,
    qtyOrderedSlabs: line0?.qtyOrderedSlabs ?? null,
    qtyOrderedAreaM2:
      line0?.qtyOrderedAreaM2 == null
        ? null
        : Number(line0.qtyOrderedAreaM2.toString()),
    qtyShippedSlabs: line0?.qtyShippedSlabs ?? 0,
    qtyShippedAreaM2: line0
      ? Number(line0.qtyShippedAreaM2.toString())
      : 0,
    lineId: line0?.id ?? "",
    targetType: line0?.targetType ?? "SLAB",
    lines: r.lines.map((l, i) => {
      const g = volumeLineGabarit(l, locale);
      return {
        id: l.id,
        patternLabel:
          [l.batchPattern?.description, g && g !== "—" ? g : null]
            .filter(Boolean)
            .join(" · ") || null,
        locationSnapshot: l.locationSnapshot,
        qtyOrderedSlabs: l.qtyOrderedSlabs,
        qtyOrderedAreaM2: lines[i].qtyOrderedAreaM2,
        qtyShippedSlabs: l.qtyShippedSlabs,
        qtyShippedAreaM2: lines[i].qtyShippedAreaM2,
        fullyShipped: lineIsFullyShipped(lines[i]),
        targetType: l.targetType,
        collectedSlabs: l.collectedSlabs ?? 0,
      };
    }),
  };
}

type GabaritSrc = {
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: { toString(): string } | null;
} | null;

/** ТЗ №19 C1 — формат объёмной строки: узора, иначе однородной партии. */
function volumeLineGabarit(
  l: { batchPattern: GabaritSrc; batch: GabaritSrc },
  locale: Locale = "ru",
): string | null {
  const src = l.batchPattern?.lengthMm != null ? l.batchPattern : l.batch;
  if (!src || src.lengthMm == null || src.widthMm == null) return null;
  const thick =
    thicknessToNumber(l.batchPattern?.thicknessMm ?? null) ??
    thicknessToNumber(l.batch?.thicknessMm ?? null);
  const g = gabaritLoc(formatGabarit(src.lengthMm, src.widthMm, thick), locale);
  // ТЗ №22 B4 — узор приняли без толщины.
  const unknown = locale === "ru" ? THICKNESS_UNKNOWN_LABEL : otgruzki[locale].thicknessUnknown;
  return thick == null && l.batchPattern ? `${g} · ${unknown}` : g;
}

/**
 * ТЗ №15 §8.5 — срочные сверху, дальше свежие. Порядок именно такой:
 * складчик открывает очередь и сразу видит, что клиент ждёт.
 */
const SHIPMENTS_ORDER_BY: Prisma.ShipmentOrderByWithRelationInput[] = [
  { isUrgent: "desc" },
  { createdAt: "desc" },
  { id: "desc" },
];

/**
 * ТЗ №20 B — очередь «К отгрузке»: срочные, затем по плановой дате (ближайшие
 * сверху), затем задачи без даты. Очередь открытых задач небольшая — она
 * отдаётся одной страницей (MAX_SHIPMENTS_PAGE) без курсора; архив листается
 * прежним keyset'ом.
 */
const OPEN_QUEUE_ORDER_BY: Prisma.ShipmentOrderByWithRelationInput[] = [
  { isUrgent: "desc" },
  { plannedAt: { sort: "asc", nulls: "last" } },
  { createdAt: "desc" },
  { id: "desc" },
];

/** ТЗ №20 B — плановое время прошло, а задача не выдана и не отменена. */
export function isPlanOverdue(
  s: {
    plannedAt: Date | null;
    plannedHasTime: boolean;
    completedAt: Date | null;
    cancelledAt: Date | null;
  },
  now: Date = new Date(),
): boolean {
  if (!s.plannedAt || s.completedAt || s.cancelledAt) return false;
  // Только дата — просрочка с началом следующего дня (по Ташкенту дата уже в plannedAt).
  const deadline = s.plannedHasTime
    ? s.plannedAt.getTime()
    : s.plannedAt.getTime() + 24 * 60 * 60 * 1000;
  return now.getTime() > deadline;
}

/** «Заберут: 05.11, 10:00 · самовывоз» (null — даты нет). */
export function formatShipmentPlan(
  s: {
    plannedAt: Date | null;
    plannedHasTime: boolean;
    deliveryMode: "PICKUP" | "DELIVERY" | null;
  },
  locale: Locale = "ru",
): string | null {
  if (!s.plannedAt && !s.deliveryMode) return null;
  const parts: string[] = [];
  if (s.plannedAt) {
    parts.push(
      s.plannedHasTime
        ? formatTashkentDateTime(s.plannedAt)
        : formatTashkentDate(s.plannedAt),
    );
  }
  if (s.deliveryMode) {
    const t = otgruzki[locale];
    parts.push(s.deliveryMode === "PICKUP" ? t.modePickup : t.modeDelivery);
  }
  return parts.join(" · ");
}

/** Bounded list. SALE + SAMPLE + SHOWROOM. tab=open → not cancelled & not completed; archive → completed/cancelled. */
export async function listShipments(
  database: Db,
  args: {
    /** OWNER / WAREHOUSE: all; MANAGER: own managerId only */
    canSeeAll: boolean;
    actorId: string | null;
    tab: "open" | "archive";
    take?: number;
    /** ТЗ №15 §3.2 — поиск/фильтр архива и очереди. */
    filters?: ShipmentFilters;
    /** Язык подписей (статус, «бой/остаток», способ отгрузки). */
    locale?: Locale;
  },
): Promise<ShipmentListItem[]> {
  const take = Math.min(MAX_SHIPMENTS_PAGE, args.take ?? MAX_SHIPMENTS_PAGE);
  const where = shipmentsListWhere({
    canSeeAll: args.canSeeAll,
    actorId: args.actorId,
    tab: args.tab,
    filters: args.filters,
  });

  const rows = await database.shipment.findMany({
    where,
    orderBy: SHIPMENTS_ORDER_BY,
    take,
    select: shipmentListSelect,
  });

  return rows.map((r) => mapShipmentListRow(r, args.locale));
}

// ───────────── W3-T5: keyset-страницы для /otgruzki (очередь + архив) ─────────────
// Раньше и очередь, и архив обрывались на «последних 100» без всякой ссылки
// дальше: сотая отгрузка была последней, которую вообще можно увидеть.
//
// Составной курсор по ПОЛНОМУ порядку сортировки (isUrgent, createdAt, id) —
// тот же контракт «страницы без пропусков», что в debts.ts / sale-history.ts.
// Курсор только по id поверх многоколоночного порядка теряет и дублирует
// строки на совпадающих createdAt (баг чинили дважды).

export const SHIPMENTS_PAGE_SIZE = 50;

export type ShipmentsListCursor = {
  isUrgent: boolean;
  createdAt: Date;
  id: string;
};

/** Курсор: `${1|0}_${createdAt.toISOString()}_${id}`. */
export function encodeShipmentsCursor(c: ShipmentsListCursor): string {
  return `${c.isUrgent ? "1" : "0"}_${c.createdAt.toISOString()}_${c.id}`;
}

/**
 * Разбор курсора. Мусор / легаси-курсор «только id» → null: вызывающий отдаёт
 * пустую страницу, а не молча первую (иначе «Показать ещё» зациклится).
 */
export function parseShipmentsCursor(
  raw: string | null | undefined,
): ShipmentsListCursor | null {
  if (!raw) return null;
  const s = raw.trim();
  const i1 = s.indexOf("_");
  if (i1 !== 1) return null;
  const flag = s.slice(0, i1);
  if (flag !== "0" && flag !== "1") return null;
  const i2 = s.indexOf("_", i1 + 1);
  if (i2 <= i1 + 1) return null;
  const id = s.slice(i2 + 1);
  if (!id) return null;
  const createdAt = new Date(s.slice(i1 + 1, i2));
  if (Number.isNaN(createdAt.getTime())) return null;
  return { isUrgent: flag === "1", createdAt, id };
}

/**
 * Keyset-хвост для порядка isUrgent DESC, createdAt DESC, id DESC.
 *
 * Boolean-фильтр в Prisma не умеет `lt`, поэтому шаг «isUrgent ниже курсора»
 * выражен явно: после срочной строки идут все НЕсрочные (isUrgent: false),
 * после несрочной — ничего ниже уже нет.
 */
export function shipmentsKeysetWhere(
  cursor: ShipmentsListCursor,
): Prisma.ShipmentWhereInput {
  const sameUrgency: Prisma.ShipmentWhereInput = {
    isUrgent: cursor.isUrgent,
    OR: [
      { createdAt: { lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { lt: cursor.id } },
    ],
  };
  return cursor.isUrgent
    ? { OR: [sameUrgency, { isUrgent: false }] }
    : sameUrgency;
}

/**
 * Полный where страницы: фильтры + область видимости + keyset.
 * Keyset приходит ОТДЕЛЬНОЙ веткой AND: у базового where уже бывает свой OR
 * (вкладка «архив», поиск по клиенту), склеивать их на одном уровне нельзя.
 */
export function shipmentsPageWhere(args: {
  canSeeAll: boolean;
  actorId: string | null;
  tab: "open" | "archive";
  filters?: ShipmentFilters;
  cursor: ShipmentsListCursor | null;
}): Prisma.ShipmentWhereInput {
  const base = shipmentsListWhere({
    canSeeAll: args.canSeeAll,
    actorId: args.actorId,
    tab: args.tab,
    filters: args.filters,
  });
  if (!args.cursor) return base;
  return { AND: [base, shipmentsKeysetWhere(args.cursor)] };
}

/**
 * Страница списка отгрузок. `nextCursor !== null` ⟺ есть ещё строки
 * (инвариант /poisk): «Показать ещё» рисуется ровно тогда, когда курсор задан.
 *
 * L1 — `focusId` («Отгрузить» с карточки камня /k/…): эта отгрузка всегда в
 * первой странице и первой строкой, даже если по порядку она дальше 50-й или
 * фильтр её не пропускает. Область видимости и вкладка — те же (чужую
 * отгрузку менеджер так не увидит). На следующих страницах (курсор) — нет.
 */
export async function listShipmentsPage(
  database: Db,
  args: {
    canSeeAll: boolean;
    actorId: string | null;
    tab: "open" | "archive";
    filters?: ShipmentFilters;
    cursor?: string | null;
    pageSize?: number;
    /** Язык подписей (статус, «бой/остаток», способ отгрузки). */
    locale?: Locale;
    /** Отгрузка, которую показать первой (только первая страница). */
    focusId?: string | null;
  },
): Promise<{ items: ShipmentListItem[]; nextCursor: string | null }> {
  const pageSize = Math.min(
    MAX_SHIPMENTS_PAGE,
    Math.max(1, args.pageSize ?? SHIPMENTS_PAGE_SIZE),
  );

  // Непустой, но неразбираемый курсор → пустая страница, без тихого рестарта.
  if (args.cursor != null && String(args.cursor).trim() !== "") {
    if (!parseShipmentsCursor(args.cursor)) {
      return { items: [], nextCursor: null };
    }
  }
  const cursor = parseShipmentsCursor(args.cursor);
  const where = shipmentsPageWhere({
    canSeeAll: args.canSeeAll,
    actorId: args.actorId,
    tab: args.tab,
    filters: args.filters,
    cursor,
  });

  if (args.tab === "open") {
    // ТЗ №20 B — очередь целиком (без курсора), по плановой дате.
    const rows = await database.shipment.findMany({
      where: shipmentsListWhere({
        canSeeAll: args.canSeeAll,
        actorId: args.actorId,
        tab: "open",
        filters: args.filters,
      }),
      orderBy: OPEN_QUEUE_ORDER_BY,
      take: MAX_SHIPMENTS_PAGE,
      select: shipmentListSelect,
    });
    const focused = await loadFocusedShipment(database, args);
    return {
      items: withFocusFirst(rows, focused).map((r) => mapShipmentListRow(r, args.locale)),
      nextCursor: null,
    };
  }

  const rows = await database.shipment.findMany({
    where,
    orderBy: SHIPMENTS_ORDER_BY,
    take: pageSize + 1,
    select: shipmentListSelect,
  });

  const page = rows.slice(0, pageSize);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > pageSize && last
      ? encodeShipmentsCursor({
          isUrgent: last.isUrgent === true,
          createdAt: last.createdAt,
          id: last.id,
        })
      : null;

  const focused = cursor ? null : await loadFocusedShipment(database, args);
  return {
    items: withFocusFirst(page, focused).map((r) => mapShipmentListRow(r, args.locale)),
    nextCursor,
  };
}

/** Отгрузка из `focusId` — в той же области видимости и вкладке, без фильтров. */
async function loadFocusedShipment(
  database: Db,
  args: {
    canSeeAll: boolean;
    actorId: string | null;
    tab: "open" | "archive";
    focusId?: string | null;
  },
): Promise<ShipmentListRow | null> {
  const id = args.focusId?.trim();
  if (!id) return null;
  const rows = await database.shipment.findMany({
    where: {
      AND: [
        shipmentsListWhere({ canSeeAll: args.canSeeAll, actorId: args.actorId, tab: args.tab }),
        { id },
      ],
    },
    take: 1,
    select: shipmentListSelect,
  });
  return rows[0] ?? null;
}

/** focus первой строкой, без повтора ниже. */
function withFocusFirst<T extends { id: string }>(rows: readonly T[], focused: T | null): T[] {
  if (!focused) return [...rows];
  return [focused, ...rows.filter((r) => r.id !== focused.id)];
}

/**
 * Ссылка «Отгрузить» с карточки камня: список сужен по клиенту (у шоу-рума —
 * по типу), `focus` гарантирует карточку в списке и подсветку, якорь #s-<id>
 * прокручивает к ней.
 */
export function shipmentFocusHref(ship: {
  id: string;
  kind: string;
  clientName: string | null;
}): string {
  const p = new URLSearchParams({ today: "0" });
  const client = (ship.clientName ?? "").trim();
  if (ship.kind === "SHOWROOM") p.set("kind", "SHOWROOM");
  else if (client) p.set("client", client);
  p.set("focus", ship.id);
  return `/otgruzki?${p.toString()}#s-${ship.id}`;
}

// ───────────────────── ТЗ №15 §8.3 — накладная отгрузки ─────────────────────

export type ShipmentDocLine = {
  stoneName: string;
  what: string;
  gabarit: string | null;
  qtyOrdered: string | null;
  qtyShipped: string | null;
  locationSnapshot: string | null;
  /** ТЗ №20 G — постоянный код (плита / бой / узор, иначе партия). */
  code: string | null;
  /** Числа для колонок «шт» / «м²» накладной (null — не задано). */
  orderedSlabs: number | null;
  orderedAreaM2: number | null;
  shippedSlabs: number;
  shippedAreaM2: number;
  /** Строка выдана целиком (для «отгружено частично» в примечании). */
  fullyShipped: boolean;
};

export type ShipmentDocument = {
  id: string;
  /** Короткий человекочитаемый номер — по нему ищут бумагу. */
  number: string;
  kind: string;
  kindLabel: string;
  status: DerivedShipmentStatus;
  statusLabel: string;
  createdAt: Date;
  completedAt: Date | null;
  clientName: string | null;
  siteName: string | null;
  /** Адрес объекта (из карточки объекта), если указан. */
  siteAddress: string | null;
  /** ТЗ №20 B — как и когда клиент получит камень (null — не указано). */
  deliveryMode: "PICKUP" | "DELIVERY" | null;
  plannedAt: Date | null;
  plannedHasTime: boolean;
  managerName: string;
  /** Кто физически выдал (из Истории). null — ещё не подтверждено. */
  issuedByName: string | null;
  issuedAt: Date | null;
  note: string | null;
  returnDueDate: Date | null;
  lines: ShipmentDocLine[];
};

const KIND_RU: Record<string, string> = {
  SALE: "Продажа",
  SAMPLE: "Образец",
  SHOWROOM: "Шоу-рум",
};

/** Номер накладной: последние 8 символов id, заглавными. Коротко и различимо. */
export function shipmentDocNumber(id: string): string {
  return id.slice(-8).toUpperCase();
}

/**
 * Накладная по одной отгрузке (ТЗ №15 §8.3): что, сколько, кому, когда, кто выдал.
 *
 * Область видимости та же, что у списка: менеджер видит только свои отгрузки.
 * Без этого ссылка на документ стала бы обходом области — id отгрузки виден в
 * URL, и чужую накладную можно было бы открыть подбором.
 *
 * «Кто выдал» берём из Истории (AuditLog SHIPMENT_CONFIRM): в самой Shipment
 * такого поля нет, а подтвердить могли не тот, кто оформлял.
 */
export async function loadShipmentDocument(
  database: Db,
  args: { shipmentId: string; canSeeAll: boolean; actorId: string | null },
): Promise<ShipmentDocument | null> {
  const id = args.shipmentId?.trim();
  if (!id) return null;

  const ship = await database.shipment.findFirst({
    where: {
      id,
      ...(args.canSeeAll
        ? {}
        : args.actorId
          ? { managerId: args.actorId }
          : { managerId: "__none__" }),
    },
    select: {
      id: true,
      kind: true,
      note: true,
      createdAt: true,
      completedAt: true,
      cancelledAt: true,
      plannedAt: true,
      plannedHasTime: true,
      deliveryMode: true,
      manager: { select: { name: true } },
      client: { select: { name: true } },
      site: { select: { name: true, address: true } },
      saleRecord: { select: { customerName: true } },
      sample: {
        select: {
          returnDueDate: true,
          client: { select: { name: true } },
        },
      },
      // Все строки, в порядке оформления: накладная без части строк хуже, чем
      // никакой (раньше стоял take: 20 — 21-я строка молча пропадала с бумаги).
      // Строк в одной отгрузке единицы (продажа = 1–2 узора/места).
      lines: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          targetType: true,
          qtyOrderedSlabs: true,
          qtyOrderedAreaM2: true,
          qtyShippedSlabs: true,
          qtyShippedAreaM2: true,
          locationSnapshot: true,
          slab: {
            select: {
              label: true,
              lengthMm: true,
              widthMm: true,
              thicknessMm: true,
              code: true,
              stoneType: { select: { name: true } },
            },
          },
          piece: {
            select: {
              kind: true,
              boundingLengthMm: true,
              boundingWidthMm: true,
              thicknessMm: true,
              code: true,
              stoneType: { select: { name: true } },
            },
          },
          batch: {
            select: {
              lengthMm: true,
              widthMm: true,
              thicknessMm: true,
              code: true,
              stoneType: { select: { name: true } },
            },
          },
          // ТЗ №19 C1 — узор строки в накладной.
          batchPattern: {
            select: { description: true, lengthMm: true, widthMm: true, thicknessMm: true, code: true },
          },
        },
      },
    },
  });
  if (!ship) return null;

  const status = deriveShipmentStatus({
    cancelledAt: ship.cancelledAt,
    completedAt: ship.completedAt,
    lines: ship.lines.map((l) => ({
      targetType: l.targetType,
      qtyOrderedSlabs: l.qtyOrderedSlabs,
      qtyOrderedAreaM2:
        l.qtyOrderedAreaM2 == null ? null : Number(l.qtyOrderedAreaM2.toString()),
      qtyShippedSlabs: l.qtyShippedSlabs,
      qtyShippedAreaM2: Number(l.qtyShippedAreaM2.toString()),
    })),
  });

  // Кто выдал — последняя запись подтверждения в Истории.
  // Тем же действием пишутся рассылка задачи в Telegram (при продаже) и фото
  // факта — у них payload.event; «выдал» — только настоящее подтверждение.
  const confirmRows = await database.auditLog.findMany({
    where: { action: "SHIPMENT_CONFIRM", entityType: "Shipment", entityId: ship.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { createdAt: true, payload: true, user: { select: { name: true } } },
  });
  const confirm =
    confirmRows.find((r) => {
      const p = r.payload;
      return !(typeof p === "object" && p !== null && "event" in p);
    }) ?? null;

  const qty = (slabs: number | null, area: number | null): string | null => {
    const parts: string[] = [];
    if (slabs != null && slabs > 0) parts.push(countRu(slabs, "плита", "плиты", "плит"));
    if (area != null && area > 0) parts.push(`${formatArea2(area)} м²`);
    return parts.length > 0 ? parts.join(" · ") : null;
  };

  const lines: ShipmentDocLine[] = ship.lines.map((l) => {
    const orderedAreaM2 =
      l.qtyOrderedAreaM2 == null ? null : Number(l.qtyOrderedAreaM2.toString());
    const shippedAreaM2 = Number(l.qtyShippedAreaM2.toString());
    let stoneName = "—";
    let what = "";
    let gabarit: string | null = null;
    let code: string | null = null;
    if (l.slab) {
      code = l.slab.code ?? null;
      stoneName = l.slab.stoneType.name;
      what = l.slab.label;
      gabarit = formatGabarit(
        l.slab.lengthMm,
        l.slab.widthMm,
        thicknessToNumber(l.slab.thicknessMm),
      );
    } else if (l.piece) {
      stoneName = l.piece.stoneType.name;
      what = l.piece.kind === "BROKEN" ? "бой" : "остаток";
      code = l.piece.code ?? null;
      gabarit = formatGabarit(
        l.piece.boundingLengthMm,
        l.piece.boundingWidthMm,
        thicknessToNumber(l.piece.thicknessMm),
      );
    } else if (l.batch) {
      stoneName = l.batch.stoneType.name;
      what = l.batchPattern ? `узор «${l.batchPattern.description}»` : "объём из партии";
      gabarit = volumeLineGabarit({ batchPattern: l.batchPattern, batch: l.batch });
      code = l.batchPattern?.code ?? l.batch.code ?? null;
    }
    return {
      stoneName,
      what,
      gabarit: gabarit && gabarit !== "—" ? gabarit : null,
      qtyOrdered: qty(
        l.qtyOrderedSlabs,
        l.qtyOrderedAreaM2 == null ? null : Number(l.qtyOrderedAreaM2.toString()),
      ),
      qtyShipped: qty(
        l.qtyShippedSlabs,
        Number(l.qtyShippedAreaM2.toString()),
      ),
      locationSnapshot: l.locationSnapshot,
      code,
      orderedSlabs: l.qtyOrderedSlabs,
      orderedAreaM2,
      shippedSlabs: l.qtyShippedSlabs,
      shippedAreaM2,
      fullyShipped: lineIsFullyShipped({
        targetType: l.targetType,
        qtyOrderedSlabs: l.qtyOrderedSlabs,
        qtyOrderedAreaM2: orderedAreaM2,
        qtyShippedSlabs: l.qtyShippedSlabs,
        qtyShippedAreaM2: shippedAreaM2,
      }),
    };
  });

  return {
    id: ship.id,
    number: shipmentDocNumber(ship.id),
    kind: ship.kind,
    kindLabel: KIND_RU[ship.kind] ?? ship.kind,
    status,
    statusLabel: shipmentStatusLabelRu(status),
    createdAt: ship.createdAt,
    completedAt: ship.completedAt,
    clientName:
      ship.kind === "SHOWROOM"
        ? "Шоу-рум"
        : (ship.client?.name ??
          ship.sample?.client?.name ??
          ship.saleRecord?.customerName ??
          null),
    siteName: ship.site?.name ?? null,
    siteAddress: ship.site?.address?.trim() || null,
    deliveryMode: ship.deliveryMode ?? null,
    plannedAt: ship.plannedAt ?? null,
    plannedHasTime: ship.plannedHasTime === true,
    managerName: ship.manager.name,
    issuedByName: confirm?.user?.name ?? null,
    issuedAt: confirm?.createdAt ?? null,
    note: ship.note,
    returnDueDate: ship.sample?.returnDueDate ?? null,
    lines,
  };
}

/** Итог накладной: всего плит/штук и м² по заказанному (нули → null). */
export function shipmentDocTotals(
  lines: Array<Pick<ShipmentDocLine, "orderedSlabs" | "orderedAreaM2">>,
): { slabs: number | null; areaM2: number | null } {
  let slabs = 0;
  let area = 0;
  for (const l of lines) {
    if (l.orderedSlabs != null && l.orderedSlabs > 0) slabs += l.orderedSlabs;
    if (l.orderedAreaM2 != null && l.orderedAreaM2 > 0) area += l.orderedAreaM2;
  }
  return {
    slabs: slabs > 0 ? slabs : null,
    // Копейки float-суммы (0.1 + 0.2) не должны попасть на бумагу.
    areaM2: area > 0 ? Math.round(area * 1000) / 1000 : null,
  };
}
