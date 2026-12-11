// Тендер ТЗ T-18 / T-19 — запись формы и разрез по чертежу (одна транзакция).
//
// saveUnitShape — «Изменить форму» плиты или куска: Slab.shape / Piece.shape
// + габарит (поиск по размеру продолжает работать по нему) + площадь,
// AuditLog(SHAPE_EDIT).
//
// cutUnit — разрез по чертежу (§4.4.1) и бой на 2+ осколка (§4.4.2):
// исходная единица → SPLIT (условный UPDATE, гонка — явная ошибка), части →
// новые Piece с формой и габаритом на месте исходной; проданная часть —
// обычная продажа куска (sales.sellUnitInTx: SaleRecord, оплата/долг,
// отгрузка, AuditLog(SALE)) в ТОЙ ЖЕ транзакции; AuditLog(CUT).
//
// Инвариант партии (data-model.md §3) при разрезе НЕ меняется:
//  • плита уже вычтена из партии (count Slab — в любом статусе); её части
//    получают originSlabId = плита и в формулу не входят;
//  • кусок из плиты — части наследуют originSlabId — тоже вне формулы;
//  • прямой кусок партии (originSlabId = null) уже вычтен как кусок (−1
//    плита, −его м²), остаётся в БД со статусом SPLIT и продолжает
//    вычитаться; его части пишутся БЕЗ партии (batchId = null), иначе партия
//    потеряла бы ещё N плит и их м². Связь с родителем — в AuditLog.
// Транзакция всё равно берёт lockBatchForUpdate (ADR-007): разрез и
// параллельная продажа/бронь той же единицы сериализуются.
//
// Правка формы меняет площадь плиты/прямого куска — это вход формулы §3,
// поэтому под тем же замком и с проверкой «свободно м² не ушло в минус».

import { Prisma, type PieceKind, type UnitStatus } from "@prisma/client";
import { db } from "./db";
import { lockBatchForUpdate } from "./batch-lock";
import { computeFreeRemainder } from "./inventory";
import { SaleLogicError, sellUnitInTx, type SellUnitInput, type SellUnitOk } from "./sales";
import {
  bbox,
  gabaritIntCm,
  polygonArea,
  shapeAreaM2,
  shapeFromPoints,
  type ShapeData,
} from "./geometry";
import {
  cutPolygonForUnit,
  pieceFieldsFromShape,
  planCut,
  type CutLineInput,
  type CutPurpose,
} from "./razbit-shape-plan";
import type { Locale } from "@/lib/i18n/locale";
import shapeDict from "@/i18n/shape";

export type ShapeOpErrorCode =
  | "NOT_FOUND"
  | "BAD_STATUS"
  | "STATUS_CHANGED"
  | "BAD_SHAPE"
  | "NO_SHAPE"
  | "CUT_MISSES"
  | "TOO_MANY_PARTS"
  | "PART_TOO_SMALL"
  | "BAD_PART"
  | "AREA_OVER_FREE"
  | "NEEDS_CHECK"
  | "SALE";

export class ShapeOpError extends Error {
  constructor(
    public readonly code: ShapeOpErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ShapeOpError";
  }
}

export type UnitRef = { type: "SLAB" | "PIECE"; id: string };

/** Статусы, в которых форму можно менять / единицу можно резать. */
const EDITABLE: readonly UnitStatus[] = ["AVAILABLE", "RESERVED", "RETURNED", "SHOWROOM", "SAMPLE"];
const CUTTABLE: readonly UnitStatus[] = ["AVAILABLE", "RESERVED", "RETURNED"];

function toNum(d: { toString(): string } | null | undefined): number | null {
  if (d === null || d === undefined) return null;
  const n = Number(d.toString());
  return Number.isFinite(n) ? n : null;
}

const asJson = (v: unknown) => v as Prisma.InputJsonValue;

