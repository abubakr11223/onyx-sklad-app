// Onyx — «Разбить камень» (S2-C): TZ §5.5, §5.6, §6.4.
// Нормативные источники: docs/data-model.md §2 (переходы 3, 6, 9;
// BROKEN_OFFCUT — терминал для Slab), §3 (инвариант «партия доим сходится»),
// §1.5 (Piece), §1.10 (AuditLog в ОДНОЙ транзакции с действием); ADR-004/005.
//
// Логика вызывается из server actions И из будущего Telegram-бота, поэтому:
//  - все проверки формы вынесены в чистые функции (без БД) — юнит-тесты
//    в src/tests/breaking.test.ts;
//  - ошибки типизированы (BreakError с кодом) — бот сможет показать своё
//    сообщение, не разбирая строку.

import type { Locale } from "@/lib/i18n/locale";
import razbit from "@/i18n/razbit";
import type { PieceKind, UnitStatus, Prisma } from "@prisma/client";
import { db } from "./db";
import { computeFreeRemainder } from "./inventory";
import { lockBatchForUpdate } from "./batch-lock";
import type { ShapeData } from "./geometry";
import {
  allocateFromLocations,
  loadPatternStock,
  patternsOfBatch,
  takeFromLocationsInTx,
  type LocationAllocation,
} from "./pattern-stock";
import { normalizeBlockLetter } from "./block-letter";
import { SlabSeparationError, separateSlabInTx } from "./slab-separation";
import {
  areaM2FromCm,
  MAX_THICKNESS_CM,
  parseThicknessCm,
} from "./dimensions";
import {
  MAX_DECIMAL_FIELD,
  MAX_INT_FIELD,
  parsePositiveDecimal,
  parsePositiveInt,
} from "./validators/intake";

// ───────────────────────── Типизированные ошибки ─────────────────────────

export type BreakErrorCode =
  | "SLAB_NOT_FOUND"
  | "SLAB_SOLD" // §2: SOLD → BROKEN_OFFCUT запрещён
  | "SLAB_ALREADY_BROKEN" // §2: BROKEN_OFFCUT — терминал
  | "SLAB_IN_SAMPLE" // TZ №10: SAMPLE — камень у клиента
  | "SLAB_IN_SHOWROOM" // TZ №15: SHOWROOM — return first
  | "SLAB_STATUS_CHANGED" // гонка: условный UPDATE не нашёл ожидаемый статус
  | "BATCH_NOT_FOUND"
  | "NO_PIECES"
  | "INVALID_PIECE"
  | "INVALID_CAUSE" // TZ §5.6: причина боя/распила
  | "PIECES_EXCEED_SLAB" // сумма площадей кусков больше площади плиты (опечатка)
  | "INSUFFICIENT_REMAINDER"; // §3: свободный остаток ушёл бы в минус

/** Ошибка домена «разбить камень» — код для бота/UI + русское сообщение. */
export class BreakError extends Error {
  constructor(
    public readonly code: BreakErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BreakError";
  }
}

// ───────────────────────── Чистые функции (без БД) ─────────────────────────

/**
 * Куски не могут дать больше камня, чем было в плите. Допуск 5 % — на замер
 * рулеткой и округление; сверх него это опечатка («1200» вместо «120»), а не бой.
 */
export const PIECES_AREA_TOLERANCE = 0.05;

/** Площадь плиты для сверки: записанная, иначе длина × ширина (см); null — неизвестна. */
export function slabSourceAreaM2(slab: {
  areaM2: number | null;
  lengthMm: number | null;
  widthMm: number | null;
}): number | null {
  if (slab.areaM2 !== null && slab.areaM2 > 0) return slab.areaM2;
  if (slab.lengthMm && slab.widthMm && slab.lengthMm > 0 && slab.widthMm > 0) {
    return (slab.lengthMm * slab.widthMm) / 10_000;
  }
  return null;
}

/**
 * Сумма площадей кусков против площади плиты. Куски без площади в сумму не
 * входят; площадь плиты неизвестна — сверять не с чем (ok). `exceeds` — сумма
 * больше площади плиты более чем на PIECES_AREA_TOLERANCE.
 */
export function checkPiecesAreaAgainstSlab(
  slabAreaM2: number | null,
  pieces: readonly { areaM2: number | null }[],
): { exceeds: boolean; piecesAreaM2: number; slabAreaM2: number | null } {
  const piecesAreaM2 = pieces.reduce((sum, p) => sum + (p.areaM2 !== null && p.areaM2 > 0 ? p.areaM2 : 0), 0);
  const exceeds =
    slabAreaM2 !== null &&
    slabAreaM2 > 0 &&
    piecesAreaM2 > slabAreaM2 * (1 + PIECES_AREA_TOLERANCE) + 1e-9;
  return { exceeds, piecesAreaM2, slabAreaM2 };
}

/** Бросает PIECES_EXCEED_SLAB с понятным текстом (ru / uz). */
function assertPiecesFitSlab(
  slabAreaM2: number | null,
  pieces: readonly { areaM2: number | null }[],
  locale: Locale,
): void {
  const r = checkPiecesAreaAgainstSlab(slabAreaM2, pieces);
  if (!r.exceeds || r.slabAreaM2 === null) return;
  const fmt = (v: number) => v.toFixed(2).replace(".", ",");
  throw new BreakError(
    "PIECES_EXCEED_SLAB",
    razbit[locale].dom.piecesExceedSlab(fmt(r.piecesAreaM2), fmt(r.slabAreaM2)),
  );
}

/** Минимум сторон у куска: треугольник (data-model.md §1.5 — форма неровная). */
export const MIN_SIDES = 3;

/**
 * «118, 64, 95, 610» → [118, 64, 95, 610].
 * Разделители: запятая, точка с запятой, пробелы. Каждая сторона — целое
 * положительное число (см). Меньше MIN_SIDES сторон или мусор → null.
 */
export function parseSidesMm(raw: string): number[] | null {
  const parts = raw.split(/[,;\s]+/).filter((p) => p !== "");
  if (parts.length < MIN_SIDES) return null;
  const sides: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isSafeInteger(n) || n <= 0) return null;
    sides.push(n);
  }
  return sides;
}

/** Уже распарсенный массив сторон корректен? (защита на границе БД). */
export function validateSidesMm(sides: unknown): sides is number[] {
  return (
    Array.isArray(sides) &&
    sides.length >= MIN_SIDES &&
    sides.every((s) => Number.isSafeInteger(s) && s > 0)
  );
}

// ───────────── TZ §5.6 «Причины» — taxonomy (metadata, not inventory) ─────────────
// Spec examples (L185): «бой при перемещении, распил в цехе …, клиент порезал
// … и т.п.» → fixed short list + OTHER. §9: one select > free text analytics.

/** Max length for optional note when code = OTHER (phone-friendly). */
export const BREAK_CAUSE_NOTE_MAX = 80;

/**
 * Fixed causes from §5.6 examples + OTHER for «и т.п.».
 * Codes are stable for analytics; labelRu is what humans see.
 */
