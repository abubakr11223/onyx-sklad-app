// ТЗ №14 §3 — редактирование уже созданной партии.
// Остаток: ТОЛЬКО freeRemainderFromAggregate + volume holds (batch-remainders).
// Не изобретаем свою арифметику — §3 source of truth дважды чинилась.
//
// Доступ (placeholder до решения Onyx):
//  • количество (slabsTotal / areaTotalM2 / pattern counts) → только OWNER
//  • размеры, детали, локации, описание узоров → WAREHOUSE или OWNER
// (узкое безопасное чтение; см. docs в result-batchedit.md)

import type { Locale } from "@/lib/i18n/locale";
import priemka from "@/i18n/priemka";
import { Prisma, type PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { lockBatchForUpdate } from "@/lib/batch-lock";
import {
  computeAreaM2,
  formatArea2,
  roundArea2,
  shareAreaM2,
  thicknessToNumber,
} from "@/lib/dimensions";
import {
  computePatternFree,
  EMPTY_PATTERN_AGGREGATE,
  loadPatternStock,
  type PatternStock,
} from "@/lib/pattern-stock";
import {
  EMPTY_AGGREGATE,
  EMPTY_HOLD,
  freeRemainderFromAggregate,
  physicalSlabsRemaining,
  getBatchRemainders,
  getBatchReservationHolds,
  type BatchRemainderAggregate,
  type BatchReservationHold,
} from "@/lib/batch-remainders";
import type { BatchTotalsInput, FreeRemainder } from "@/lib/inventory";
import {
  MAX_DECIMAL_FIELD,
  MAX_INT_FIELD,
  parsePositiveInt,
  parseQuantityField,
} from "@/lib/validators/intake";
import { normalizeBlockLetter } from "@/lib/block-letter";
import { formatLocation } from "@/lib/locations";
import { homogeneousUnitAreaM2 } from "@/lib/sales";
import {
  MAX_SLAB_SIZE_ROWS,
  normalizeSlabSizes,
  patternAutoAreaM2,
  sameSlabSizes,
  slabSizesFromJson,
  slabSizesText,
  type SlabSize,
} from "@/lib/slab-sizes";

// ───────────────────────── errors ─────────────────────────

export type BatchEditErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN_QTY"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "BELOW_FLOOR"
  | "CONFLICT"
  | "NO_CHANGES";

export class BatchEditError extends Error {
  constructor(
    public readonly code: BatchEditErrorCode,
    message: string,
    public readonly field?: string,
  ) {
    super(message);
    this.name = "BatchEditError";
  }
}

// ───────────────────────── pure floors ─────────────────────────

/** Свободный остаток после вычета volume-holds (бронь + образцы BATCH_VOLUME). */
export function freeAfterVolumeHolds(
  free: FreeRemainder,
  hold: BatchReservationHold,
): FreeRemainder {
  return {
    slabsFree:
      free.slabsFree === null ? null : free.slabsFree - hold.reservedSlabs,
    areaFreeM2:
      free.areaFreeM2 === null
        ? null
        : free.areaFreeM2 - hold.reservedAreaM2,
  };
}

/**
 * Минимальный slabsTotal, при котором free−holds ≥ 0.
 * Из freeRemainderFromAggregate:
 *   slabsFree = slabsTotal + slabsAdjusted − sold − slabCount − pieceCount
 *   slabsFree − reserved ≥ 0
 *   ⇒ slabsTotal ≥ reserved + sold − adjusted + slabCount + pieceCount
 * null-tracking (slabsTotal был/остаётся null) → floor null.
 */
export function minSlabsTotalFloor(
  batch: Pick<
    BatchTotalsInput,
    "slabsTotal" | "slabsAdjusted" | "slabsSoldDirect"
  >,
  agg: BatchRemainderAggregate,
  hold: BatchReservationHold,
): number | null {
  if (batch.slabsTotal === null) return null;
  const floor =
    hold.reservedSlabs +
    batch.slabsSoldDirect -
    batch.slabsAdjusted +
    agg.slabCount +
    agg.pieceCount;
  return Math.max(0, floor);
}

/**
 * Минимальный areaTotalM2 при free−holds ≥ 0.
 * areaFree = areaTotal + adj − soldArea − slabsArea − piecesArea
 * slabsArea = slabAreaSum + nullCount * (areaTotal/slabsTotal)  — зависит от areaTotal
 * и slabsTotal. При null area tracking → null.
 *
 * Для floor при **фиксированном** slabsTotal (proposed):
 *   areaFree − reserved ≥ 0
 *   areaTotal − nullCount*(areaTotal/slabsTotal) ≥ reserved − adj + sold + slabSum + pieceSum
 *   areaTotal * (1 − nullCount/slabsTotal) ≥ RHS
 *   если coeff > 0: areaTotal ≥ RHS / coeff
 *   если nullCount == slabsTotal (все null area): avg = areaTotal/slabsTotal, slabsArea = areaTotal
 *     areaFree = adj − sold − pieceSum − reserved  (areaTotal cancels) — edge case.
 *
 * Практичный guard (и source of truth): не floor-формула для UI, а
 * `assertQuantityAboveFloor(proposed, agg, hold)` через freeRemainderFromAggregate.
 * minArea helper ниже — для подсказки UI; assert — для записи.
 */
export function assertQuantityAboveFloor(
  proposed: BatchTotalsInput,
  agg: BatchRemainderAggregate,
  hold: BatchReservationHold,
  locale: Locale = "ru",
): { ok: true } | { ok: false; message: string; field: "slabsTotal" | "areaTotalM2" } {
  const b = priemka[locale].be;
  if (proposed.slabsTotal === null && proposed.areaTotalM2 === null) {
    return {
      ok: false,
      message: b.qtyRequired,
      field: "slabsTotal",
    };
  }
  if (
    proposed.slabsTotal !== null &&
    (!Number.isSafeInteger(proposed.slabsTotal) ||
      proposed.slabsTotal < 0 ||
      proposed.slabsTotal > MAX_INT_FIELD)
  ) {
    return {
      ok: false,
      message: b.slabsNonNeg,
      field: "slabsTotal",
    };
  }
  if (
    proposed.areaTotalM2 !== null &&
    !(
      Number.isFinite(proposed.areaTotalM2) &&
      proposed.areaTotalM2 > 0 &&
      proposed.areaTotalM2 <= MAX_DECIMAL_FIELD
    )
  ) {
    return {
      ok: false,
      message: b.areaRange,
      field: "areaTotalM2",
    };
  }

  const free = freeRemainderFromAggregate(proposed, agg);
  const after = freeAfterVolumeHolds(free, hold);

  if (after.slabsFree !== null && after.slabsFree < 0) {
    const floor = minSlabsTotalFloor(proposed, agg, hold);
    return {
      ok: false,
      message:
        floor !== null
          ? b.slabsFloor(floor)
          : b.slabsNegative,
      field: "slabsTotal",
    };
  }
  if (after.areaFreeM2 !== null && after.areaFreeM2 < -1e-9) {
    return {
      ok: false,
      message:
        b.areaFloor,
      field: "areaTotalM2",
    };
  }
  return { ok: true };
}

/** Были ли «движения» (продажа, бронь, бой, выделенные плиты, образцы-hold). */
export function batchHasMovements(
  batch: Pick<BatchTotalsInput, "slabsSoldDirect" | "areaSoldDirectM2">,
  agg: BatchRemainderAggregate,
  hold: BatchReservationHold,
): boolean {
  return (
    batch.slabsSoldDirect > 0 ||
    batch.areaSoldDirectM2 > 1e-12 ||
    agg.slabCount > 0 ||
    agg.pieceCount > 0 ||
    hold.reservedSlabs > 0 ||
    hold.reservedAreaM2 > 1e-12
  );
}

// ───────────────────────── change set ─────────────────────────

export type FieldChange = {
  field: string;
  old: string | number | null;
  new: string | number | null;
};

export type BatchEditInput = {
  batchId: string;
  /** Язык текстов BatchEditError (экран правки); по умолчанию русский. */
  locale?: Locale;
  /** Optimistic concurrency pins (from form load). */
  expected: {
    slabsTotal: number | null;
    areaTotalM2: number | null;
    slabsSoldDirect: number;
    areaSoldDirectM2: number;
    lengthMm: number | null;
    widthMm: number | null;
    thicknessMm: number | null;
    supplierNote: string | null;
    arrivedAtIso: string; // YYYY-MM-DD
  };
  /** Proposed totals (cm fields for dims). */
  slabsTotal: number | null;
  areaTotalM2: number | null;
  /** ТЗ №22 — площадь партии ручная (true) / из плит × размера (false). Нет — не меняем. */
  areaManual?: boolean;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  supplierNote: string | null;
  arrivedAt: Date;
  locations: {
    /**
     * id существующей строки BatchLocation («оставить, но поправить»). null /
     * отсутствует = новая строка. Строка с id обновляется НА МЕСТЕ: на неё
     * могут ссылаться фотозапросы (FK Restrict), и привязка «Что здесь»
     * (batchPatternId, ТЗ №18 §3) живёт в этой же строке.
     */
    id?: string | null;
    block: string;
    landmark: string;
    slabsHere: number | null;
    areaHereM2: number | null;
    /** ТЗ №18 §3 — «Что здесь»: id узора партии; null = «весь приход». */
    batchPatternId?: string | null;
    /** W8-A — «Что здесь» = узор, добавленный этой же правкой (key из newPatterns). */
    newPatternKey?: string | null;
  }[];
  patterns: {
    id: string;
    description: string;
    thicknessMm: number | null;
    lengthMm: number | null;
    widthMm: number | null;
    slabsCount: number;
    areaM2: number;
    /** ТЗ №22 — м² узора ручные / авто. Нет — не меняем. */
    areaManual?: boolean;
    /**
     * W11-A — размеры плит (по одной на плиту), null — один размер на все,
     * нет поля — не меняем. Длина массива = плит узора.
     */
    slabSizes?: SlabSize[] | null;
  }[];
  /**
   * ТЗ №14 §3 pattern photo (reuses Photo SAMPLE + batchPatternId).
   * Blob put happens BEFORE applyBatchEdit; DB create/unlink is inside this TX
   * so field edit + photo never diverge (same class of bug as slab-without-photo).
   * Photo rows are eternal (§1.9) — clear unlinks only (batchPatternId → null,
   * stoneTypeId kept as owner for CHECK).
   */
  patternPhotoOps?: {
    patternId: string;
    op: "set" | "clear";
    /** Required for set — result of putPhotoBlob. */
    storageKey?: string;
    takenAt?: Date;
  }[];
  /**
   * W8-A — новые узоры (только владелец, только партия с узорами). Код узора
   * выдаёт БД (default onx_new_code()) — тот же путь, что в приёмке
   * (intake-receipt: tx.batchPattern.create без code). `key` — временный id
   * из формы («new:3»), на него ссылаются строки локаций (newPatternKey).
   */
  newPatterns?: {
    key: string;
    description: string;
    thicknessMm: number | null;
    lengthMm: number | null;
    widthMm: number | null;
    slabsCount: number;
    areaM2: number;
    areaManual?: boolean;
    /** W11-A — размеры плит (как у patterns). */
    slabSizes?: SlabSize[] | null;
    /** Фото узора: blob уже загружен (putPhotoBlob), строка Photo — в этой TX. */
    photo?: { storageKey: string; takenAt?: Date };
  }[];
  /**
   * W8-A — убрать узоры (только владелец). Только узор без движений и связей
   * (patternRemovalBlocks); его локации удаляются в этой же транзакции.
   */
  removePatternIds?: string[];
  actorId: string;
  /** OWNER → can edit quantity; warehouse → dims/details only. */
  canEditQuantity: boolean;
};

function decStr(n: number | null): string | null {
  if (n === null) return null;
  return n.toFixed(3);
}

/**
 * ТЗ №19 §D — итог партии с узорами = Σ узоров (плиты и м²). `proposed` —
 * узоры из формы (перекрывают текущие по id); узор, не пришедший в форме,
 * считается по текущему значению. Партия без узоров → null (итог вводится).
 */
export function patternDerivedTotals(
  current: readonly { id: string; slabsCount: number; areaM2: number }[],
  proposed: readonly { id: string; slabsCount: number; areaM2: number }[],
): { slabsTotal: number; areaTotalM2: number } | null {
  if (current.length === 0) return null;
  const byId = new Map(proposed.map((p) => [p.id, p]));
  let slabs = 0;
  let area = 0;
  for (const c of current) {
    const p = byId.get(c.id) ?? c;
    slabs += p.slabsCount;
    area += p.areaM2;
  }
  return { slabsTotal: slabs, areaTotalM2: Math.round(area * 1000) / 1000 };
}

// ───────────────────────── W8-A: убрать узор ─────────────────────────

/**
 * Что держит узор (подгруппу) — причины, по которым его нельзя убрать.
 * Список сверен с prisma/schema.prisma (все модели с batchPatternId):
 *  • sale        — SaleRecord (Restrict) + счётчики узора slabsSold/areaSoldM2;
 *                  возвраты (SaleReturn) висят на продаже — их без продажи нет;
 *  • reservation — Reservation (SetNull — без проверки бронь молча потеряла бы узор);
 *  • broken      — Piece (Restrict): бой / куски, в т.ч. возврат «в остаток»;
 *  • slab        — Slab (Restrict): выделенные плиты (и шоу-рум — через плиту);
 *  • sample      — Sample (SetNull);
 *  • shipment    — ShipmentLine (SetNull);
 *  • photoRequest — PhotoRequest (Cascade, но Photo.photoRequestId — Restrict:
 *                  удаление упало бы; и чужой запрос молча пропал бы);
 *  • collection  — CollectionItem.stoneCode = код узора (ссылка клиенту /k/<код>).
 * Не держат (уходят вместе с узором): Photo, StoneTexture, StoneTraits (Cascade),
 * BatchLocation узора — удаляются в той же транзакции правки.
 * Корректировки (slabsAdjusted) — только на уровне партии, связи с узором нет.
 */
export type PatternLinkKind =
  | "sale"
  | "reservation"
  | "broken"
  | "slab"
  | "sample"
  | "shipment"
  | "photoRequest"
  | "collection";

export const PATTERN_LINK_KINDS: readonly PatternLinkKind[] = [
  "sale",
  "reservation",
  "broken",
  "slab",
  "sample",
  "shipment",
  "photoRequest",
  "collection",
];

type RemovalDb = Pick<
  PrismaClient,
  | "saleRecord"
  | "reservation"
  | "slab"
  | "piece"
  | "sample"
  | "shipmentLine"
  | "photoRequest"
  | "collectionItem"
>;

/**
 * Для каждого узора — список причин, почему его нельзя убрать (пусто = можно).
 * Один источник правды для страницы (кнопка гаснет с причиной) и для
 * applyBatchEdit (сервер отказывает сам, кнопку можно обойти).
 */
export async function patternRemovalBlocks(
  client: RemovalDb,
  patterns: readonly {
    id: string;
    code?: string | null;
    slabsSold: number;
    areaSoldM2: number | { toString(): string };
  }[],
): Promise<Map<string, PatternLinkKind[]>> {
  const result = new Map<string, PatternLinkKind[]>();
  if (patterns.length === 0) return result;
  const ids = patterns.map((p) => p.id);
  const codes = patterns.map((p) => p.code).filter((c): c is string => !!c);
  const where = { batchPatternId: { in: ids } };
  const sel = { batchPatternId: true } as const;
  const [sales, res, slabs, pieces, samples, lines, photoReqs, items] = await Promise.all([
    client.saleRecord.findMany({ where, select: sel, distinct: ["batchPatternId"] }),
    client.reservation.findMany({ where, select: sel, distinct: ["batchPatternId"] }),
    client.slab.findMany({ where, select: sel, distinct: ["batchPatternId"] }),
    client.piece.findMany({ where, select: sel, distinct: ["batchPatternId"] }),
    client.sample.findMany({ where, select: sel, distinct: ["batchPatternId"] }),
    client.shipmentLine.findMany({ where, select: sel, distinct: ["batchPatternId"] }),
    client.photoRequest.findMany({ where, select: sel, distinct: ["batchPatternId"] }),
    codes.length > 0
      ? client.collectionItem.findMany({
          where: { stoneCode: { in: codes } },
          select: { stoneCode: true },
          distinct: ["stoneCode"],
        })
      : Promise.resolve([] as { stoneCode: string }[]),
  ]);
  const has = (rows: readonly { batchPatternId: string | null }[]) =>
    new Set(rows.map((r) => r.batchPatternId));
  const sets: Record<Exclude<PatternLinkKind, "collection">, Set<string | null>> = {
    sale: has(sales),
    reservation: has(res),
    broken: has(pieces),
    slab: has(slabs),
    sample: has(samples),
    shipment: has(lines),
    photoRequest: has(photoReqs),
  };
  const inCollections = new Set(items.map((i) => i.stoneCode));
  for (const p of patterns) {
    const kinds: PatternLinkKind[] = [];
    const soldCounter = p.slabsSold > 0 || Number(p.areaSoldM2.toString()) > 1e-9;
    for (const k of PATTERN_LINK_KINDS) {
      if (k === "collection") {
        if (p.code && inCollections.has(p.code)) kinds.push(k);
      } else if (sets[k].has(p.id) || (k === "sale" && soldCounter)) {
        kinds.push(k);
      }
    }
    result.set(p.id, kinds);
  }
  return result;
}

/** «продажи, брони» — причины одной строкой на языке интерфейса. */
export function patternLinkKindsText(
  kinds: readonly PatternLinkKind[],
  locale: Locale = "ru",
): string {
  const t = priemka[locale].linkKind;
  return kinds.map((k) => t[k]).join(", ");
}

function sameNum(a: number | null, b: number | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return Math.abs(a - b) < 1e-9;
}

// ───────────────────────── apply ─────────────────────────

/**
 * Редактирование партии одной транзакцией:
 * 1) lockBatchForUpdate
 * 2) re-read counters + remainders + holds
 * 3) assert floor via freeRemainderFromAggregate
 * 4) conditional updateMany (sold counters + expected totals pin)
 * 5) replace locations; update patterns (with sold floors)
 * 6) AuditLog ADJUSTMENT old→new
 */
/**
 * T-17 — площадь поштучной партии при правке: прежняя + (добавленные плиты ×
 * номинал нового габарита). Размер сам по себе м² не меняет (чисто).
 */
export function trackedBatchArea(
  curSlabs: number | null,
  curArea: number | null,
  curManual: boolean,
  next: { slabsTotal: number | null; lengthMm: number | null; widthMm: number | null },
): { areaTotalM2: number | null; areaManual: boolean } {
  if (curSlabs === null || curArea === null || next.slabsTotal === null) {
    return { areaTotalM2: curArea, areaManual: curManual };
  }
  const added = next.slabsTotal - curSlabs;
  const unit =
    next.lengthMm && next.widthMm
      ? (next.lengthMm * next.widthMm) / 10_000
      : curSlabs > 0
        ? curArea / curSlabs
        : 0;
  const area = added === 0 ? curArea : Math.max(0, Math.round((curArea + added * unit) * 1000) / 1000);
  return { areaTotalM2: area, areaManual: curManual };
}

export async function applyBatchEdit(
  input: BatchEditInput,
  deps: { db?: PrismaClient } = {},
): Promise<{ batchId: string; changes: FieldChange[] }> {
  const client = deps.db ?? db;
  const locale = input.locale ?? "ru";
  const b = priemka[locale].be;
  const v = priemka[locale].val;

  return client.$transaction(async (tx) => {
    await lockBatchForUpdate(tx, input.batchId);

    const batch = await tx.batch.findUnique({
      where: { id: input.batchId },
      select: {
        id: true,
        stoneTypeId: true,
        trackSlabs: true,
        slabsTotal: true,
        areaTotalM2: true,
        areaManual: true,
        slabsAdjusted: true,
        areaAdjustedM2: true,
        slabsSoldDirect: true,
        areaSoldDirectM2: true,
        lengthMm: true,
        widthMm: true,
        thicknessMm: true,
        supplierNote: true,
        arrivedAt: true,
        stoneType: { select: { name: true } },
        patterns: {
          select: {
            id: true,
            description: true,
            thicknessMm: true,
            lengthMm: true,
            widthMm: true,
            slabSizes: true,
            slabsCount: true,
            areaM2: true,
            areaManual: true,
            slabsSold: true,
            areaSoldM2: true,
            code: true,
            photos: {
              where: { kind: "SAMPLE" },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { id: true },
            },
          },
        },
        locations: {
          select: {
            id: true,
            block: true,
            landmark: true,
            slabsHere: true,
            areaHereM2: true,
            batchPatternId: true,
          },
        },
      },
    });
    if (!batch) {
      throw new BatchEditError("NOT_FOUND", b.notFound);
    }

    // Concurrency pin: counters or totals already moved → conflict.
    const curArea = batch.areaTotalM2 === null ? null : Number(batch.areaTotalM2);
    // T-17 — поштучная партия = её плиты: м² партии следуют за плитами (обмер —
    // на экране «Плиты партии»), а не за габаритом партии. Иначе правка размера
    // оставляла бы «хвост» м² без плит. Меняется только число плит: каждая
    // добавленная плита — плюс её номинал (их потом заводит «Завести оставшиеся»).
    if (batch.trackSlabs && batch.patterns.length === 0) {
      input = { ...input, ...trackedBatchArea(batch.slabsTotal, curArea, batch.areaManual, input) };
    }
    const curSoldArea = Number(batch.areaSoldDirectM2);
    if (
      batch.slabsSoldDirect !== input.expected.slabsSoldDirect ||
      Math.abs(curSoldArea - input.expected.areaSoldDirectM2) > 1e-9 ||
      batch.slabsTotal !== input.expected.slabsTotal ||
      !sameNum(curArea, input.expected.areaTotalM2)
    ) {
      throw new BatchEditError(
        "CONFLICT",
        b.changed,
      );
    }

    const remMap = await getBatchRemainders(tx as unknown as PrismaClient, [
      batch.id,
    ]);
    const holdMap = await getBatchReservationHolds(
      tx as unknown as PrismaClient,
      [batch.id],
    );
    const agg = remMap.get(batch.id) ?? EMPTY_AGGREGATE;
    const hold = holdMap.get(batch.id) ?? EMPTY_HOLD;
    // Остатки узоров (pattern-stock) — один раз за правку, под замком партии.
    let stockCache: Promise<Map<string, PatternStock>> | null = null;
    const patternStock = () => (stockCache ??= loadPatternStock(tx, [batch.id]));

    // ── W8-A — добавить / убрать узоры. Только владелец (тот же признак, что
    // и количество), только у партии с узорами (однородную в узоры здесь не
    // превращаем), минимум один узор остаётся. Всё — в этой же транзакции. ──
    const removeIds = [...new Set(input.removePatternIds ?? [])];
    const removed = new Set(removeIds);
    const newPats = (input.newPatterns ?? []).map((np) => {
      // ТЗ №22 — м² узора хранятся с 2 знаками (как у правленых узоров).
      const r = Math.round(np.areaM2 * 100) / 100;
      return r > 0 ? { ...np, areaM2: r } : np;
    });
    const patById = new Map(batch.patterns.map((p) => [p.id, p]));
    if ((removeIds.length > 0 || newPats.length > 0) && !input.canEditQuantity) {
      throw new BatchEditError("FORBIDDEN_QTY", b.ownerPatternAddRemove, "patterns");
    }
    if (newPats.length > 0 && batch.patterns.length === 0) {
      throw new BatchEditError("INVALID_INPUT", b.uniformNoPatterns, "patterns");
    }
    for (const id of removeIds) {
      if (!patById.has(id)) {
        throw new BatchEditError("INVALID_INPUT", b.patternNotInBatch, "patterns");
      }
    }
    if (input.patterns.some((p) => removed.has(p.id))) {
      throw new BatchEditError("INVALID_INPUT", b.patternNotInBatch, "patterns");
    }
    if (
      batch.patterns.length > 0 &&
      batch.patterns.length - removeIds.length + newPats.length < 1
    ) {
      throw new BatchEditError("INVALID_INPUT", b.lastPattern, "patterns");
    }
    const newKeys = new Set<string>();
    for (const np of newPats) {
      if (!np.key || newKeys.has(np.key) || patById.has(np.key)) {
        throw new BatchEditError("INVALID_INPUT", b.patternNotInBatch, "patterns");
      }
      newKeys.add(np.key);
      const ea = priemka[locale].ea;
      if (!Number.isSafeInteger(np.slabsCount) || np.slabsCount < 1 || np.slabsCount > MAX_INT_FIELD) {
        throw new BatchEditError("INVALID_INPUT", ea.patSlabs, "patterns");
      }
      if (!(Number.isFinite(np.areaM2) && np.areaM2 > 0 && np.areaM2 <= MAX_DECIMAL_FIELD)) {
        throw new BatchEditError("INVALID_INPUT", ea.patArea, "patterns");
      }
      if (
        (np.lengthMm !== null && !(Number.isSafeInteger(np.lengthMm) && np.lengthMm > 0)) ||
        (np.widthMm !== null && !(Number.isSafeInteger(np.widthMm) && np.widthMm > 0))
      ) {
        throw new BatchEditError("INVALID_INPUT", ea.patLength, "patterns");
      }
    }
    if (removeIds.length > 0) {
      // Под замком партии: продажа/бронь/бой/образец берут тот же замок, так
      // что между проверкой и удалением новая связь не появится.
      const blocks = await patternRemovalBlocks(
        tx as unknown as RemovalDb,
        removeIds.map((id) => patById.get(id)!),
      );
      for (const id of removeIds) {
        const kinds = blocks.get(id) ?? [];
        if (kinds.length > 0) {
          throw new BatchEditError(
            "BELOW_FLOOR",
            b.patRemoveBlocked(patById.get(id)!.description, patternLinkKindsText(kinds, locale)),
            "patterns",
          );
        }
      }
    }
    // Локации убранного узора уходят вместе с ним (форма их уже не шлёт; если
    // прислала — всё равно не оставляем: иначе FK SetNull молча превратил бы
    // их в «весь приход»).
    input = {
      ...input,
      locations: input.locations.filter(
        (l) => !(l.batchPatternId && removed.has(l.batchPatternId)),
      ),
    };
    for (const l of input.locations) {
      if (
        (l.newPatternKey && !newKeys.has(l.newPatternKey)) ||
        (l.newPatternKey && l.batchPatternId)
      ) {
        throw new BatchEditError("INVALID_INPUT", b.locPatternNotInBatch, "locations");
      }
    }

    // ── W11-A — размеры плит узора: размер — как L×W (правит и склад), но
    // строк ровно столько, сколько плит (у не-владельца плиты — прежние).
    // Размер узора (lengthMm/widthMm) = первая плита; все одинаковые → null.
    const oldSizesById = new Map(
      batch.patterns.map((p) => [p.id, slabSizesFromJson(p.slabSizes)]),
    );
    const checkSizes = (
      sizes: SlabSize[] | null | undefined,
      slabs: number,
      field: string,
    ): void => {
      if (!sizes) return;
      const ok =
        sizes.length === slabs &&
        sizes.length <= MAX_SLAB_SIZE_ROWS &&
        sizes.every(
          (x) =>
            Number.isSafeInteger(x.lengthMm) &&
            x.lengthMm > 0 &&
            x.lengthMm <= MAX_INT_FIELD &&
            Number.isSafeInteger(x.widthMm) &&
            x.widthMm > 0 &&
            x.widthMm <= MAX_INT_FIELD,
        );
      if (!ok) {
        throw new BatchEditError(
          "INVALID_INPUT",
          slabs > MAX_SLAB_SIZE_ROWS ? v.slabSizesMax(MAX_SLAB_SIZE_ROWS) : v.patSizesCount(slabs),
          field,
        );
      }
    };
    const withSizes = <T extends { lengthMm: number | null; widthMm: number | null; slabSizes?: SlabSize[] | null }>(
      p: T,
    ): T => {
      if (!p.slabSizes) return p;
      return {
        ...p,
        lengthMm: p.slabSizes[0].lengthMm,
        widthMm: p.slabSizes[0].widthMm,
        slabSizes: normalizeSlabSizes(p.slabSizes),
      };
    };
    input = {
      ...input,
      patterns: input.patterns.map((p, pi) => {
        const old = patById.get(p.id);
        if (!old) return p;
        // Не владелец плиты не меняет (проверка ниже) — строк = прежние плиты.
        const slabs = input.canEditQuantity ? p.slabsCount : old.slabsCount;
        const sizes = p.slabSizes === undefined ? oldSizesById.get(p.id) : p.slabSizes;
        checkSizes(sizes, slabs, `pat-${pi}-sizes`);
        return withSizes(p);
      }),
    };
    for (const np of newPats) checkSizes(np.slabSizes, np.slabsCount, "patterns");
    const newPatsSized = newPats.map((np) => withSizes(np));

    // T-17 — поштучная партия С УЗОРАМИ: м² узора = м² его плит (обмер — на
    // экране «Плиты партии»). Размер узора площадь не меняет; меняется только
    // число плит — каждая добавленная/убранная плита = её номинал. Иначе правка
    // размера сдвигала м² узора и партии (Σ узоров) в сторону от суммы плит, и у
    // партии появлялся «хвост» м² без плит (или минус). Присланные м² игнорируем.
    if (batch.trackSlabs && batch.patterns.length > 0) {
      input = {
        ...input,
        patterns: input.patterns.map((p) => {
          const old = patById.get(p.id);
          if (!old) return p;
          const slabs = input.canEditQuantity ? p.slabsCount : old.slabsCount;
          const next = trackedBatchArea(old.slabsCount, Number(old.areaM2), old.areaManual, {
            slabsTotal: slabs,
            lengthMm: p.lengthMm,
            widthMm: p.widthMm,
          });
          return { ...p, areaM2: next.areaTotalM2 ?? p.areaM2 };
        }),
      };
    }

    // ТЗ №19 §D — у партии с узорами «Плиты / Площадь» ВЫЧИСЛЯЕМЫЕ: = Σ узоров
    // (новые значения узоров поверх текущих). Введённое в форме игнорируется.
    // Кто не может менять количество — оставляем текущий итог партии: узоры он
    // тоже не меняет (проверка ниже), а legacy-расхождение не должно блокировать
    // ему правку размеров/локаций.
    // ТЗ №22 — изменённые м² узора хранятся с 2 знаками; не тронутые
    // (старые, с 3 знаками) остаются как были.
    const oldPatArea = new Map(batch.patterns.map((p) => [p.id, Number(p.areaM2)]));
    input = {
      ...input,
      patterns: input.patterns.map((p) => {
        const o = oldPatArea.get(p.id);
        if (o !== undefined && Math.abs(o - p.areaM2) <= 1e-9) return p;
        const r = Math.round(p.areaM2 * 100) / 100;
        return r > 0 ? { ...p, areaM2: r } : p;
      }),
    };

    // W7-A B3 — авто-узор (areaManual = false): сменили размер → м² узора
    // пересчитываем здесь же, кто бы ни правил размер (размеры правит и
    // склад). Плиты — новые у владельца, текущие у остальных (количество
    // меняет только владелец). Ручные / старые узоры (areaManual ≠ false) —
    // как были. Пересчитанные id — в autoPatArea (это не «правка количества»).
    const autoPatArea = new Map<string, number>();
    const oldPatById = new Map(batch.patterns.map((p) => [p.id, p]));
    input = {
      ...input,
      patterns: input.patterns.map((p) => {
        const old = oldPatById.get(p.id);
        if (!old || old.areaManual !== false) return p;
        // T-17 — у поштучной партии м² узора идут за плитами (см. выше).
        if (batch.trackSlabs) return p;
        // Владелец сам выбрал «Вручную/Авто» (форма уже посчитала авто).
        if (input.canEditQuantity && p.areaManual !== undefined) return p;
        // W11-A — размеры плит — тоже размер: поменяли → м² = сумма плит.
        const oldSizes = oldSizesById.get(p.id) ?? null;
        const newSizes = p.slabSizes === undefined ? oldSizes : p.slabSizes;
        const sizeChanged =
          p.lengthMm !== old.lengthMm ||
          p.widthMm !== old.widthMm ||
          !sameSlabSizes(newSizes, oldSizes);
        if (!sizeChanged) return p;
        const slabs = input.canEditQuantity ? p.slabsCount : old.slabsCount;
        const a = newSizes
          ? patternAutoAreaM2(p.lengthMm, p.widthMm, slabs, newSizes)
          : computeAreaM2(p.lengthMm, p.widthMm, slabs);
        if (a === null) return p;
        const r = roundArea2(a);
        autoPatArea.set(p.id, r);
        return { ...p, areaM2: r };
      }),
    };

    // W8-A — итог = Σ оставшихся узоров + новые (убранные не считаются).
    const derived = patternDerivedTotals(
      [
        ...batch.patterns
          .filter((p) => !removed.has(p.id))
          .map((p) => ({
            id: p.id,
            slabsCount: p.slabsCount,
            areaM2: Number(p.areaM2),
          })),
        ...newPatsSized.map((np) => ({ id: np.key, slabsCount: np.slabsCount, areaM2: np.areaM2 })),
      ],
      input.patterns,
    );
    // Не-владелец: плиты партии те же; м² партии сдвигаются ровно на
    // пересчёт авто-узоров (итог = Σ узоров сохраняется), остальное — как было.
    let autoDelta = 0;
    for (const [id, r] of autoPatArea) {
      autoDelta += r - Number(oldPatById.get(id)!.areaM2);
    }
    let qty: { slabsTotal: number | null; areaTotalM2: number | null } =
      derived === null
        ? { slabsTotal: input.slabsTotal, areaTotalM2: input.areaTotalM2 }
        : input.canEditQuantity
          ? derived
          : {
              slabsTotal: batch.slabsTotal,
              areaTotalM2:
                curArea === null
                  ? null
                  : Math.round((curArea + autoDelta) * 1000) / 1000,
            };
    // Пересчёт м² из-за размера (не ручная правка количества) — разрешён всем,
    // кто правит размеры.
    let autoQty = derived !== null && !input.canEditQuantity && autoPatArea.size > 0;

    // W7-A B3 (однородная партия) — то же для площади партии «Авто»: склад
    // сменил длину/ширину → м² = плит × новый размер. Форма склада показывает
    // этот пересчёт; прислать можно текущую площадь или пересчитанную.
    if (
      derived === null &&
      !input.canEditQuantity &&
      !batch.trackSlabs &&
      batch.areaManual === false &&
      batch.slabsTotal !== null &&
      (input.lengthMm !== batch.lengthMm || input.widthMm !== batch.widthMm) &&
      input.slabsTotal === batch.slabsTotal
    ) {
      const a = computeAreaM2(input.lengthMm, input.widthMm, batch.slabsTotal);
      if (a !== null) {
        const r = roundArea2(a);
        if (sameNum(input.areaTotalM2, curArea) || sameNum(input.areaTotalM2, r)) {
          qty = { slabsTotal: batch.slabsTotal, areaTotalM2: r };
          autoQty = true;
        }
      }
    }

    const qtyChanging =
      batch.slabsTotal !== qty.slabsTotal ||
      !sameNum(curArea, qty.areaTotalM2);

    if (qtyChanging && !input.canEditQuantity && !autoQty) {
      throw new BatchEditError(
        "FORBIDDEN_QTY",
        b.ownerQty,
        "slabsTotal",
      );
    }

    // Pattern quantity changes also require owner.
    const existingPat = new Map(batch.patterns.map((p) => [p.id, p]));
    for (const [pi, p] of input.patterns.entries()) {
      const old = existingPat.get(p.id);
      if (!old) {
        throw new BatchEditError(
          "INVALID_INPUT",
          b.patternNotInBatch,
          "patterns",
        );
      }
      const oldArea = Number(old.areaM2);
      const areaChangedByHand =
        Math.abs(oldArea - p.areaM2) > 1e-9 && !autoPatArea.has(p.id);
      if (
        (old.slabsCount !== p.slabsCount || areaChangedByHand) &&
        !input.canEditQuantity
      ) {
        throw new BatchEditError(
          "FORBIDDEN_QTY",
          b.ownerPatternQty,
          old.slabsCount !== p.slabsCount ? `pat-${pi}-slabs` : `pat-${pi}-area`,
        );
      }
      // Pattern sold floor
      if (p.slabsCount < old.slabsSold) {
        throw new BatchEditError(
          "BELOW_FLOOR",
          b.patSlabsFloor(old.description, old.slabsSold),
          `pat-${pi}-slabs`,
        );
      }
      const soldArea = Number(old.areaSoldM2);
      if (p.areaM2 + 1e-9 < soldArea) {
        throw new BatchEditError(
          "BELOW_FLOOR",
          b.patAreaFloor(old.description, formatArea2(soldArea)),
          `pat-${pi}-area`,
        );
      }
    }

    // W7-A B3 — м² узора уменьшаются (новый размер или ручная правка): не
    // ниже уже занятого — продано, выделено/бой и в бронях/образцах этого
    // узора. Остаток узора — из общего расчёта (pattern-stock), не свой.
    const shrinking = [...input.patterns.entries()].filter(([, p]) => {
      const old = existingPat.get(p.id);
      return old !== undefined && p.areaM2 < Number(old.areaM2) - 1e-9;
    });
    if (shrinking.length > 0) {
      const stock = await patternStock();
      for (const [pi, p] of shrinking) {
        const ps = stock.get(p.id);
        if (!ps) continue;
        const old = existingPat.get(p.id)!;
        const used = Number(old.areaM2) - (ps.areaFreeM2 - ps.hold.areaM2);
        if (p.areaM2 + 1e-9 < used) {
          throw new BatchEditError(
            "BELOW_FLOOR",
            b.patAreaHeld(old.description, formatArea2(p.areaM2), formatArea2(used)),
            autoPatArea.has(p.id) ? `pat-${pi}-len` : `pat-${pi}-area`,
          );
        }
      }
    }

    // ── Локации: принадлежность id и «Что здесь» этой партии ──
    const existingLocIds = new Set(batch.locations.map((l) => l.id));
    const keptLocIds = new Set<string>();
    for (const l of input.locations) {
      if (l.id) {
        if (!existingLocIds.has(l.id) || keptLocIds.has(l.id)) {
          throw new BatchEditError(
            "INVALID_INPUT",
            b.locNotInBatch,
            "locations",
          );
        }
        keptLocIds.add(l.id);
      }
      if (l.batchPatternId && !existingPat.has(l.batchPatternId)) {
        throw new BatchEditError(
          "INVALID_INPUT",
          b.locPatternNotInBatch,
          "locations",
        );
      }
    }

    // ── W7-A B6 — м² в строке локации: пусто → авто, как в приёмке: доля
    // м² узора (строка с узором) или партии (однородная партия) по плитам.
    // «Весь приход» в партии с узорами считать не из чего — как ввели.
    const finalPat = new Map(
      batch.patterns.map((p) => [p.id, { slabs: p.slabsCount, area: Number(p.areaM2) }]),
    );
    for (const p of input.patterns) {
      finalPat.set(p.id, { slabs: p.slabsCount, area: p.areaM2 });
    }
    for (const np of newPatsSized) {
      finalPat.set(np.key, { slabs: np.slabsCount, area: np.areaM2 });
    }
    input = {
      ...input,
      locations: input.locations.map((l) => {
        if (l.areaHereM2 !== null || l.slabsHere === null) return l;
        let a: number | null = null;
        const pid = l.batchPatternId ?? l.newPatternKey ?? null;
        if (pid) {
          const fp = finalPat.get(pid);
          a = fp ? shareAreaM2(fp.area, fp.slabs, l.slabsHere) : null;
        } else if (batch.patterns.length === 0) {
          a = shareAreaM2(qty.areaTotalM2, qty.slabsTotal, l.slabsHere);
        }
        return a === null ? l : { ...l, areaHereM2: a };
      }),
    };

    const proposed: BatchTotalsInput = {
      slabsTotal: qty.slabsTotal,
      areaTotalM2: qty.areaTotalM2,
      slabsAdjusted: batch.slabsAdjusted,
      areaAdjustedM2: Number(batch.areaAdjustedM2),
      slabsSoldDirect: batch.slabsSoldDirect,
      areaSoldDirectM2: curSoldArea,
    };

    // ── ТЗ №18 §4 — сверка раскладки при правке (та же, что в приёмке, но
    // терпимо к незаполненным строкам: «плит здесь» в правке необязательно,
    // старые партии заводились без раскладки). Строгая сверка — только когда
    // раскладка задана полностью.
    // W10-A — локации держат то, что ФИЗИЧЕСКИ ещё на складе: продажа, бой и
    // выделение плиты уменьшают slabsHere/areaHereM2 (takeFromLocationsInTx).
    // Поэтому сверяем не с итогом приёмки, а с ОСТАТКОМ (до броней/образцов —
    // они ещё лежат на месте): однородная партия — freeRemainderFromAggregate,
    // партия с узорами — по каждому узору computePatternFree (pattern-stock).
    // Новые значения итогов/узоров этой правки учитываются. ──
    if (input.locations.length > 0) {
      let remainSlabs: number | null;
      let remainArea: number | null;
      /** Итог (без вычета ушедшего) — пока ничего не ушло, текст ошибки прежний. */
      let totalSlabs: number | null = qty.slabsTotal;
      let totalArea: number | null = qty.areaTotalM2;
      /** Остаток каждого узора: id (новый узор — key) → плиты / м²; total — плит в узоре. */
      const patRemain = new Map<
        string,
        { description: string; slabs: number; area: number; total: number; totalArea: number }
      >();
      if (batch.patterns.length > 0) {
        // Плиты/бой узора — это плиты/бой партии: у партии их нет → у узоров
        // тоже (не читаем лишний раз).
        const stock =
          agg.slabCount + agg.pieceCount > 0 ? await patternStock() : null;
        const proposedPat = new Map(input.patterns.map((p) => [p.id, p]));
        for (const old of batch.patterns) {
          if (removed.has(old.id)) continue;
          const p = proposedPat.get(old.id);
          const free = computePatternFree(
            {
              slabsCount: p?.slabsCount ?? old.slabsCount,
              areaM2: p?.areaM2 ?? Number(old.areaM2),
              slabsSold: old.slabsSold,
              areaSoldM2: Number(old.areaSoldM2),
              lengthMm: p ? p.lengthMm : old.lengthMm,
              widthMm: p ? p.widthMm : old.widthMm,
              areaManual: (input.canEditQuantity ? p?.areaManual : undefined) ?? old.areaManual,
            },
            stock?.get(old.id)?.movements ?? EMPTY_PATTERN_AGGREGATE,
          );
          patRemain.set(old.id, {
            description: p?.description ?? old.description,
            slabs: Math.max(0, free.slabsFree),
            area: Math.max(0, free.areaFreeM2),
            total: p?.slabsCount ?? old.slabsCount,
            totalArea: p?.areaM2 ?? Number(old.areaM2),
          });
        }
        for (const np of newPatsSized) {
          patRemain.set(np.key, {
            description: np.description,
            slabs: np.slabsCount,
            area: np.areaM2,
            total: np.slabsCount,
            totalArea: np.areaM2,
          });
        }
        remainSlabs = 0;
        remainArea = 0;
        totalSlabs = 0;
        totalArea = 0;
        for (const r of patRemain.values()) {
          remainSlabs += r.slabs;
          remainArea += r.area;
          totalSlabs += r.total;
          totalArea += r.totalArea;
        }
      } else {
        const free = freeRemainderFromAggregate(proposed, agg);
        remainSlabs = physicalSlabsRemaining(
          free,
          homogeneousUnitAreaM2({
            lengthMm: input.lengthMm,
            widthMm: input.widthMm,
            slabsTotal: qty.slabsTotal,
            areaTotalM2: qty.areaTotalM2 === null ? null : String(qty.areaTotalM2),
          }),
        );
        remainArea = free.areaFreeM2 === null ? null : Math.max(0, free.areaFreeM2);
      }

      // §4.2 — по узору нельзя разложить больше, чем в нём осталось.
      for (const [pid, r] of patRemain) {
        const rows = input.locations.filter(
          (l) => (l.batchPatternId ?? l.newPatternKey ?? null) === pid,
        );
        const placed = rows.reduce((s, l) => s + (l.slabsHere ?? 0), 0);
        if (placed > r.slabs) {
          throw new BatchEditError(
            "INVALID_INPUT",
            r.slabs === r.total
              ? v.patOverPlaced(r.description, placed, r.total)
              : b.patOverPlacedRemain(r.description, placed, r.slabs),
            "locations",
          );
        }
      }
      // §4.3 — суммы по локациям сходятся с остатком партии (плиты и м²).
      if (
        qty.slabsTotal !== null &&
        remainSlabs !== null &&
        input.locations.every((l) => l.slabsHere !== null)
      ) {
        const sumSlabs = input.locations.reduce(
          (s, l) => s + (l.slabsHere ?? 0),
          0,
        );
        if (sumSlabs !== remainSlabs) {
          throw new BatchEditError(
            "INVALID_INPUT",
            remainSlabs === totalSlabs
              ? b.slabsSumMismatch(sumSlabs, remainSlabs)
              : b.slabsRemainMismatch(sumSlabs, remainSlabs),
            "locations",
          );
        }
      }
      if (
        qty.areaTotalM2 !== null &&
        remainArea !== null &&
        input.locations.every((l) => l.areaHereM2 !== null)
      ) {
        const sumArea = input.locations.reduce(
          (s, l) => s + (l.areaHereM2 ?? 0),
          0,
        );
        if (Math.abs(sumArea - remainArea) > 0.01) {
          throw new BatchEditError(
            "INVALID_INPUT",
            totalArea !== null && Math.abs(remainArea - totalArea) <= 1e-9
              ? b.areaSumMismatch(formatArea2(sumArea), formatArea2(remainArea))
              : b.areaRemainMismatch(formatArea2(sumArea), formatArea2(remainArea)),
            "locations",
          );
        }
      }
    }

    if (qtyChanging || input.canEditQuantity) {
      const floor = assertQuantityAboveFloor(proposed, agg, hold, locale);
      if (!floor.ok) {
        throw new BatchEditError("BELOW_FLOOR", floor.message, floor.field);
      }
    }

    // Dimensions always editable: length/width if set must be positive pair.
    if (
      (input.lengthMm === null) !== (input.widthMm === null) ||
      (input.lengthMm !== null && input.lengthMm <= 0) ||
      (input.widthMm !== null && input.widthMm <= 0)
    ) {
      throw new BatchEditError(
        "INVALID_INPUT",
        b.lenWidthPair,
        "lengthMm",
      );
    }

    const changes: FieldChange[] = [];
    const push = (
      field: string,
      oldV: string | number | null,
      newV: string | number | null,
    ) => {
      if (oldV === newV) return;
      if (
        typeof oldV === "number" &&
        typeof newV === "number" &&
        Math.abs(oldV - newV) < 1e-9
      ) {
        return;
      }
      changes.push({ field, old: oldV, new: newV });
    };

    push("slabsTotal", batch.slabsTotal, qty.slabsTotal);
    push("areaTotalM2", curArea, qty.areaTotalM2);
    // ТЗ №22 — «Авто ↔ Вручную» тоже изменение (только кто правит количество).
    const newAreaManual = input.canEditQuantity ? input.areaManual : undefined;
    if (newAreaManual !== undefined) {
      push("areaManual", batch.areaManual ? 1 : 0, newAreaManual ? 1 : 0);
    }
    push("lengthMm", batch.lengthMm, input.lengthMm);
    push("widthMm", batch.widthMm, input.widthMm);
    push("thicknessMm", thicknessToNumber(batch.thicknessMm), input.thicknessMm);
    push(
      "supplierNote",
      batch.supplierNote?.trim() || null,
      input.supplierNote?.trim() || null,
    );
    const oldDay = batch.arrivedAt.toISOString().slice(0, 10);
    const newDay = input.arrivedAt.toISOString().slice(0, 10);
    push("arrivedAt", oldDay, newDay);

    for (const p of input.patterns) {
      const old = existingPat.get(p.id)!;
      push(`pattern.${p.id}.description`, old.description, p.description);
      push(
        `pattern.${p.id}.thicknessMm`,
        thicknessToNumber(old.thicknessMm),
        p.thicknessMm,
      );
      push(`pattern.${p.id}.lengthMm`, old.lengthMm, p.lengthMm);
      push(`pattern.${p.id}.widthMm`, old.widthMm, p.widthMm);
      // W11-A — размеры плит: «280×160, 278×158» / null (один размер).
      if (p.slabSizes !== undefined) {
        const oldSizes = oldSizesById.get(p.id) ?? null;
        if (!sameSlabSizes(oldSizes, p.slabSizes)) {
          push(
            `pattern.${p.id}.slabSizes`,
            oldSizes ? slabSizesText(oldSizes) : null,
            p.slabSizes ? slabSizesText(p.slabSizes) : null,
          );
        }
      }
      push(`pattern.${p.id}.slabsCount`, old.slabsCount, p.slabsCount);
      push(`pattern.${p.id}.areaM2`, Number(old.areaM2), p.areaM2);
      if (input.canEditQuantity && p.areaManual !== undefined) {
        push(`pattern.${p.id}.areaManual`, old.areaManual ? 1 : 0, p.areaManual ? 1 : 0);
      }
    }

    // Pattern photos — audit old photo id → new id | null (unlink).
    const photoOps = input.patternPhotoOps ?? [];
    for (const op of photoOps) {
      if (!existingPat.has(op.patternId) || removed.has(op.patternId)) {
        throw new BatchEditError(
          "INVALID_INPUT",
          b.patternNotInBatchPhoto,
          "patterns",
        );
      }
      if (op.op === "set" && !op.storageKey) {
        throw new BatchEditError(
          "INVALID_INPUT",
          b.noPatternPhotoFile,
          "patterns",
        );
      }
      const oldPhotoId =
        existingPat.get(op.patternId)!.photos[0]?.id ?? null;
      if (op.op === "set") {
        push(`pattern.${op.patternId}.photo`, oldPhotoId, "new");
      } else {
        // clear: only meaningful if something was linked
        if (oldPhotoId) {
          push(`pattern.${op.patternId}.photo`, oldPhotoId, null);
        }
      }
    }

    // W8-A — добавленные / убранные узоры. Новое значение «добавлен» получит
    // код узора после create (код выдаёт БД) — ниже, в записи.
    const addedChanges: FieldChange[] = newPatsSized.map((np) => {
      const ch: FieldChange = { field: "patternAdded", old: null, new: np.description };
      changes.push(ch);
      return ch;
    });
    for (const id of removeIds) {
      const p = patById.get(id)!;
      push("patternRemoved", `${p.description} (${p.code})`, null);
    }

    // Locations: compare serialised (ТЗ №18 §3 — привязка «Что здесь» тоже
    // содержимое строки: правка только узора — это правка локации).
    const oldLoc = batch.locations
      .map(
        (l) =>
          `${l.block}|${l.landmark}|${l.slabsHere ?? ""}|${l.areaHereM2 ?? ""}|${l.batchPatternId ?? ""}`,
      )
      .sort()
      .join(";");
    const newLoc = input.locations
      .map(
        (l) =>
          `${l.block}|${l.landmark}|${l.slabsHere ?? ""}|${l.areaHereM2 ?? ""}|${l.batchPatternId ?? l.newPatternKey ?? ""}`,
      )
      .sort()
      .join(";");
    if (oldLoc !== newLoc) {
      push("locations", oldLoc || null, newLoc || null);
    }

    if (changes.length === 0) {
      throw new BatchEditError("NO_CHANGES", b.noChanges);
    }

    // Conditional UPDATE — sold counters + previous totals (sale-path discipline).
    const updated = await tx.batch.updateMany({
      where: {
        id: batch.id,
        slabsSoldDirect: input.expected.slabsSoldDirect,
        areaSoldDirectM2: input.expected.areaSoldDirectM2.toFixed(3),
        ...(input.expected.slabsTotal === null
          ? { slabsTotal: null }
          : { slabsTotal: input.expected.slabsTotal }),
        ...(input.expected.areaTotalM2 === null
          ? { areaTotalM2: null }
          : { areaTotalM2: input.expected.areaTotalM2.toFixed(3) }),
      },
      data: {
        slabsTotal: qty.slabsTotal,
        areaTotalM2:
          qty.areaTotalM2 === null ? null : qty.areaTotalM2.toFixed(3),
        lengthMm: input.lengthMm,
        widthMm: input.widthMm,
        thicknessMm: input.thicknessMm,
        supplierNote: input.supplierNote?.trim() || null,
        arrivedAt: input.arrivedAt,
        ...(newAreaManual !== undefined ? { areaManual: newAreaManual } : {}),
      },
    });
    if (updated.count === 0) {
      throw new BatchEditError(
        "CONFLICT",
        b.changedParallel,
      );
    }

    // Patterns — conditional on sold counters for qty fields.
    for (const p of input.patterns) {
      const old = existingPat.get(p.id)!;
      const patUp = await tx.batchPattern.updateMany({
        where: {
          id: p.id,
          batchId: batch.id,
          slabsSold: old.slabsSold,
          areaSoldM2: Number(old.areaSoldM2).toFixed(3),
        },
        data: {
          description: p.description,
          thicknessMm: p.thicknessMm,
          lengthMm: p.lengthMm,
          widthMm: p.widthMm,
          slabsCount: p.slabsCount,
          areaM2: p.areaM2.toFixed(3),
          ...(input.canEditQuantity && p.areaManual !== undefined
            ? { areaManual: p.areaManual }
            : {}),
          ...(p.slabSizes !== undefined
            ? { slabSizes: p.slabSizes ?? Prisma.DbNull }
            : {}),
        },
      });
      if (patUp.count === 0) {
        throw new BatchEditError(
          "CONFLICT",
          b.patternChangedParallel,
        );
      }
    }

    // W8-A — новые узоры. Код выдаёт БД (default onx_new_code()), как в
    // приёмке (intake-receipt). До локаций: строке локации нужен id узора.
    const newIdByKey = new Map<string, string>();
    const patternsAdded: Record<string, string | number | null>[] = [];
    for (const [k, np] of newPatsSized.entries()) {
      const created = await tx.batchPattern.create({
        data: {
          batchId: batch.id,
          description: np.description,
          thicknessMm: np.thicknessMm,
          lengthMm: np.lengthMm,
          widthMm: np.widthMm,
          slabsCount: np.slabsCount,
          areaM2: np.areaM2.toFixed(3),
          areaManual: np.areaManual ?? true,
          ...(np.slabSizes ? { slabSizes: np.slabSizes } : {}),
        },
        select: { id: true, code: true },
      });
      newIdByKey.set(np.key, created.id);
      addedChanges[k].new = `${np.description} (${created.code})`;
      // В журнале локаций — настоящий id узора, а не временный ключ формы.
      const locCh = changes.find((c) => c.field === "locations");
      if (locCh && typeof locCh.new === "string") {
        locCh.new = locCh.new.split(`|${np.key};`).join(`|${created.id};`);
        if (locCh.new.endsWith(`|${np.key}`)) {
          locCh.new = locCh.new.slice(0, -np.key.length) + created.id;
        }
      }
      patternsAdded.push({
        id: created.id,
        code: created.code,
        description: np.description,
        lengthMm: np.lengthMm,
        widthMm: np.widthMm,
        thicknessMm: np.thicknessMm,
        slabsCount: np.slabsCount,
        areaM2: np.areaM2,
        ...(np.slabSizes ? { slabSizes: slabSizesText(np.slabSizes) } : {}),
      });
      if (np.photo) {
        // Фото нового узора — тот же путь, что «set» у существующего узора.
        await tx.photo.create({
          data: {
            storageKey: np.photo.storageKey,
            kind: "SAMPLE",
            takenAt: np.photo.takenAt ?? new Date(),
            takenById: input.actorId,
            stoneTypeId: batch.stoneTypeId,
            batchPatternId: created.id,
          },
        });
      }
    }

    // Locations: diff по id вместо «снести всё и создать заново». Причины:
    //  • строка с id обновляется НА МЕСТЕ — привязка «Что здесь» (ТЗ №18 §3)
    //    и ссылки фотозапросов (FK Restrict) переживают правку;
    //  • удаление строки, на которую смотрит фотозапрос, раньше падало с
    //    Prisma P2003 (500 у складчика) — теперь либо перевешиваем фотозапрос
    //    на равнозначную выжившую строку (тот же блок+ориентир), либо
    //    отказываем понятной ошибкой. Всё в одной транзакции — отказ
    //    откатывает правку целиком, без частичной записи.
    if (oldLoc !== newLoc) {
      const survivors: { id: string; block: string; landmark: string }[] = [];
      for (const l of input.locations) {
        const data = {
          block: l.block,
          landmark: l.landmark,
          slabsHere: l.slabsHere,
          areaHereM2: l.areaHereM2 === null ? null : l.areaHereM2.toFixed(3),
          batchPatternId:
            l.batchPatternId ??
            (l.newPatternKey ? (newIdByKey.get(l.newPatternKey) ?? null) : null),
        };
        if (l.id) {
          await tx.batchLocation.update({ where: { id: l.id }, data });
          survivors.push({ id: l.id, block: l.block, landmark: l.landmark });
        } else {
          const created = await tx.batchLocation.create({
            data: { batchId: batch.id, ...data },
            select: { id: true },
          });
          survivors.push({
            id: created.id,
            block: l.block,
            landmark: l.landmark,
          });
        }
      }

      const toDelete = batch.locations.filter((l) => !keptLocIds.has(l.id));
      if (toDelete.length > 0) {
        const refs = await tx.photoRequest.findMany({
          where: { batchLocationId: { in: toDelete.map((l) => l.id) } },
          select: { batchLocationId: true },
        });
        if (refs.length > 0) {
          const referenced = new Set(refs.map((r) => r.batchLocationId));
          for (const del of toDelete) {
            if (!referenced.has(del.id)) continue;
            const survivor = survivors.find(
              (s) => s.block === del.block && s.landmark === del.landmark,
            );
            if (!survivor) {
              throw new BatchEditError(
                "INVALID_INPUT",
                b.locHasPhotoRequest(formatLocation(del.block, del.landmark, locale)),
                "locations",
              );
            }
            await tx.photoRequest.updateMany({
              where: { batchLocationId: del.id },
              data: { batchLocationId: survivor.id },
            });
          }
        }
        await tx.batchLocation.deleteMany({
          where: { id: { in: toDelete.map((l) => l.id) } },
        });
      }
    }

    // Pattern photos inside the same TX as field edits (atomic DB).
    // §1.9: Photo rows are never hard-deleted.
    for (const op of photoOps) {
      if (op.op === "clear") {
        // Unlink from pattern; keep stoneTypeId so Photo_owner_check holds.
        await tx.photo.updateMany({
          where: { batchPatternId: op.patternId, kind: "SAMPLE" },
          data: {
            batchPatternId: null,
            stoneTypeId: batch.stoneTypeId,
          },
        });
      } else if (op.op === "set" && op.storageKey) {
        // New SAMPLE photo on the pattern (old rows stay linked — eternal archive).
        await tx.photo.create({
          data: {
            storageKey: op.storageKey,
            kind: "SAMPLE",
            takenAt: op.takenAt ?? new Date(),
            takenById: input.actorId,
            stoneTypeId: batch.stoneTypeId,
            batchPatternId: op.patternId,
          },
        });
      }
    }

    // W8-A — убрать узоры. Его локации уже удалены выше (их нет среди
    // оставленных строк), фото/текстура/признаки уходят каскадом. Условие на
    // счётчики продаж — последняя страховка от гонки; связь, которую не
    // увидела проверка, даст FK-ошибку → понятный отказ, а не 500.
    const patternsRemoved: Record<string, unknown>[] = [];
    for (const id of removeIds) {
      const p = patById.get(id)!;
      let count = 0;
      try {
        const del = await tx.batchPattern.deleteMany({
          where: { id, batchId: batch.id, slabsSold: 0, areaSoldM2: 0 },
        });
        count = del.count;
      } catch (err) {
        if ((err as { code?: string })?.code === "P2003") {
          throw new BatchEditError("CONFLICT", b.patternChangedParallel, "patterns");
        }
        throw err;
      }
      if (count === 0) {
        throw new BatchEditError("CONFLICT", b.patternChangedParallel, "patterns");
      }
      patternsRemoved.push({
        id: p.id,
        code: p.code,
        description: p.description,
        lengthMm: p.lengthMm,
        widthMm: p.widthMm,
        thicknessMm: thicknessToNumber(p.thicknessMm),
        slabsCount: p.slabsCount,
        areaM2: Number(p.areaM2),
        locations: batch.locations
          .filter((l) => l.batchPatternId === id && !keptLocIds.has(l.id))
          .map((l) => ({ block: l.block, landmark: l.landmark, slabsHere: l.slabsHere })),
      });
    }

    await tx.auditLog.create({
      data: {
        userId: input.actorId,
        action: "ADJUSTMENT",
        entityType: "Batch",
        entityId: batch.id,
        payload: {
          kind: "BATCH_EDIT",
          stoneName: batch.stoneType.name,
          batchId: batch.id,
          changes,
          ...(patternsAdded.length > 0 ? { patternsAdded } : {}),
          ...(patternsRemoved.length > 0
            ? { patternsRemoved: patternsRemoved as Prisma.InputJsonValue[] }
            : {}),
          canEditQuantity: input.canEditQuantity,
          hasMovements: batchHasMovements(
            {
              slabsSoldDirect: batch.slabsSoldDirect,
              areaSoldDirectM2: curSoldArea,
            },
            agg,
            hold,
          ),
        },
      },
    });

    return { batchId: batch.id, changes };
  });
}

// ───────────────────────── form parse helpers ─────────────────────────

export function parseOptionalCm(raw: string): number | null | undefined {
  // null = empty, undefined = invalid
  const t = raw.trim();
  if (t === "") return null;
  return parsePositiveInt(t) ?? undefined;
}

export function parseOptionalQtySlabs(raw: string): number | null | undefined {
  // intake: 0 treated as empty for quantity fields
  return parseQuantityField(raw, "int");
}

export function parseOptionalQtyArea(raw: string): number | null | undefined {
  return parseQuantityField(raw, "decimal");
}

export function parseDateOnly(raw: string): Date | null {
  const t = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const d = new Date(`${t}T12:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseLocationRow(
  raw: {
    block: string;
    landmark: string;
    slabsHere: string;
    areaHereM2: string;
  },
  locale: Locale = "ru",
):
  | { ok: true; data: BatchEditInput["locations"][number] }
  | { ok: false; message: string; field: "block" | "slabs" | "area" } {
  const b = priemka[locale].be;
  const block = normalizeBlockLetter(raw.block);
  // ТЗ №18 §2 — ориентир необязателен (пусто = адрес до уровня блока).
  const landmark = raw.landmark.trim();
  if (!block) {
    return { ok: false, message: b.locBlock, field: "block" };
  }
  const slabsHere = parseQuantityField(raw.slabsHere, "int");
  if (slabsHere === undefined) {
    return { ok: false, message: b.locSlabs, field: "slabs" };
  }
  const areaHere = parseQuantityField(raw.areaHereM2, "decimal");
  if (areaHere === undefined) {
    return { ok: false, message: b.locArea, field: "area" };
  }
  return {
    ok: true,
    data: {
      block,
      landmark,
      slabsHere,
      areaHereM2: areaHere,
    },
  };
}

export { parsePositiveInt, parseQuantityField };