/** Свободные м² партии под замком: правка не должна увести их в минус. */
async function assertBatchAreaNotNegative(
  tx: Prisma.TransactionClient,
  batchId: string,
  locale: Locale,
): Promise<void> {
  const batch = await tx.batch.findUnique({
    where: { id: batchId },
    select: {
      slabsTotal: true,
      areaTotalM2: true,
      slabsAdjusted: true,
      areaAdjustedM2: true,
      slabsSoldDirect: true,
      areaSoldDirectM2: true,
      slabs: { select: { areaM2: true } },
      pieces: { where: { originSlabId: null }, select: { areaM2: true } },
    },
  });
  if (!batch) return;
  const free = computeFreeRemainder(
    {
      slabsTotal: batch.slabsTotal,
      areaTotalM2: toNum(batch.areaTotalM2),
      slabsAdjusted: batch.slabsAdjusted,
      areaAdjustedM2: toNum(batch.areaAdjustedM2) ?? 0,
      slabsSoldDirect: batch.slabsSoldDirect,
      areaSoldDirectM2: toNum(batch.areaSoldDirectM2) ?? 0,
    },
    batch.slabs.map((s) => ({ areaM2: toNum(s.areaM2) })),
    batch.pieces.map((p) => ({ areaM2: toNum(p.areaM2) })),
  );
  if (free.areaFreeM2 !== null && free.areaFreeM2 < -1e-9) {
    throw new ShapeOpError("AREA_OVER_FREE", shapeDict[locale].dom.areaOverFree);
  }
}

// ───────────────────────── «Изменить форму» ─────────────────────────

export interface SaveUnitShapeParams {
  unit: UnitRef;
  /** Новая форма; null — прямоугольник `rect`. */
  shape: ShapeData | null;
  rect: { length: number; width: number } | null;
  byUserId: string;
  locale?: Locale;
}

export interface SaveUnitShapeResult {
  unit: UnitRef;
  code: string;
  areaM2: number;
  length: number;
  width: number;
}

export async function saveUnitShape(params: SaveUnitShapeParams): Promise<SaveUnitShapeResult> {
  const locale = params.locale ?? "ru";
  const d = shapeDict[locale].dom;
  const { unit } = params;
  let points: { x: number; y: number }[];
  if (params.shape) {
    points = params.shape.points;
  } else if (params.rect && params.rect.length > 0 && params.rect.width > 0) {
    const r = params.rect;
    points = [
      { x: 0, y: 0 },
      { x: r.length, y: 0 },
      { x: r.length, y: r.width },
      { x: 0, y: r.width },
    ];
  } else {
    throw new ShapeOpError("BAD_SHAPE", d.badShape);
  }
  const g = params.shape
    ? gabaritIntCm(points)
    : {
        length: Math.max(params.rect!.length, params.rect!.width),
        width: Math.min(params.rect!.length, params.rect!.width),
      };
  if (!Number.isSafeInteger(g.length) || !Number.isSafeInteger(g.width) || g.length > 100_000) {
    throw new ShapeOpError("BAD_SHAPE", d.badShape);
  }
  const areaM2 = shapeAreaM2(points);
  const shapeJson = params.shape ? asJson(params.shape) : undefined;

  return db.$transaction(async (tx) => {
    const head =
      unit.type === "SLAB"
        ? await tx.slab.findUnique({ where: { id: unit.id }, select: { batchId: true } })
        : await tx.piece.findUnique({ where: { id: unit.id }, select: { batchId: true } });
    if (!head) throw new ShapeOpError("NOT_FOUND", d.notFound);
    if (head.batchId) await lockBatchForUpdate(tx, head.batchId);

    if (unit.type === "SLAB") {
      const slab = await tx.slab.findUnique({
        where: { id: unit.id },
        select: { id: true, code: true, status: true, batchId: true, shape: true, lengthMm: true, widthMm: true, areaM2: true },
      });
      if (!slab) throw new ShapeOpError("NOT_FOUND", d.notFound);
      if (!EDITABLE.includes(slab.status)) throw new ShapeOpError("BAD_STATUS", d.badStatus);
      const upd = await tx.slab.updateMany({
        where: { id: slab.id, status: slab.status },
        data: {
          // Json? → DbNull снимает форму (снова прямоугольник L × W).
          shape: shapeJson ?? Prisma.DbNull,
          lengthMm: g.length,
          widthMm: g.width,
          areaM2: String(areaM2),
          isAreaEstimated: false,
        },
      });
      if (upd.count === 0) throw new ShapeOpError("STATUS_CHANGED", d.statusChanged);
      // Площадь плиты — вход §3 (Σ slab.areaM2).
      await assertBatchAreaNotNegative(tx, slab.batchId, locale);
      await tx.auditLog.create({
        data: {
          userId: params.byUserId,
          action: "SHAPE_EDIT",
          entityType: "Slab",
          entityId: slab.id,
          payload: asJson({
            before: { shape: slab.shape, lengthMm: slab.lengthMm, widthMm: slab.widthMm, areaM2: toNum(slab.areaM2) },
            after: { shape: params.shape, lengthMm: g.length, widthMm: g.width, areaM2 },
          }),
        },
      });
      return { unit, code: slab.code, areaM2, length: g.length, width: g.width };
    }

    const piece = await tx.piece.findUnique({
      where: { id: unit.id },
      select: {
        id: true,
        code: true,
        status: true,
        batchId: true,
        originSlabId: true,
        shape: true,
        sidesMm: true,
        boundingLengthMm: true,
        boundingWidthMm: true,
        areaM2: true,
      },
    });
    if (!piece) throw new ShapeOpError("NOT_FOUND", d.notFound);
    if (!EDITABLE.includes(piece.status)) throw new ShapeOpError("BAD_STATUS", d.badStatus);
    const fields = params.shape
      ? pieceFieldsFromShape(points)
      : {
          sidesMm: [g.length, g.width, g.length, g.width],
          boundingLengthMm: g.length,
          boundingWidthMm: g.width,
          areaM2,
        };
    const upd = await tx.piece.updateMany({
      where: { id: piece.id, status: piece.status },
      data: {
        shape: shapeJson ?? Prisma.DbNull,
        sidesMm: fields.sidesMm,
        boundingLengthMm: fields.boundingLengthMm,
        boundingWidthMm: fields.boundingWidthMm,
        areaM2: String(fields.areaM2),
      },
    });
    if (upd.count === 0) throw new ShapeOpError("STATUS_CHANGED", d.statusChanged);
    // Прямой кусок партии — его м² в формуле §3.
    if (piece.batchId && piece.originSlabId === null) {
      await assertBatchAreaNotNegative(tx, piece.batchId, locale);
    }
    await tx.auditLog.create({
      data: {
        userId: params.byUserId,
        action: "SHAPE_EDIT",
        entityType: "Piece",
        entityId: piece.id,
        payload: asJson({
          before: {
            shape: piece.shape,
            sidesMm: piece.sidesMm,
            boundingLengthMm: piece.boundingLengthMm,
            boundingWidthMm: piece.boundingWidthMm,
            areaM2: toNum(piece.areaM2),
          },
          after: { shape: params.shape, ...fields },
        }),
      },
    });
    return {
      unit,
      code: piece.code,
      areaM2: fields.areaM2,
      length: fields.boundingLengthMm,
      width: fields.boundingWidthMm,
    };
  });
}