export const BREAK_CAUSES = [
  { code: "MOVE_BREAK", labelRu: "Бой при перемещении" },
  { code: "WORKSHOP_CUT", labelRu: "Распил в цехе (изделие)" },
  { code: "CLIENT_CUT", labelRu: "Клиент порезал купленный камень" },
  { code: "OTHER", labelRu: "Другое" },
] as const;

export type BreakCauseCode = (typeof BREAK_CAUSES)[number]["code"];

export type BreakCause = {
  code: BreakCauseCode;
  labelRu: string;
  /** Only meaningful for OTHER; otherwise null. */
  otherNote: string | null;
};

const BREAK_CAUSE_BY_CODE: Record<BreakCauseCode, string> = Object.fromEntries(
  BREAK_CAUSES.map((c) => [c.code, c.labelRu]),
) as Record<BreakCauseCode, string>;

export function isBreakCauseCode(v: string): v is BreakCauseCode {
  return Object.prototype.hasOwnProperty.call(BREAK_CAUSE_BY_CODE, v);
}

/**
 * Parse form/bot input. **Required** (empty → fail): analytics useless if blank,
 * but list is 4 taps max (§9 simplicity). OTHER may carry a short optional note.
 */
export function parseBreakCause(
  rawCode: string | null | undefined,
  otherNote?: string | null,
  locale: Locale = "ru",
): { ok: true; cause: BreakCause } | { ok: false; message: string } {
  const d = razbit[locale].dom;
  const code = (rawCode ?? "").trim();
  if (!code) {
    return { ok: false, message: d.causeRequired };
  }
  if (!isBreakCauseCode(code)) {
    return { ok: false, message: d.causeUnknown };
  }
  const labelRu = BREAK_CAUSE_BY_CODE[code];
  let note: string | null = null;
  if (code === "OTHER") {
    const t = (otherNote ?? "").trim();
    if (t.length > BREAK_CAUSE_NOTE_MAX) {
      return {
        ok: false,
        message: d.causeNoteMax(BREAK_CAUSE_NOTE_MAX),
      };
    }
    note = t || null;
  }
  return { ok: true, cause: { code, labelRu, otherNote: note } };
}

/** Подпись причины на языке интерфейса (код не меняется). */
export function breakCauseLabel(code: string, locale: Locale = "ru"): string {
  return razbit[locale].cause[code] ?? code;
}

/** AuditLog payload fields for BREAK/SPLIT (read-back + analytics). */
export function breakCauseAuditFields(cause: BreakCause): {
  breakReason: BreakCauseCode;
  breakReasonLabel: string;
  breakReasonNote: string | null;
} {
  return {
    breakReason: cause.code,
    breakReasonLabel: cause.labelRu,
    breakReasonNote: cause.otherNote,
  };
}


export type CanBreakResult =
  | { allowed: true; cancelsReservation: boolean }
  | {
      allowed: false;
      code:
        | "SLAB_SOLD"
        | "SLAB_ALREADY_BROKEN"
        | "SLAB_IN_SAMPLE"
        | "SLAB_IN_SHOWROOM";
      message: string;
    };

/**
 * Решение «можно ли разбить плиту» — data-model.md §2:
 * переходы 3 (AVAILABLE), 6 (RESERVED, бронь авто-CANCELLED) и
 * 9 (RETURNED — вернулся битым). SOLD, BROKEN_OFFCUT и SAMPLE (TZ №10) — явный запрет.
 */
export function canBreak(status: UnitStatus, locale: Locale = "ru"): CanBreakResult {
  const d = razbit[locale].dom;
  switch (status) {
    case "AVAILABLE":
    case "RETURNED":
      return { allowed: true, cancelsReservation: false };
    case "RESERVED":
      return { allowed: true, cancelsReservation: true };
    case "SOLD":
      return {
        allowed: false,
        code: "SLAB_SOLD",
        message: d.slabSold,
      };
    case "BROKEN_OFFCUT":
      return {
        allowed: false,
        code: "SLAB_ALREADY_BROKEN",
        message: d.slabBroken,
      };
    case "SAMPLE":
      return {
        allowed: false,
        code: "SLAB_IN_SAMPLE",
        message: d.slabSample,
      };
    case "SHOWROOM":
      return {
        allowed: false,
        code: "SLAB_IN_SHOWROOM",
        message: d.slabShowroom,
      };
    case "SPLIT":
    case "WRITTEN_OFF":
      // Тендер ТЗ T-17/T-19: плиты уже нет как целой единицы.
      return {
        allowed: false,
        code: "SLAB_ALREADY_BROKEN",
        message: d.slabBroken,
      };
  }
}

/**
 * Оценка площади куска по средней плите партии (data-model.md §3:
 * «o'lchov noaniqligi» — average = areaTotalM2 / slabsTotal).
 * Считается только когда партия отслеживает И площадь, И штуки.
 */
export function estimatePieceAreaM2(
  areaTotalM2: number | null,
  slabsTotal: number | null,
): number | null {
  if (areaTotalM2 === null || slabsTotal === null || slabsTotal <= 0) return null;
  return areaTotalM2 / slabsTotal;
}

/**
 * fixes0809 BUG-B: null area must not stay null when the batch tracks m².
 * Order: explicit input → bounding L×W (см → м²) → partiya o'rtachasi.
 * Pure — unit-tested; used by registerDirectPiece / registerDirectPiecesMany.
 */
export function resolveDirectPieceAreaM2(args: {
  areaM2: number | null;
  boundingLengthCm: number;
  boundingWidthCm: number;
  batchAreaTotalM2: number | null;
  batchSlabsTotal: number | null;
}): { areaM2: number | null; areaEstimated: boolean } {
  if (
    args.areaM2 !== null &&
    Number.isFinite(args.areaM2) &&
    args.areaM2 > 0
  ) {
    return { areaM2: args.areaM2, areaEstimated: false };
  }
  // Post TZ12: *Mm field values are centimetres; area from L×W in см.
  const fromBox = areaM2FromCm(
    args.boundingLengthCm,
    args.boundingWidthCm,
  );
  if (Number.isFinite(fromBox) && fromBox > 0) {
    return {
      areaM2: Math.round(fromBox * 1000) / 1000,
      areaEstimated: true,
    };
  }
  const avg = estimatePieceAreaM2(
    args.batchAreaTotalM2,
    args.batchSlabsTotal,
  );
  if (avg !== null) {
    return {
      areaM2: Math.round(avg * 1000) / 1000,
      areaEstimated: true,
    };
  }
  return { areaM2: null, areaEstimated: false };
}

