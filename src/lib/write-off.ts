// «Списать» партии: уменьшить свободный остаток партии (или узора) с причиной.
//
// Партия: slabsAdjusted/areaAdjustedM2 уменьшаются (корректировка остатка,
// data-model §3: free = total + adjusted − sold − плиты − бой). Продажей это
// не считается — SaleRecord/отгрузки нет, деньги не трогаем.
// Узор: остаток узора = slabsCount − slabsSold − …, своей корректировки у узора
// нет, поэтому списанное ложится в slabsSold/areaSoldM2 узора — тогда партия
// = Σ узоров, как после продажи.
//
// Защита как у объёмной продажи: замок партии, «не больше свободного минус
// брони/образцы», условный UPDATE прочитанных счётчиков, места на карте
// уменьшаются. Поштучная партия (trackSlabs) — отказ: там списывают плиту.

import type { Prisma } from "@prisma/client";
import { lockBatchForUpdate } from "./batch-lock";
import type { Locale } from "./i18n/locale";
import {
  areaForHomogeneousSlabs,
  batchFreeRemainder,
  checkVolumeSaleGuard,
  homogeneousUnitAreaM2,
  loadBatchForVolume,
  loadBatchStockLocations,
  mapReservationRows,
  planVolumeLines,
  resolveVolumeSaleHolds,
  SaleLogicError,
} from "./sales";
import {
  areaForSlabs,
  checkPatternAvailable,
  loadPatternStock,
  physicalBatchFree,
  takeFromLocationsInTx,
} from "./pattern-stock";
import writeOffDict, { type WriteOffReasonCode } from "@/i18n/write-off";

export const WRITE_OFF_REASONS: readonly WriteOffReasonCode[] = [
  "SOLD",
  "BROKEN",
  "DEFECT",
  "OTHER",
];
export const MAX_WRITE_OFF_COMMENT = 300;
/** MutationReceipt.kind — двойной тап «Списать» не списывает дважды. */
export const WRITE_OFF_MUTATION_KIND = "BATCH_WRITE_OFF";

export class WriteOffError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WriteOffError";
  }
}

export function parseWriteOffReason(raw: unknown): WriteOffReasonCode | null {
  const s = String(raw ?? "").trim().toUpperCase();
  return (WRITE_OFF_REASONS as readonly string[]).includes(s)
    ? (s as WriteOffReasonCode)
    : null;
}

/** Причина + комментарий: «Другое» без текста не пропускаем. null = всё верно. */
export function validateWriteOffReason(
  reason: WriteOffReasonCode | null,
  comment: string,
  locale: Locale = "ru",
): { field: "reason" | "comment"; message: string } | null {
  const t = writeOffDict[locale].err;
  if (!reason) return { field: "reason", message: t.reasonRequired };
  const c = comment.trim();
  if (c.length > MAX_WRITE_OFF_COMMENT) {
    return { field: "comment", message: t.commentTooLong(MAX_WRITE_OFF_COMMENT) };
  }
  if (reason === "OTHER" && !c) return { field: "comment", message: t.commentRequired };
  return null;
}

export interface WriteOffBatchInput {
  batchId: string;
  /** Узор смешанной партии; у однородной — null. */
  batchPatternId?: string | null;
  qtySlabs: number | null;
  qtyAreaM2: number | null;
  reason: WriteOffReasonCode;
  comment?: string | null;
  actorId: string;
  locale?: Locale;
}

export interface WriteOffBatchOk {
  /** Запись журнала — квитанция mutationId ссылается на неё. */
  auditId: string;
  batchId: string;
  batchPatternId: string | null;
  qtySlabs: number | null;
  qtyAreaM2: number | null;
}