// ───────────────────────── Разрез по чертежу ─────────────────────────

/** Данные продажи части — те же поля, что у sellUnit (без цели продажи). */
export type CutSaleInput = Omit<SellUnitInput, "targetType" | "unitId" | "managerId" | "locale">;

export interface CutUnitParams {
  unit: UnitRef;
  lines: CutLineInput[];
  purpose: CutPurpose;
  /** Номер (с 0) части, которая уходит (SELL / KEEP). */
  part: number | null;
  sale?: CutSaleInput | null;
  byUserId: string;
  locale?: Locale;
}

export interface CutPartResult {
  pieceId: string;
  kind: PieceKind;
  role: "SOLD" | "PART" | "REMAINDER" | "SHARD";
  areaM2: number;
  boundingLengthMm: number;
  boundingWidthMm: number;
}

export interface CutUnitResult {
  unit: UnitRef;
  previousStatus: UnitStatus;
  parts: CutPartResult[];
  sale: SellUnitOk | null;
  cancelledReservationId: string | null;
}

interface CutSource {
  id: string;
  status: UnitStatus;
  needsCheck: boolean;
  stoneTypeId: string;
  /** Партия для замка и для частей (null — части без партии). */
  lockBatchId: string | null;
  childBatchId: string | null;
  childOriginSlabId: string | null;
  childBatchPatternId: string | null;
  thicknessMm: Prisma.Decimal | null;
  block: string;
  landmark: string;
  shape: unknown;
  length: number | null;
  width: number | null;
  sidesMm?: unknown;
  label: string;
}

