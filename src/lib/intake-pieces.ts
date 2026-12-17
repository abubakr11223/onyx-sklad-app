// Правка 43 — приёмка уже разбитого камня (бой) на склад.
//
// Раньше бой появлялся только через «Разбить»: плита (или партия) уменьшалась.
// Здесь бой ПРИХОДИТ: куски заводятся без партии (Piece.batchId = null —
// «uyesiz boy», схема это допускает), поэтому ни одна партия не уменьшается,
// а формула остатка §3 (batch-remainders: batchId IN … AND originSlabId IS NULL)
// их не видит. Кусок виден в карточке камня, в «Поиске» и в продаже как
// обычный бой (Piece AVAILABLE).
//
// Проверка строки — та же, что у «Разбить» (parsePieceRow / assertValidPieceInput
// из breaking.ts): стороны, габарит, толщина, м², блок. Идемпотентность — та же
// квитанция MutationReceipt, что у приёмки партии (двойное нажатие ≠ два куска).

import { Prisma } from "@prisma/client";
import type { Locale } from "@/lib/i18n/locale";
import priemka from "@/i18n/priemka";
import {
  assertValidPieceInput,
  parsePieceRow,
  resolveDirectPieceAreaM2,
  type PieceInput,
} from "./breaking";
import {
  IntakeConcurrentClaimError,
  IntakeFieldError,
  isUniqueViolation,
  resolveIntakeStoneTypeInTx,
  type IntakeReceiptTx,
} from "./intake-receipt";
import { resolveSupplierChoice, type SupplierChoice } from "./suppliers";
import specsDict from "@/i18n/specs";
import type { ValidIntake } from "./validators/intake";

export const INTAKE_PIECES_MUTATION_KIND = "INTAKE_PIECES";
/** Сколько кусков можно принять одной формой. */
export const MAX_INTAKE_PIECES = 50;

/** Сырая строка «Кусок» формы приёмки (см; пусто = не указано). */
export interface RawIntakePiece {
  lengthCm: string;
  widthCm: string;
  /** Стороны через пробел/запятую («118 64 95»), необязательно. */
  sides: string;
  thickness: string;
  area: string;
  block: string;
  landmark: string;
}

/** Ключ ошибки parsePieceRow → поле строки куска в форме приёмки. */
const FIELD_OF: Record<string, string> = {
  boundingLengthMm: "length",
  boundingWidthMm: "width",
  sidesMm: "sides",
  thicknessMm: "thickness",
  areaM2: "area",
  block: "block",
  kind: "length",
};

export type IntakePiecesParse =
  | { ok: true; pieces: PieceInput[] }
  | { ok: false; errors: Record<string, string> };

/**
 * Строки формы → куски боя (kind BROKEN). Ошибки — `piece-<i>-<поле>`
 * (length/width/sides/thickness/area/block); нет строк — `pieces`.
 * Площадь не указана → длина × ширина (как прямой бой в «Разбить»).
 */
export function parseIntakePieces(
  rows: readonly RawIntakePiece[],
  locale: Locale = "ru",
): IntakePiecesParse {
  const v = priemka[locale].pc;
  if (rows.length === 0) return { ok: false, errors: { pieces: v.none } };
  if (rows.length > MAX_INTAKE_PIECES) {
    return { ok: false, errors: { pieces: v.tooMany(MAX_INTAKE_PIECES) } };
  }
  const errors: Record<string, string> = {};
  const pieces: PieceInput[] = [];
  rows.forEach((r, i) => {
    const res = parsePieceRow(
      {
        kind: "BROKEN",
        sidesMm: r.sides,
        boundingLengthMm: r.lengthCm,
        boundingWidthMm: r.widthCm,
        thicknessMm: r.thickness,
        areaM2: r.area,
        block: r.block,
        landmark: r.landmark,
      },
      locale,
    );
    if (!res.ok) {
      for (const [k, msg] of Object.entries(res.errors)) {
        const key = `piece-${i}-${FIELD_OF[k] ?? "length"}`;
        if (!errors[key]) errors[key] = msg;
      }
      return;
    }
    const area = resolveDirectPieceAreaM2({
      areaM2: res.data.areaM2,
      boundingLengthCm: res.data.boundingLengthMm,
      boundingWidthCm: res.data.boundingWidthMm,
      batchAreaTotalM2: null,
      batchSlabsTotal: null,
    });
    pieces.push({ ...res.data, areaM2: area.areaM2 });
  });
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, pieces };
}

export interface IntakePiecesSummary {
  stoneName: string;
  stoneTypeId: string | null;
  pieceIds: string[];
  replay: boolean;
}

export interface CreateIntakePiecesArgs {
  mutationId: string;
  actorId: string | null;
  stoneType: ValidIntake["stoneType"];
  pieces: readonly PieceInput[];
  arrivedAt: Date;
  supplierNote: string | null;
  supplier?: SupplierChoice;
  canSeePrices: boolean;
  slugify: (name: string) => string;
  randomSuffix: () => string;
  locale?: Locale;
}