/** Вызывать ВНУТРИ транзакции. Ошибки — WriteOffError (текст для человека). */
export async function writeOffBatchInTx(
  tx: Prisma.TransactionClient,
  input: WriteOffBatchInput,
): Promise<WriteOffBatchOk> {
  const locale = input.locale ?? "ru";
  const t = writeOffDict[locale].err;
  const comment = (input.comment ?? "").trim();
  const bad = validateWriteOffReason(input.reason, comment, locale);
  if (bad) throw new WriteOffError(bad.message);

  const head = await tx.batch.findUnique({
    where: { id: input.batchId },
    select: { id: true, code: true, trackSlabs: true, needsCheck: true },
  });
  if (!head) throw new WriteOffError(t.notFound);
  await lockBatchForUpdate(tx, head.id);
  if (head.trackSlabs) throw new WriteOffError(t.tracked);
  if (head.needsCheck) throw new WriteOffError(t.needsCheck);

  let batch;
  try {
    batch = await loadBatchForVolume(tx, head.id, locale);
  } catch (e) {
    if (e instanceof SaleLogicError) {
      throw new WriteOffError(e.saleError.code === "NEEDS_CHECK" ? t.needsCheck : t.notFound);
    }
    throw e;
  }
  const now = new Date();
  const patternCount = await tx.batchPattern.count({ where: { batchId: head.id } });
  const patternId = input.batchPatternId?.trim() || null;
  if (patternCount > 0 && !patternId) throw new WriteOffError(t.pickPattern);
  if (patternCount === 0 && patternId) throw new WriteOffError(t.patternNotFound);

  const rawFree = batchFreeRemainder(batch);
  // Брони (все, свои тоже) и образцы держат объём — списание их не трогает.
  const { holds, holdsDetail } = resolveVolumeSaleHolds({
    reservations: mapReservationRows(batch, locale),
    samples: batch.samples.map((s) => ({
      qtySlabs: s.qtySlabs,
      qtyAreaM2: s.qtyAreaM2 === null ? null : Number(s.qtyAreaM2),
    })),
    actorId: input.actorId,
    consumeReservationId: null,
    now,
    locale,
  });

  let qtySlabs = input.qtySlabs;
  let qtyAreaM2 = input.qtyAreaM2;
  let unitAreaM2: number;
  let locations;
  let pattern: {
    id: string;
    description: string;
    slabsSold: number;
    areaSoldM2: number;
  } | null = null;
  let free = rawFree;

  if (patternId) {
    const ps = (await loadPatternStock(tx, [head.id], now)).get(patternId);
    if (!ps || ps.batchId !== head.id) throw new WriteOffError(t.patternNotFound);
    if (qtyAreaM2 === null && qtySlabs !== null && qtySlabs > 0) {
      qtyAreaM2 = areaForSlabs(ps, qtySlabs, ps.areaFreeM2);
    }
    const err = checkPatternAvailable(
      ps,
      qtySlabs !== null && qtySlabs > 0 ? qtySlabs : null,
      qtyAreaM2 !== null && qtyAreaM2 > 0 ? qtyAreaM2 : null,
      { slabs: 0, areaM2: 0 },
      locale,
    );
    if (err) throw new WriteOffError(err);
    unitAreaM2 = ps.unitAreaM2;
    locations = ps.locations;
    pattern = {
      id: ps.id,
      description: ps.description,
      slabsSold: ps.slabsSold,
      areaSoldM2: ps.areaSoldM2,
    };
  } else {
    unitAreaM2 = homogeneousUnitAreaM2(batch);
    free = physicalBatchFree(rawFree, [], unitAreaM2);
    if (qtyAreaM2 === null && qtySlabs !== null && qtySlabs > 0) {
      qtyAreaM2 = areaForHomogeneousSlabs(qtySlabs, unitAreaM2, free.areaFreeM2);
    }
    locations = await loadBatchStockLocations(tx, head.id);
  }
  if (qtySlabs !== null && qtySlabs <= 0) qtySlabs = null;

  const guard = checkVolumeSaleGuard({
    free,
    othersReservedSlabs: holds.totalSlabs,
    othersReservedAreaM2: holds.totalAreaM2,
    qtySlabs,
    qtyAreaM2,
    holdsDetail,
    locale,
  });
  if (!guard.ok) throw new WriteOffError(guard.error.message);

  // Условная запись: прочитанные под замком счётчики не должны поменяться.
  const updated = await tx.batch.updateMany({
    where: {
      id: head.id,
      needsCheck: false,
      slabsAdjusted: batch.slabsAdjusted,
      areaAdjustedM2: batch.areaAdjustedM2.toString(),
    },
    data: {
      ...(qtySlabs !== null ? { slabsAdjusted: { decrement: qtySlabs } } : {}),
      ...(qtyAreaM2 !== null ? { areaAdjustedM2: { decrement: qtyAreaM2.toFixed(3) } } : {}),
    },
  });
  if (updated.count === 0) throw new WriteOffError(t.race);

  if (pattern) {
    const pu = await tx.batchPattern.updateMany({
      where: {
        id: pattern.id,
        slabsSold: pattern.slabsSold,
        areaSoldM2: pattern.areaSoldM2.toFixed(3),
      },
      data: {
        ...(qtySlabs !== null ? { slabsSold: { increment: qtySlabs } } : {}),
        ...(qtyAreaM2 !== null ? { areaSoldM2: { increment: qtyAreaM2.toFixed(3) } } : {}),
      },
    });
    if (pu.count === 0) throw new WriteOffError(t.race);
  }

  // Карта склада: место, откуда списали плиты, уменьшается сразу.
  const plan = planVolumeLines({
    batchPatternId: pattern?.id ?? null,
    patternLabel: pattern?.description ?? null,
    locations,
    qtySlabs,
    qtyAreaM2,
    unitAreaM2,
  });
  await takeFromLocationsInTx(tx, plan.allocations, unitAreaM2);

  const reasonText = writeOffDict[locale].reasons[input.reason];
  const audit = await tx.auditLog.create({
    select: { id: true },
    data: {
      userId: input.actorId,
      action: "WRITE_OFF",
      entityType: "Batch",
      entityId: head.id,
      payload: {
        kind: "BATCH_WRITE_OFF",
        batchId: head.id,
        code: head.code,
        batchPatternId: pattern?.id ?? null,
        patternLabel: pattern?.description ?? null,
        qtySlabs,
        qtyAreaM2,
        reasonCode: input.reason,
        reason: comment ? `${reasonText}: ${comment}` : reasonText,
        comment: comment || null,
        locations: plan.lines.map((l) => l.locationSnapshot ?? null).filter(Boolean),
        freeBefore: { slabsFree: free.slabsFree, areaFreeM2: free.areaFreeM2 },
      },
    },
  });

  return {
    auditId: audit.id,
    batchId: head.id,
    batchPatternId: pattern?.id ?? null,
    qtySlabs,
    qtyAreaM2,
  };
}