async function loadCutSource(tx: Prisma.TransactionClient, unit: UnitRef): Promise<CutSource | null> {
  if (unit.type === "SLAB") {
    const s = await tx.slab.findUnique({
      where: { id: unit.id },
      select: {
        id: true,
        status: true,
        needsCheck: true,
        stoneTypeId: true,
        batchId: true,
        batchPatternId: true,
        thicknessMm: true,
        block: true,
        landmark: true,
        shape: true,
        lengthMm: true,
        widthMm: true,
        label: true,
      },
    });
    if (!s) return null;
    return {
      id: s.id,
      status: s.status,
      needsCheck: s.needsCheck,
      stoneTypeId: s.stoneTypeId,
      lockBatchId: s.batchId,
      childBatchId: s.batchId,
      childOriginSlabId: s.id,
      childBatchPatternId: s.batchPatternId,
      thicknessMm: s.thicknessMm,
      block: s.block,
      landmark: s.landmark,
      shape: s.shape,
      length: s.lengthMm,
      width: s.widthMm,
      label: s.label,
    };
  }
  const p = await tx.piece.findUnique({
    where: { id: unit.id },
    select: {
      id: true,
      status: true,
      needsCheck: true,
      stoneTypeId: true,
      batchId: true,
      batchPatternId: true,
      originSlabId: true,
      thicknessMm: true,
      block: true,
      landmark: true,
      shape: true,
      sidesMm: true,
      boundingLengthMm: true,
      boundingWidthMm: true,
      code: true,
    },
  });
  if (!p) return null;
  const fromSlab = p.originSlabId !== null;
  return {
    id: p.id,
    status: p.status,
    needsCheck: p.needsCheck,
    stoneTypeId: p.stoneTypeId,
    lockBatchId: p.batchId,
    // §3: части прямого куска — без партии (см. шапку файла).
    childBatchId: fromSlab ? p.batchId : null,
    childOriginSlabId: p.originSlabId,
    childBatchPatternId: fromSlab ? p.batchPatternId : null,
    thicknessMm: p.thicknessMm,
    block: p.block,
    landmark: p.landmark,
    shape: p.shape,
    length: p.boundingLengthMm,
    width: p.boundingWidthMm,
    sidesMm: p.sidesMm,
    label: p.code,
  };
}

/**
 * Разрез по чертежу / бой на осколки — ОДНА транзакция (см. шапку файла).
 * Части пересчитываются на сервере из контура единицы в БД и линий.
 */