/** Валидный кусок — вход для breakSlab / splitSlab / registerDirectPiece. */
export interface PieceInput {
  kind: PieceKind; // BROKEN (бой) | OFFCUT (остаток)
  sidesMm: number[];
  boundingLengthMm: number;
  boundingWidthMm: number;
  thicknessMm: number | null;
  areaM2: number | null;
  block: string;
  landmark: string;
  /**
   * Чертёж куска (SVG data-URI): контур по фото + измеренные стороны. Только
   * данные куска — на расчёт остатка (§3) не влияет. Нет → null.
   */
  drawingUrl?: string | null;
  /**
   * Тендер ТЗ T-18 — форма куска по сторонам и углам ({sides, angles, points},
   * см). Габарит и площадь уже посчитаны из неё (razbit-shape.ts). Нет → null.
   */
  shape?: ShapeData | null;
}

/** Сырая строка формы (одна строка «кусок» на странице /razbit). */
export interface RawPieceRow {
  kind: string;
  sidesMm: string;
  boundingLengthMm: string;
  boundingWidthMm: string;
  thicknessMm: string;
  areaM2: string;
  block: string;
  landmark: string;
}

/** Ключ — поле строки («sidesMm», «block»…), значение — русское сообщение. */
export type PieceRowErrors = Record<string, string>;

export type ParsePieceRowResult =
  | { ok: true; data: PieceInput }
  | { ok: false; errors: PieceRowErrors };

/**
 * Парсер строки формы → PieceInput. Габариты bounding-прямоугольника
 * проверяются только на положительность: доказать «bounding ≤ комбинаций
 * сторон» в общем случае нельзя (форма произвольная), а мешать складчику —
 * против TZ §9 (простота важнее).
 */
export function parsePieceRow(row: RawPieceRow, locale: Locale = "ru"): ParsePieceRowResult {
  const d = razbit[locale].dom;
  const errors: PieceRowErrors = {};

  const kind: PieceKind | null =
    row.kind === "BROKEN" || row.kind === "OFFCUT" ? row.kind : null;
  if (!kind) errors.kind = d.kindRequired;

  // BUG-01 (ТЗ №4): «Стороны» — НЕОБЯЗАТЕЛЬНЫ (деталь формы для чертежа/AI).
  // Единственный обязательный источник размера — габариты (длина×ширина): по
  // ним ищут остатки. Пусто → прямоугольник [Д, Ш, Д, Ш]. Если введены —
  // минимум 3 стороны (иначе это не многоугольник).
  const sidesRaw = row.sidesMm.trim();
  let sidesMm: number[] | null = null;
  if (sidesRaw !== "") {
    sidesMm = parseSidesMm(row.sidesMm);
    if (!sidesMm) {
      errors.sidesMm = d.sidesFormat;
    }
  }

  const boundingLengthMm = parsePositiveInt(row.boundingLengthMm);
  if (boundingLengthMm === null || boundingLengthMm === undefined) {
    errors.boundingLengthMm = d.lengthInt;
  }
  const boundingWidthMm = parsePositiveInt(row.boundingWidthMm);
  if (boundingWidthMm === null || boundingWidthMm === undefined) {
    errors.boundingWidthMm = d.widthInt;
  }

  // ТЗ №12 + решение владельца 2026-08-10: толщина ДРОБНАЯ (18 мм = 1,8 см).
  const thicknessMm = parseThicknessCm(row.thicknessMm);
  if (thicknessMm === undefined) {
    errors.thicknessMm = d.thicknessFormat;
  }
  const areaM2 = parsePositiveDecimal(row.areaM2);
  if (areaM2 === undefined) {
    errors.areaM2 = d.areaFormat;
  }

  // ТЗ №7 §2 (BUG-01) — единый алфавит/регистр буквы блока (кир/лат дубли).
  const block = normalizeBlockLetter(row.block);
  // ТЗ №18 §2 — ориентир необязателен: кусок может числиться за блоком целиком.
  const landmark = row.landmark.trim();
  if (!block) errors.block = d.blockRequired;

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const len = boundingLengthMm as number;
  const wid = boundingWidthMm as number;
  return {
    ok: true,
    data: {
      kind: kind as PieceKind,
      // Пусто → прямоугольник из габаритов (валидный 4-угольник для чертежа).
      sidesMm: sidesMm ?? [len, wid, len, wid],
      boundingLengthMm: len,
      boundingWidthMm: wid,
      thicknessMm: (thicknessMm ?? null) as number | null,
      areaM2: (areaM2 ?? null) as number | null,
      block,
      landmark,
    },
  };
}

/** Защита на границе БД: PieceInput, собранный не через parsePieceRow (бот). */
export function assertValidPieceInput(p: PieceInput, locale: Locale = "ru"): void {
  const d = razbit[locale].dom;
  if (!validateSidesMm(p.sidesMm)) {
    throw new BreakError("INVALID_PIECE", d.sidesInvalid);
  }
  // A1: верхняя граница см (MAX_INT_FIELD) — иначе Int4-переполнение при вставке
  // Piece (bounding*/thickness — столбцы Int). Слишком большое → ошибка домена,
  // а не 500 из БД. Ловит и вход из бота (не через parsePieceRow).
  const posInt = (n: number) =>
    Number.isSafeInteger(n) && n > 0 && n <= MAX_INT_FIELD;
  if (!posInt(p.boundingLengthMm) || !posInt(p.boundingWidthMm)) {
    throw new BreakError("INVALID_PIECE", d.gabaritInvalid);
  }
  // Толщина — дробная (NUMERIC(5,1)), поэтому свой предикат, не posInt.
  if (
    p.thicknessMm !== null &&
    !(
      Number.isFinite(p.thicknessMm) &&
      p.thicknessMm > 0 &&
      p.thicknessMm <= MAX_THICKNESS_CM
    )
  ) {
    throw new BreakError("INVALID_PIECE", d.thicknessInvalid);
  }
  if (
    p.areaM2 !== null &&
    !(Number.isFinite(p.areaM2) && p.areaM2 > 0 && p.areaM2 <= MAX_DECIMAL_FIELD)
  ) {
    throw new BreakError("INVALID_PIECE", d.areaInvalid);
  }
  // ТЗ №18 §2 — ориентир необязателен, блок обязателен (без него адреса нет).
  if (!p.block.trim()) {
    throw new BreakError("INVALID_PIECE", d.pieceNoBlock);
  }
}

// ───────────────────────── Внутреннее: общий переход ─────────────────────────

interface SlabForBreak {
  id: string;
  batchId: string;
  stoneTypeId: string;
  label: string;
  status: UnitStatus;
  /** Площадь плиты для сверки с кусками (slabSourceAreaM2); null — неизвестна. */
  sourceAreaM2: number | null;
}

interface TransitionResult {
  slab: SlabForBreak;
  previousStatus: UnitStatus;
  cancelledReservationId: string | null;
}

/**
 * Общая часть breakSlab/splitSlab: условный перевод плиты в BROKEN_OFFCUT
 * (§2: UPDATE … WHERE status = <ожидаемый> — 0 строк ⇒ гонка, явная ошибка)
 * + авто-отмена активной брони (переход 6) с AuditLog(RESERVE_CANCEL),
 * чтобы менеджер увидел, ПОЧЕМУ бронь пропала.
 */