function summaryFromReceipt(resultJson: unknown): IntakePiecesSummary {
  const j = (resultJson ?? {}) as { stoneName?: unknown; pieceIds?: unknown };
  return {
    stoneName: typeof j.stoneName === "string" ? j.stoneName : "камень",
    stoneTypeId: null,
    pieceIds: Array.isArray(j.pieceIds)
      ? j.pieceIds.filter((x): x is string => typeof x === "string")
      : [],
    replay: true,
  };
}

/**
 * Одна транзакция: квитанция → вид (существующий / новый) → поставщик →
 * куски (batchId = null) → AuditLog(INTAKE, «бой») → квитанция.
 * Повтор той же формы (тот же mutationId) — без записи, итог из квитанции.
 */
export async function createIntakePiecesWithReceipt(
  tx: IntakeReceiptTx,
  args: CreateIntakePiecesArgs,
): Promise<IntakePiecesSummary> {
  const locale = args.locale ?? "ru";
  const existing = await tx.mutationReceipt.findUnique({
    where: { mutationId: args.mutationId },
    select: { resultJson: true },
  });
  if (existing) return summaryFromReceipt(existing.resultJson);

  // Piece.createdById NOT NULL — без автора кусок не завести.
  if (!args.actorId) {
    throw new IntakeFieldError("form", priemka[locale].receipt.noActor);
  }
  for (const p of args.pieces) assertValidPieceInput(p, locale);

  const { stoneTypeId, stoneName } = await resolveIntakeStoneTypeInTx(tx, args.stoneType, {
    canSeePrices: args.canSeePrices,
    slugify: args.slugify,
    randomSuffix: args.randomSuffix,
    locale,
  });

  let supplierId: string | null = null;
  if (args.supplier && args.supplier.kind !== "none") {
    const sup = await resolveSupplierChoice(tx, args.supplier);
    if (!sup) throw new IntakeFieldError("supplierId", specsDict[locale].picker.gone);
    supplierId = sup.id;
  }

  const pieceIds: string[] = [];
  for (const p of args.pieces) {
    const created = await tx.piece.create({
      data: {
        stoneTypeId,
        batchId: null, // правка 43 — бой пришёл сам, ни одна партия не уменьшается
        originSlabId: null,
        kind: "BROKEN",
        sidesMm: p.sidesMm,
        boundingLengthMm: p.boundingLengthMm,
        boundingWidthMm: p.boundingWidthMm,
        thicknessMm: p.thicknessMm,
        areaM2: p.areaM2 === null ? null : p.areaM2.toFixed(3),
        block: p.block,
        landmark: p.landmark,
        createdById: args.actorId,
      },
      select: { id: true },
    });
    pieceIds.push(created.id);
  }

  const areaTotal = args.pieces.reduce((s, p) => s + (p.areaM2 ?? 0), 0);
  const blocks: string[] = [];
  for (const p of args.pieces) if (!blocks.includes(p.block)) blocks.push(p.block);

  await tx.auditLog.create({
    data: {
      userId: args.actorId,
      action: "INTAKE",
      entityType: "Piece",
      entityId: pieceIds[0],
      payload: {
        kind: "intake.pieces",
        mutationId: args.mutationId,
        stoneTypeId,
        stoneName,
        newStoneType: args.stoneType.kind === "new",
        pieceCount: pieceIds.length,
        pieceIds,
        areaTotalM2: Math.round(areaTotal * 1000) / 1000,
        locationBlocks: blocks,
        supplierNote: args.supplierNote,
        ...(supplierId ? { supplierId } : {}),
        arrivedAt: args.arrivedAt.toISOString(),
        pieces: args.pieces.map((p, i) => ({
          id: pieceIds[i],
          sidesMm: p.sidesMm,
          boundingLengthMm: p.boundingLengthMm,
          boundingWidthMm: p.boundingWidthMm,
          thicknessMm: p.thicknessMm,
          areaM2: p.areaM2,
          block: p.block,
          landmark: p.landmark,
        })),
      },
    },
  });

  try {
    await tx.mutationReceipt.create({
      data: {
        mutationId: args.mutationId,
        kind: INTAKE_PIECES_MUTATION_KIND,
        userId: args.actorId,
        entityType: "Piece",
        entityId: pieceIds[0],
        resultJson: { stoneName, pieceIds } as Prisma.InputJsonValue,
      },
    });
  } catch (e) {
    if (isUniqueViolation(e)) {
      const winner = await tx.mutationReceipt.findUnique({
        where: { mutationId: args.mutationId },
        select: { entityId: true, resultJson: true },
      });
      if (winner) {
        // Откатить свои куски — победитель уже записал приёмку.
        throw new IntakeConcurrentClaimError({
          stoneName: summaryFromReceipt(winner.resultJson).stoneName,
          batchId: winner.entityId,
          patternIds: [],
          patternLocationIds: [],
          separateSlabIds: [],
          stoneTypeId: null,
          replay: true,
          trackedSlabs: null,
        });
      }
    }
    throw e;
  }

  return { stoneName, stoneTypeId, pieceIds, replay: false };
}