export async function cutUnit(params: CutUnitParams): Promise<CutUnitResult> {
  const locale = params.locale ?? "ru";
  const d = shapeDict[locale].dom;
  const { unit, purpose } = params;

  try {
    return await db.$transaction(async (tx) => {
      const head =
        unit.type === "SLAB"
          ? await tx.slab.findUnique({ where: { id: unit.id }, select: { batchId: true } })
          : await tx.piece.findUnique({ where: { id: unit.id }, select: { batchId: true } });
      if (!head) throw new ShapeOpError("NOT_FOUND", d.notFound);
      if (head.batchId) await lockBatchForUpdate(tx, head.batchId);

      const src = await loadCutSource(tx, unit);
      if (!src) throw new ShapeOpError("NOT_FOUND", d.notFound);
      if (!CUTTABLE.includes(src.status)) throw new ShapeOpError("BAD_STATUS", d.badStatus);
      if (purpose === "SELL" && src.needsCheck) throw new ShapeOpError("NEEDS_CHECK", d.needsCheck);

      const poly = cutPolygonForUnit({ shape: src.shape, length: src.length, width: src.width, sidesMm: src.sidesMm });
      if (!poly) throw new ShapeOpError("NO_SHAPE", d.noShape);
      const plan = planCut(poly, params.lines);
      if (!plan.ok) {
        throw plan.code === "TOO_MANY"
          ? new ShapeOpError("TOO_MANY_PARTS", d.tooManyParts)
          : plan.code === "TOO_SMALL"
            ? new ShapeOpError("PART_TOO_SMALL", d.partTooSmall)
            : new ShapeOpError("CUT_MISSES", d.cutMisses);
      }
      const chosen = purpose === "BREAK" ? null : params.part;
      if (purpose !== "BREAK" && (chosen === null || chosen < 0 || chosen >= plan.parts.length)) {
        throw new ShapeOpError("BAD_PART", d.badPart);
      }

      // Условный перевод в SPLIT: 0 строк — гонка (продали/разбили параллельно).
      const where = { id: src.id, status: src.status };
      const moved =
        unit.type === "SLAB"
          ? await tx.slab.updateMany({ where, data: { status: "SPLIT" } })
          : await tx.piece.updateMany({ where, data: { status: "SPLIT" } });
      if (moved.count === 0) throw new ShapeOpError("STATUS_CHANGED", d.statusChanged);

      // Бронь на разрезанную единицу снимается (как при бое — переход 6).
      let cancelledReservationId: string | null = null;
      if (src.status === "RESERVED") {
        const res = await tx.reservation.findFirst({
          where: unit.type === "SLAB" ? { slabId: src.id, status: "ACTIVE" } : { pieceId: src.id, status: "ACTIVE" },
          select: { id: true, managerId: true, customerName: true },
        });
        if (res) {
          await tx.reservation.update({
            where: { id: res.id },
            data: { status: "CANCELLED", resolvedAt: new Date() },
          });
          await tx.auditLog.create({
            data: {
              userId: params.byUserId,
              action: "RESERVE_CANCEL",
              entityType: "Reservation",
              entityId: res.id,
              payload: asJson({
                reason: "камень разрезан по чертежу",
                [unit.type === "SLAB" ? "slabId" : "pieceId"]: src.id,
                managerId: res.managerId,
                customerName: res.customerName,
              }),
            },
          });
          cancelledReservationId = res.id;
        }
      }

      const parts: CutPartResult[] = [];
      for (let i = 0; i < plan.parts.length; i++) {
        const pts = plan.parts[i];
        const shape = shapeFromPoints(pts);
        const f = pieceFieldsFromShape(shape.points);
        const role: CutPartResult["role"] =
          purpose === "BREAK" ? "SHARD" : i === chosen ? (purpose === "SELL" ? "SOLD" : "PART") : "REMAINDER";
        const kind: PieceKind = purpose === "BREAK" ? "BROKEN" : "OFFCUT";
        const created = await tx.piece.create({
          data: {
            stoneTypeId: src.stoneTypeId,
            batchId: src.childBatchId,
            originSlabId: src.childOriginSlabId,
            batchPatternId: src.childBatchPatternId,
            kind,
            sidesMm: f.sidesMm,
            boundingLengthMm: f.boundingLengthMm,
            boundingWidthMm: f.boundingWidthMm,
            thicknessMm: src.thicknessMm,
            areaM2: String(f.areaM2),
            shape: asJson(shape),
            block: src.block,
            landmark: src.landmark,
            needsCheck: src.needsCheck,
            createdById: params.byUserId,
          },
          select: { id: true },
        });
        parts.push({
          pieceId: created.id,
          kind,
          role,
          areaM2: f.areaM2,
          boundingLengthMm: f.boundingLengthMm,
          boundingWidthMm: f.boundingWidthMm,
        });
      }

      let sale: SellUnitOk | null = null;
      if (purpose === "SELL") {
        const soldPart = parts.find((p) => p.role === "SOLD");
        if (!soldPart || !params.sale) throw new ShapeOpError("BAD_PART", d.badPart);
        sale = await sellUnitInTx(tx, {
          ...params.sale,
          targetType: "PIECE",
          unitId: soldPart.pieceId,
          managerId: params.byUserId,
          locale,
        });
      }

      const srcArea = polygonArea(poly) / 10_000;
      const b = bbox(poly);
      await tx.auditLog.create({
        data: {
          userId: params.byUserId,
          action: "CUT",
          entityType: unit.type === "SLAB" ? "Slab" : "Piece",
          entityId: src.id,
          payload: asJson({
            label: src.label,
            purpose,
            previousStatus: src.status,
            source: { areaM2: Math.round(srcArea * 1000) / 1000, width: b.width, height: b.height },
            lines: params.lines,
            parts: parts.map((p) => ({ ...p })),
            parentBatchId: src.lockBatchId,
            saleId: sale?.saleId ?? null,
            cancelledReservationId,
          }),
        },
      });

      return { unit, previousStatus: src.status, parts, sale, cancelledReservationId };
    });
  } catch (e) {
    if (e instanceof SaleLogicError) throw new ShapeOpError("SALE", e.saleError.message);
    throw e;
  }
}