async function transitionSlabToBroken(
  tx: Prisma.TransactionClient,
  slabId: string,
  byUserId: string,
  reason: string,
  locale: Locale = "ru",
): Promise<TransitionResult> {
  const d = razbit[locale].dom;
  const row = await tx.slab.findUnique({
    where: { id: slabId },
    select: {
      id: true,
      batchId: true,
      stoneTypeId: true,
      label: true,
      status: true,
      areaM2: true,
      lengthMm: true,
      widthMm: true,
    },
  });
  if (!row) throw new BreakError("SLAB_NOT_FOUND", d.slabNotFound);
  const slab: SlabForBreak = {
    id: row.id,
    batchId: row.batchId,
    stoneTypeId: row.stoneTypeId,
    label: row.label,
    status: row.status,
    sourceAreaM2: slabSourceAreaM2({
      areaM2: row.areaM2 == null ? null : Number(row.areaM2),
      lengthMm: row.lengthMm ?? null,
      widthMm: row.widthMm ?? null,
    }),
  };

  const decision = canBreak(slab.status, locale);
  if (!decision.allowed) throw new BreakError(decision.code, decision.message);

  const updated = await tx.slab.updateMany({
    where: { id: slab.id, status: slab.status },
    data: { status: "BROKEN_OFFCUT" },
  });
  if (updated.count === 0) {
    throw new BreakError("SLAB_STATUS_CHANGED", d.slabStatusChanged);
  }

  let cancelledReservationId: string | null = null;
  if (decision.cancelsReservation) {
    const reservation = await tx.reservation.findFirst({
      where: { slabId: slab.id, status: "ACTIVE" },
      select: { id: true, managerId: true, customerName: true },
    });
    if (reservation) {
      await tx.reservation.update({
        where: { id: reservation.id },
        data: { status: "CANCELLED", resolvedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          userId: byUserId,
          action: "RESERVE_CANCEL",
          entityType: "Reservation",
          entityId: reservation.id,
          payload: {
            reason, // «камень разбит» / «камень распилен»
            slabId: slab.id,
            slabLabel: slab.label,
            managerId: reservation.managerId,
            customerName: reservation.customerName,
          },
        },
      });
      cancelledReservationId = reservation.id;
    }
  }

  return { slab, previousStatus: slab.status, cancelledReservationId };
}

/** Куски из плиты: originSlabId ЗАПОЛНЕН ⇒ в формуле §3 НЕ участвуют. */
async function createSlabPieces(
  tx: Prisma.TransactionClient,
  slab: SlabForBreak,
  pieces: readonly PieceInput[],
  byUserId: string,
): Promise<string[]> {
  const pieceIds: string[] = [];
  for (const p of pieces) {
    const piece = await tx.piece.create({
      data: {
        stoneTypeId: slab.stoneTypeId,
        batchId: slab.batchId, // партия копируется с плиты
        originSlabId: slab.id,
        kind: p.kind,
        sidesMm: p.sidesMm,
        boundingLengthMm: p.boundingLengthMm,
        boundingWidthMm: p.boundingWidthMm,
        thicknessMm: p.thicknessMm,
        areaM2: p.areaM2 === null ? null : String(p.areaM2),
        // Чертёж по фото из «Разбить» (TZ §5.5); без фото — null.
        drawingUrl: p.drawingUrl ?? null,
        ...(p.shape ? { shape: p.shape as unknown as Prisma.InputJsonValue } : {}),
        block: p.block,
        landmark: p.landmark,
        createdById: byUserId,
      },
      select: { id: true },
    });
    pieceIds.push(piece.id);
  }
  return pieceIds;
}

function piecesPayload(pieces: readonly PieceInput[]) {
  return pieces.map((p) => ({
    kind: p.kind,
    sidesMm: p.sidesMm,
    boundingLengthMm: p.boundingLengthMm,
    boundingWidthMm: p.boundingWidthMm,
    thicknessMm: p.thicknessMm,
    areaM2: p.areaM2,
    block: p.block,
    landmark: p.landmark,
  }));
}

// ───────────────────────── breakSlab — TZ §6.4, случай А ─────────────────────────

export interface BreakSlabParams {
  /** Язык текстов BreakError (экран складчика); по умолчанию русский. */
  locale?: Locale;
  slabId: string;
  pieces: PieceInput[];
  byUserId: string;
  /** TZ §5.6 — required cause (metadata only; not inventory). */
  cause: BreakCause;
}

export interface BreakSlabResult {
  slabId: string;
  slabLabel: string;
  previousStatus: UnitStatus;
  pieceIds: string[];
  cancelledReservationId: string | null;
}

/**
 * Бой: плита → BROKEN_OFFCUT + ≥1 Piece с originSlabId (одна транзакция,
 * §1.10). Куски НЕ списываются из партии повторно — плита уже минус в §3.
 */
export async function breakSlab(params: BreakSlabParams): Promise<BreakSlabResult> {
  const locale = params.locale ?? "ru";
  const d = razbit[locale].dom;
  if (params.pieces.length === 0) {
    throw new BreakError("NO_PIECES", d.noPieces);
  }
  params.pieces.forEach((p) => assertValidPieceInput(p, locale));
  if (!params.cause?.code || !isBreakCauseCode(params.cause.code)) {
    throw new BreakError("INVALID_CAUSE", d.causeRequired);
  }

  return db.$transaction(async (tx) => {
    const { slab, previousStatus, cancelledReservationId } =
      await transitionSlabToBroken(
        tx,
        params.slabId,
        params.byUserId,
        `камень разбит (${params.cause.labelRu})`,
        locale,
      );
    assertPiecesFitSlab(slab.sourceAreaM2, params.pieces, locale);

    const pieceIds = await createSlabPieces(tx, slab, params.pieces, params.byUserId);

    await tx.auditLog.create({
      data: {
        userId: params.byUserId,
        action: "BREAK",
        entityType: "Slab",
        entityId: slab.id,
        payload: {
          slabLabel: slab.label,
          previousStatus,
          pieceCount: pieceIds.length,
          pieceIds,
          pieces: piecesPayload(params.pieces),
          cancelledReservationId,
          ...breakCauseAuditFields(params.cause),
        },
      },
    });

    return {
      slabId: slab.id,
      slabLabel: slab.label,
      previousStatus,
      pieceIds,
      cancelledReservationId,
    };
  });
}

// ───────────────────────── splitSlab — TZ §6.4, случай Б ─────────────────────────

export interface SplitSoldPart {
  customerName: string;
  price: number | null;
}

export interface SplitSlabParams {
  /** Язык текстов BreakError (экран складчика); по умолчанию русский. */
  locale?: Locale;
  slabId: string;
  /** Часть ушла клиенту/в изделие (TZ §5.6/§8): фиксируется в payload SPLIT И
   *  создаёт SaleRecord (targetType=SLAB) той же транзакцией, чтобы проданная
   *  часть была видна в «Последних продажах». Остаток инвентаря НЕ трогается —
   *  плита уже списана распилом (SaleRecord history-only, см. ниже). */
  soldPart?: SplitSoldPart;
  remainderPieces: PieceInput[];
  byUserId: string;
  /** TZ §5.6 — required cause (metadata only). */
  cause: BreakCause;
}

export interface SplitSlabResult extends BreakSlabResult {
  soldPart: SplitSoldPart | null;
  /** id созданного SaleRecord для проданной части, иначе null. */
  soldSaleId: string | null;
}

/**
 * Распил (TZ §6.4 случай Б): плита → BROKEN_OFFCUT, остатки — Piece с
 * originSlabId. Проданная часть (soldPart) записывается в payload AuditLog(SPLIT)
 * И оформляется как SaleRecord(targetType=SLAB, slabId=плита) той же транзакцией
 * (TZ §5.6/§8), чтобы попасть в историю продаж «кому ушло».
 *
 * ВАЖНО (нет двойного списания): SaleRecord НЕ входит в формулу свободного
 * остатка §3 (inventory.computeFreeRemainder оперирует счётчиками партии,
 * плитами и прямыми кусками — SaleRecord там нет). Плита уже вычтена из остатка
 * самим распилом (переход в BROKEN_OFFCUT + originSlabId-куски вне формулы), а
 * SaleRecord здесь — только история/выручка, поэтому остаток он не двигает.
 */
export async function splitSlab(params: SplitSlabParams): Promise<SplitSlabResult> {
  const locale = params.locale ?? "ru";
  const d = razbit[locale].dom;
  if (params.remainderPieces.length === 0) {
    throw new BreakError("NO_PIECES", d.noOffcut);
  }
  params.remainderPieces.forEach((p) => assertValidPieceInput(p, locale));
  if (!params.cause?.code || !isBreakCauseCode(params.cause.code)) {
    throw new BreakError("INVALID_CAUSE", d.causeRequired);
  }
  const soldPart = params.soldPart ?? null;

  return db.$transaction(async (tx) => {
    const { slab, previousStatus, cancelledReservationId } =
      await transitionSlabToBroken(
        tx,
        params.slabId,
        params.byUserId,
        `камень распилен (${params.cause.labelRu})`,
        locale,
      );
    assertPiecesFitSlab(slab.sourceAreaM2, params.remainderPieces, locale);

    const pieceIds = await createSlabPieces(
      tx,
      slab,
      params.remainderPieces,
      params.byUserId,
    );

    // TZ §5.6/§8: проданная часть → SaleRecord (history-only, остаток не двигает —
    // см. док-комментарий функции). targetType=SLAB, slabId=распиленная плита
    // (соответствует CHECK-constraint SaleRecord: SLAB ⇒ только slabId).
    let soldSaleId: string | null = null;
    if (soldPart) {
      const customerName = soldPart.customerName.trim();
      const sale = await tx.saleRecord.create({
        data: {
          managerId: params.byUserId,
          customerName,
          customerContact: null,
          targetType: "SLAB",
          slabId: slab.id,
          price: soldPart.price === null ? null : soldPart.price.toFixed(2),
          soldAt: new Date(),
        },
        select: { id: true },
      });
      soldSaleId = sale.id;
    }

    await tx.auditLog.create({
      data: {
        userId: params.byUserId,
        action: "SPLIT",
        entityType: "Slab",
        entityId: slab.id,
        payload: {
          slabLabel: slab.label,
          previousStatus,
          // {customerName, price} | null — также оформлено в SaleRecord (§5.6/§8)
          soldPart: soldPart
            ? { customerName: soldPart.customerName, price: soldPart.price }
            : null,
          soldSaleId,
          pieceCount: pieceIds.length,
          pieceIds,
          pieces: piecesPayload(params.remainderPieces),
          cancelledReservationId,
          ...breakCauseAuditFields(params.cause),
        },
      },
    });

    return {
      slabId: slab.id,
      slabLabel: slab.label,
      previousStatus,
      pieceIds,
      cancelledReservationId,
      soldPart,
      soldSaleId,
    };
  });
}

// ─────────── ТЗ №19 B3 — бой из узора: узор, место, толщина ───────────

/**
 * Каждый кусок прямого боя списывает ПЛИТУ из узора и из его места (а не из
 * абстрактного остатка партии). Смешанная партия без узора → ошибка; толщина
 * куска по умолчанию — толщина узора. Вызывается под row-lock партии.
 */
async function attributeDirectPieces(
  tx: Prisma.TransactionClient,
  batchId: string,
  batchPatternId: string | null | undefined,
  rows: readonly { block: string; landmark: string; thicknessMm?: number | null }[],
  locale: Locale = "ru",
): Promise<{
  batchPatternId: string | null;
  defaultThicknessMm: number | null;
  allocations: LocationAllocation[];
  unitAreaM2: number;
}> {
  const d = razbit[locale].dom;
  const stock = patternsOfBatch(await loadPatternStock(tx, [batchId]), batchId);
  const patternId = batchPatternId?.trim() || null;
  if (stock.length > 0 && !patternId) {
    throw new BreakError("INVALID_PIECE", d.patternRequired);
  }
  const first = rows[0];
  const preferBy = (locs: readonly { id: string; block: string; landmark: string }[]) =>
    first ? (locs.find((l) => l.block === first.block && l.landmark === first.landmark)?.id ??
      locs.find((l) => l.block === first.block)?.id ?? null) : null;

  if (patternId) {
    const ps = stock.find((p) => p.id === patternId);
    if (!ps) throw new BreakError("BATCH_NOT_FOUND", d.patternNotFound);
    if (ps.slabsFree < rows.length) {
      throw new BreakError(
        "INSUFFICIENT_REMAINDER",
        d.patternNoFree(ps.description, Math.max(0, ps.slabsFree)),
      );
    }
    return {
      batchPatternId: ps.id,
      defaultThicknessMm: ps.thicknessMm,
      allocations: allocateFromLocations(ps.locations, rows.length, preferBy(ps.locations)),
      unitAreaM2: ps.unitAreaM2,
    };
  }
  const batch = await tx.batch.findUnique({
    where: { id: batchId },
    select: {
      lengthMm: true,
      widthMm: true,
      thicknessMm: true,
      slabsTotal: true,
      areaTotalM2: true,
      locations: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, block: true, landmark: true, slabsHere: true, areaHereM2: true },
      },
    },
  });
  const locs = (batch?.locations ?? []).map((l) => ({ ...l, areaHereM2: toNum(l.areaHereM2) }));
  const area = batch ? toNum(batch.areaTotalM2) : null;
  const unitAreaM2 =
    batch?.lengthMm && batch.widthMm
      ? (batch.lengthMm * batch.widthMm) / 10_000
      : batch?.slabsTotal && area
        ? area / batch.slabsTotal
        : 0;
  return {
    batchPatternId: null,
    defaultThicknessMm: batch?.thicknessMm == null ? null : Number(batch.thicknessMm.toString()),
    allocations: allocateFromLocations(locs, rows.length, preferBy(locs)),
    unitAreaM2,
  };
}

// ──────────────────── registerDirectPiece — бой без плиты ────────────────────

export interface RegisterDirectPieceParams extends PieceInput {
  /** Язык текстов BreakError (экран складчика); по умолчанию русский. */
  locale?: Locale;
  batchId: string;
  /**
   * @deprecated fixes0809 BUG-A: §3 always −1 slab per direct Piece
   * (originSlabId IS NULL). Flag is ignored for remainder arithmetic; kept for
   * audit payload / call-site compatibility. UI checkbox removed.
   */
  decrementSlabs?: boolean;
  byUserId: string;
  /** §5.5b: AI-chertyoj (o'zi-yetarli SVG data-URI). Ixtiyoriy — default null. */
  drawingUrl?: string | null;
  /** TZ §5.6 — required cause (metadata; same field as /razbit). */
  cause: BreakCause;
  /** ТЗ №19 B3 — узор, из которого бой (обязателен, если в партии узоры). */
  batchPatternId?: string | null;
}

export interface RegisterDirectPieceResult {
  pieceId: string;
  areaM2: number | null;
  areaEstimated: boolean;
  slabsFreeAfter: number | null;
  areaFreeM2After: number | null;
}

function toNum(d: { toString(): string } | null): number | null {
  return d === null ? null : Number(d.toString());
}

/**
 * Бой, найденный в партии без выделенной плиты: Piece с originSlabId = null —
 * §3: ALWAYS −1 к slabsFree и −areaM2 к areaFreeM2 (data-model.md §3).
 * Area never stays null when the batch tracks m² (fixes0809 BUG-B).
 */
export async function registerDirectPiece(
  params: RegisterDirectPieceParams,
): Promise<RegisterDirectPieceResult> {
  const locale = params.locale ?? "ru";
  const d = razbit[locale].dom;
  assertValidPieceInput(params, locale);
  if (!params.cause?.code || !isBreakCauseCode(params.cause.code)) {
    throw new BreakError("INVALID_CAUSE", d.causeRequired);
  }

  return db.$transaction(async (tx) => {
    // S2-conc: прямой Piece (originSlabId = null) — вход формулы §3 (−1 к
    // slabsFree, −areaM2 к areaFreeM2). Замок на строку партии ПЕРВЫМ, до чтения
    // счётчиков/плит/кусков, сериализует эту вставку с параллельной продажей
    // объёма / другим прямым боем — иначе guard читает устаревший остаток и
    // партию можно увести в минус (см. batch-lock.ts).
    await lockBatchForUpdate(tx, params.batchId);
    const batch = await tx.batch.findUnique({
      where: { id: params.batchId },
      select: {
        id: true,
        stoneTypeId: true,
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
    if (!batch) throw new BreakError("BATCH_NOT_FOUND", d.batchNotFound);

    const resolved = resolveDirectPieceAreaM2({
      areaM2: params.areaM2,
      boundingLengthCm: params.boundingLengthMm,
      boundingWidthCm: params.boundingWidthMm,
      batchAreaTotalM2: toNum(batch.areaTotalM2),
      batchSlabsTotal: batch.slabsTotal,
    });
    const areaM2 = resolved.areaM2;
    const areaEstimated = resolved.areaEstimated;
    // If the batch tracks m², refuse a silent null (would inflate free m²).
    if (areaM2 === null && batch.areaTotalM2 !== null) {
      throw new BreakError("INVALID_PIECE", d.areaOrGabarit);
    }

    // Guard §3: пересчёт свободного остатка С УЧЁТОМ нового куска.
    // Always include piece in directPieces (BUG-A: no optional slab debit).
    const after = computeFreeRemainder(
      {
        slabsTotal: batch.slabsTotal,
        areaTotalM2: toNum(batch.areaTotalM2),
        slabsAdjusted: batch.slabsAdjusted,
        areaAdjustedM2: toNum(batch.areaAdjustedM2) ?? 0,
        slabsSoldDirect: batch.slabsSoldDirect,
        areaSoldDirectM2: toNum(batch.areaSoldDirectM2) ?? 0,
      },
      batch.slabs.map((s) => ({ areaM2: toNum(s.areaM2) })),
      [...batch.pieces.map((p) => ({ areaM2: toNum(p.areaM2) })), { areaM2 }],
    );
    if (after.slabsFree !== null && after.slabsFree < 0) {
      throw new BreakError(
        "INSUFFICIENT_REMAINDER",
        d.batchNoFree,
      );
    }
    if (after.areaFreeM2 !== null && after.areaFreeM2 < -1e-9) {
      throw new BreakError(
        "INSUFFICIENT_REMAINDER",
        d.areaOverFree,
      );
    }

    // ТЗ №19 B3 — узор и место, откуда ушла плита.
    const attr = await attributeDirectPieces(tx, batch.id, params.batchPatternId, [params], locale);
    await takeFromLocationsInTx(tx, attr.allocations, attr.unitAreaM2);

    const piece = await tx.piece.create({
      data: {
        stoneTypeId: batch.stoneTypeId,
        batchId: batch.id,
        batchPatternId: attr.batchPatternId,
        originSlabId: null,
        kind: params.kind,
        sidesMm: params.sidesMm,
        boundingLengthMm: params.boundingLengthMm,
        boundingWidthMm: params.boundingWidthMm,
        thicknessMm: params.thicknessMm ?? attr.defaultThicknessMm,
        areaM2: areaM2 === null ? null : String(areaM2),
        drawingUrl: params.drawingUrl ?? null, // §5.5b — AI-chertyoj (ixtiyoriy)
        block: params.block,
        landmark: params.landmark,
        createdById: params.byUserId,
      },
      select: { id: true },
    });

    await tx.auditLog.create({
      data: {
        userId: params.byUserId,
        action: "BREAK",
        entityType: "Piece",
        entityId: piece.id,
        payload: {
          batchId: batch.id,
          batchPatternId: attr.batchPatternId,
          direct: true, // без выделенной плиты
          // §3 always −1; flag kept true for journal clarity (checkbox removed).
          decrementSlabs: true,
          kind: params.kind,
          sidesMm: params.sidesMm,
          boundingLengthMm: params.boundingLengthMm,
          boundingWidthMm: params.boundingWidthMm,
          areaM2,
          areaEstimated,
          slabsFreeAfter: after.slabsFree,
          areaFreeM2After: after.areaFreeM2,
          ...breakCauseAuditFields(params.cause),
        },
      },
    });

    return {
      pieceId: piece.id,
      areaM2,
      areaEstimated,
      slabsFreeAfter: after.slabsFree,
      areaFreeM2After: after.areaFreeM2,
    };
  });
}

// ──────────────── registerDirectPiecesMany — многострочный бой (A4) ────────────────

export interface RegisterDirectPiecesManyParams {
  /** Язык текстов BreakError (экран складчика); по умолчанию русский. */
  locale?: Locale;
  /** ≥1 кусок; block/landmark у каждого свои (PieceInput). */
  rows: PieceInput[];
  batchId: string;
  /**
   * @deprecated fixes0809 BUG-A: ignored for remainder; §3 always −1 per row.
   * Kept optional for call-site compatibility.
   */
  decrementSlabs?: boolean;
  byUserId: string;
  /** §5.5b: AI-chertyoj — общий (обычно null для /razbit direct). */
  drawingUrl?: string | null;
  /** TZ §5.6 — required cause (one cause for the whole multi-row submit). */
  cause: BreakCause;
  /** ТЗ №19 B3 — узор, из которого бой (обязателен, если в партии узоры). */
  batchPatternId?: string | null;
}

export interface RegisterDirectPiecesManyResult {
  pieceIds: string[];
  slabsFreeAfter: number | null;
  areaFreeM2After: number | null;
}

/**
 * A4: несколько прямых боёв (originSlabId = null) ОДНОЙ транзакцией —
 * атомарно, всё-или-ничего. В отличие от цикла registerDirectPiece (по
 * транзакции на строку), здесь:
 *  • ОДИН lockBatchForUpdate ПЕРВЫМ оператором (та же гарантия сериализации §3);
 *  • guard §3 считается на СУММЕ всех строк (не построчно) — партия не уйдёт
 *    в минус из-за агрегата, даже если каждая строка по отдельности прошла бы;
 *  • при ошибке (guard/валидация) не пишется НИ одной строки — worker не
 *    получит форму, наполовину сохранённую, и не задублирует при повторе.
 * Поведение registerDirectPiece НЕ меняется — у него свои вызывающие (в т.ч.
 * §5.5b singan), которым нужна одна строка на транзакцию.
 *
 * QA C: прямой кусок по §3 списывает 1 плиту, но лишь СВОЮ площадь — для «плита
 * разбилась» это завышает свободные м². /razbit «Из партии» поэтому идёт через
 * breakSlabFromBatch (списывает площадь плиты); здесь — только кусок без плиты.
 */
export async function registerDirectPiecesMany(
  params: RegisterDirectPiecesManyParams,
): Promise<RegisterDirectPiecesManyResult> {
  const locale = params.locale ?? "ru";
  const d = razbit[locale].dom;
  if (params.rows.length === 0) {
    throw new BreakError("NO_PIECES", d.noPieces);
  }
  params.rows.forEach((p) => assertValidPieceInput(p, locale));
  if (!params.cause?.code || !isBreakCauseCode(params.cause.code)) {
    throw new BreakError("INVALID_CAUSE", d.causeRequired);
  }

  return db.$transaction(async (tx) => {
    // S2-conc: замок на строку партии ПЕРВЫМ — до чтения счётчиков/плит/кусков.
    await lockBatchForUpdate(tx, params.batchId);
    const batch = await tx.batch.findUnique({
      where: { id: params.batchId },
      select: {
        id: true,
        stoneTypeId: true,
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
    if (!batch) throw new BreakError("BATCH_NOT_FOUND", d.batchNotFound);

    // Area resolution per row (BUG-B): never leave null when batch tracks m².
    const prepared = params.rows.map((p) => {
      const resolved = resolveDirectPieceAreaM2({
        areaM2: p.areaM2,
        boundingLengthCm: p.boundingLengthMm,
        boundingWidthCm: p.boundingWidthMm,
        batchAreaTotalM2: toNum(batch.areaTotalM2),
        batchSlabsTotal: batch.slabsTotal,
      });
      if (resolved.areaM2 === null && batch.areaTotalM2 !== null) {
        throw new BreakError("INVALID_PIECE", d.areaOrGabarit);
      }
      return {
        input: p,
        areaM2: resolved.areaM2,
        areaEstimated: resolved.areaEstimated,
      };
    });

    // Guard §3 на АГРЕГАТЕ: каждый прямой кусок −1 плита (§3 / BUG-A).
    const after = computeFreeRemainder(
      {
        slabsTotal: batch.slabsTotal,
        areaTotalM2: toNum(batch.areaTotalM2),
        slabsAdjusted: batch.slabsAdjusted,
        areaAdjustedM2: toNum(batch.areaAdjustedM2) ?? 0,
        slabsSoldDirect: batch.slabsSoldDirect,
        areaSoldDirectM2: toNum(batch.areaSoldDirectM2) ?? 0,
      },
      batch.slabs.map((s) => ({ areaM2: toNum(s.areaM2) })),
      [
        ...batch.pieces.map((p) => ({ areaM2: toNum(p.areaM2) })),
        ...prepared.map((pp) => ({ areaM2: pp.areaM2 })),
      ],
    );
    if (after.slabsFree !== null && after.slabsFree < 0) {
      throw new BreakError(
        "INSUFFICIENT_REMAINDER",
        d.batchNotEnough,
      );
    }
    if (after.areaFreeM2 !== null && after.areaFreeM2 < -1e-9) {
      throw new BreakError(
        "INSUFFICIENT_REMAINDER",
        d.areaSumOverFree,
      );
    }

    // ТЗ №19 B3 — каждый кусок списывает плиту из узора и его места.
    const attr = await attributeDirectPieces(
      tx,
      batch.id,
      params.batchPatternId,
      params.rows,
      locale,
    );
    await takeFromLocationsInTx(tx, attr.allocations, attr.unitAreaM2);

    const pieceIds: string[] = [];
    for (const pp of prepared) {
      const p = pp.input;
      const piece = await tx.piece.create({
        data: {
          stoneTypeId: batch.stoneTypeId,
          batchId: batch.id,
          batchPatternId: attr.batchPatternId,
          originSlabId: null,
          kind: p.kind,
          sidesMm: p.sidesMm,
          boundingLengthMm: p.boundingLengthMm,
          boundingWidthMm: p.boundingWidthMm,
          thicknessMm: p.thicknessMm ?? attr.defaultThicknessMm,
          areaM2: pp.areaM2 === null ? null : String(pp.areaM2),
          drawingUrl: p.drawingUrl ?? params.drawingUrl ?? null,
          ...(p.shape ? { shape: p.shape as unknown as Prisma.InputJsonValue } : {}),
          block: p.block,
          landmark: p.landmark,
          createdById: params.byUserId,
        },
        select: { id: true },
      });
      pieceIds.push(piece.id);

      await tx.auditLog.create({
        data: {
          userId: params.byUserId,
          action: "BREAK",
          entityType: "Piece",
          entityId: piece.id,
          payload: {
            batchId: batch.id,
            batchPatternId: attr.batchPatternId,
            direct: true,
            batchRows: params.rows.length, // A4: часть атомарной многострочной записи
            decrementSlabs: true, // §3 always
            kind: p.kind,
            sidesMm: p.sidesMm,
            boundingLengthMm: p.boundingLengthMm,
            boundingWidthMm: p.boundingWidthMm,
            areaM2: pp.areaM2,
            areaEstimated: pp.areaEstimated,
            slabsFreeAfter: after.slabsFree,
            areaFreeM2After: after.areaFreeM2,
            ...breakCauseAuditFields(params.cause),
          },
        },
      });
    }

    return {
      pieceIds,
      slabsFreeAfter: after.slabsFree,
      areaFreeM2After: after.areaFreeM2,
    };
  });
}

// ───────────── breakSlabFromBatch — одна плита из партии → N кусков ─────────────

export interface BreakSlabFromBatchParams {
  /** Язык текстов BreakError (экран складчика); по умолчанию русский. */
  locale?: Locale;
  batchId: string;
  /** ТЗ №19 B3 — узор, из которого плита (обязателен, если в партии узоры). */
  batchPatternId?: string | null;
  /** ≥1 кусок, у каждого свой размер и место. */
  pieces: PieceInput[];
  byUserId: string;
  cause: BreakCause;
}

export interface BreakSlabFromBatchResult extends BreakSlabResult {
  slabsFreeAfter: number | null;
}

/**
 * Элёр (вопрос 3): «плита разбилась — сколько кусков, столько размеров,
 * в одной партии». Раньше «Из партии» писал каждый кусок прямым боем
 * (originSlabId = null), и каждый кусок списывал по плите: 3 куска = −3 плиты.
 *
 * Здесь — ОДНОЙ транзакцией:
 *  1. из партии выделяется «Плита №N» (separateSlabInTx: batch-lock, guard §3,
 *     узор и место уменьшаются на 1) — это и есть единственное списание;
 *  2. плита сразу уходит в BROKEN_OFFCUT (как обычный бой плиты);
 *  3. куски пишутся с originSlabId = эта плита ⇒ в формуле §3 не участвуют.
 * Итог: −1 плита, N кусков, каждый со своим размером.
 *
 * QA C: плите сразу пишется её площадь (recordSlabArea) — S узора, иначе средняя
 * плита партии; раньше areaM2 = null ⇒ партия списывала среднюю по партии, а не
 * площадь плиты узора. N ≥ 1: «Из партии» с одним куском тоже идёт сюда (прямой
 * бой списывал 1 плиту, но только площадь куска — «0 плит / 33,66 м²»).
 */
export async function breakSlabFromBatch(
  params: BreakSlabFromBatchParams,
): Promise<BreakSlabFromBatchResult> {
  const locale = params.locale ?? "ru";
  const d = razbit[locale].dom;
  if (params.pieces.length === 0) {
    throw new BreakError("NO_PIECES", d.noPieces);
  }
  params.pieces.forEach((p) => assertValidPieceInput(p, locale));
  if (!params.cause?.code || !isBreakCauseCode(params.cause.code)) {
    throw new BreakError("INVALID_CAUSE", d.causeRequired);
  }

  return db.$transaction(async (tx) => {
    const batch = await tx.batch.findUnique({
      where: { id: params.batchId },
      select: { id: true, stoneTypeId: true, slabsTotal: true, areaTotalM2: true },
    });
    if (!batch) throw new BreakError("BATCH_NOT_FOUND", d.batchNotFound);

    // Узор обязателен, если в партии узоры (как у прямого боя).
    const stock = patternsOfBatch(await loadPatternStock(tx, [batch.id]), batch.id);
    const patternId = params.batchPatternId?.trim() || null;
    if (stock.length > 0 && !patternId) {
      throw new BreakError("INVALID_PIECE", d.patternRequired);
    }

    const first = params.pieces[0];
    let slabId: string;
    try {
      slabId = await separateSlabInTx(tx, {
        batchId: batch.id,
        stoneTypeId: batch.stoneTypeId,
        batchPatternId: patternId,
        block: first.block,
        landmark: first.landmark,
        needsCheck: false,
        separatedById: params.byUserId,
        photoRequestId: null,
        requirePattern: stock.length > 0,
        // QA C: плита разбита — замера не будет; её площадь (S узора / средняя
        // партии) уходит из свободных м², куски несут свою (originSlabId ⇒ вне §3).
        recordSlabArea: true,
        locale,
      });
    } catch (e) {
      if (e instanceof SlabSeparationError) {
        throw new BreakError(
          e.code === "PATTERN_REQUIRED" ? "INVALID_PIECE" : e.code,
          e.code === "INSUFFICIENT_REMAINDER" ? d.batchNotEnough : e.message,
        );
      }
      throw e;
    }

    const { slab, previousStatus, cancelledReservationId } = await transitionSlabToBroken(
      tx,
      slabId,
      params.byUserId,
      `камень разбит (${params.cause.labelRu})`,
      locale,
    );

    // Толщина и площадь куска: не задано — берём толщину плиты, площадь — по габариту.
    const slabRow = await tx.slab.findUnique({
      where: { id: slabId },
      select: { thicknessMm: true },
    });
    const slabThickness = slabRow?.thicknessMm == null ? null : Number(slabRow.thicknessMm);
    const pieces = params.pieces.map((p) => ({
      ...p,
      thicknessMm: p.thicknessMm ?? slabThickness,
      areaM2: resolveDirectPieceAreaM2({
        areaM2: p.areaM2,
        boundingLengthCm: p.boundingLengthMm,
        boundingWidthCm: p.boundingWidthMm,
        batchAreaTotalM2: toNum(batch.areaTotalM2),
        batchSlabsTotal: batch.slabsTotal,
      }).areaM2,
    }));

    // Плита из партии получила площадь при выделении (recordSlabArea) — куски
    // не могут дать больше неё (та же сверка, что у боя отдельной плиты).
    assertPiecesFitSlab(slab.sourceAreaM2, pieces, locale);
    const pieceIds = await createSlabPieces(tx, slab, pieces, params.byUserId);

    await tx.auditLog.create({
      data: {
        userId: params.byUserId,
        action: "BREAK",
        entityType: "Slab",
        entityId: slab.id,
        payload: {
          slabLabel: slab.label,
          previousStatus,
          fromBatch: true,
          batchId: batch.id,
          batchPatternId: patternId,
          pieceCount: pieceIds.length,
          pieceIds,
          pieces: piecesPayload(pieces),
          cancelledReservationId,
          ...breakCauseAuditFields(params.cause),
        },
      },
    });

    const fresh = await tx.batch.findUnique({
      where: { id: batch.id },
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
    const after = fresh
      ? computeFreeRemainder(
          {
            slabsTotal: fresh.slabsTotal,
            areaTotalM2: toNum(fresh.areaTotalM2),
            slabsAdjusted: fresh.slabsAdjusted,
            areaAdjustedM2: toNum(fresh.areaAdjustedM2) ?? 0,
            slabsSoldDirect: fresh.slabsSoldDirect,
            areaSoldDirectM2: toNum(fresh.areaSoldDirectM2) ?? 0,
          },
          fresh.slabs.map((s) => ({ areaM2: toNum(s.areaM2) })),
          fresh.pieces.map((p) => ({ areaM2: toNum(p.areaM2) })),
        )
      : { slabsFree: null };

    return {
      slabId: slab.id,
      slabLabel: slab.label,
      previousStatus,
      pieceIds,
      cancelledReservationId,
      slabsFreeAfter: after.slabsFree,
    };
  });
}
