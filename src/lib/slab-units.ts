// Тендер ТЗ T-17 — операции над отдельной плитой / куском поштучного учёта:
//   • дефекты (SlabDefect: вид, заметка, фото) — список, добавить, удалить;
//   • «Списать» (→ WRITTEN_OFF) с причиной;
//   • массовая правка плит поштучной партии (размер, толщина, место).
//
// Списание и правка размера трогают вход формулы §3 (статус / площадь плиты)
// → batch-lock (ADR-007) первым оператором после чтения неизменяемого batchId,
// смена статуса — условным updateMany (where status = ожидаемый), как продажа:
// двое одновременно — второй получает «уже изменено», а не двойную запись.
// Списанная плита остаётся выделенной (§3 вычитает плиту в ЛЮБОМ статусе) —
// партия её не «получает обратно»; в наличии/поиске её нет (там только
// AVAILABLE), в истории — есть.

import type { DefectKind, Prisma, UnitStatus } from "@prisma/client";
import type { Locale } from "@/lib/i18n/locale";
import slabsDict from "@/i18n/slabs";
import { lockBatchForUpdate } from "./batch-lock";
import { parseThicknessCm, thicknessToNumber } from "./dimensions";
import { buildMovePayload } from "./locations";

export type UnitKind = "SLAB" | "PIECE";

export const DEFECT_KINDS: readonly DefectKind[] = [
  "CRACK",
  "CHIP",
  "STAIN",
  "HOLE",
  "VEIN",
  "OTHER",
];

export const MAX_DEFECT_NOTE = 300;
export const MAX_WRITE_OFF_REASON = 300;
/** Статусы, из которых можно списать: камень на складе и ничей. */
export const WRITE_OFF_FROM: readonly UnitStatus[] = ["AVAILABLE", "RETURNED"];
/** Статусы плиты, у которой можно править размер/место (на складе). */
export const EDITABLE_STATUSES: readonly UnitStatus[] = ["AVAILABLE", "RESERVED", "RETURNED"];

export class SlabUnitError extends Error {
  constructor(
    public code:
      | "NOT_FOUND"
      | "BAD_KIND"
      | "NOTE_TOO_LONG"
      | "REASON_REQUIRED"
      | "REASON_TOO_LONG"
      | "NOT_WRITABLE_OFF"
      | "CONFLICT"
      | "NOT_TRACKED",
    message: string,
  ) {
    super(message);
    this.name = "SlabUnitError";
  }
}

export function isDefectKind(v: unknown): v is DefectKind {
  return typeof v === "string" && (DEFECT_KINDS as readonly string[]).includes(v);
}

export function parseUnitKind(v: unknown): UnitKind | null {
  return v === "SLAB" || v === "PIECE" ? v : null;
}

// ───────────── Дефекты ─────────────

export interface AddDefectInput {
  kind: UnitKind;
  unitId: string;
  defectKind: string;
  note: string;
  photoUrl: string | null;
  actorId: string;
  locale?: Locale;
}

/** Проверка ввода дефекта (чисто). Возвращает текст ошибки или null. */
export function validateDefect(
  input: Pick<AddDefectInput, "defectKind" | "note">,
  locale: Locale = "ru",
): string | null {
  const t = slabsDict[locale].err;
  if (!isDefectKind(input.defectKind)) return t.defectKind;
  if (input.note.trim().length > MAX_DEFECT_NOTE) return t.noteTooLong(MAX_DEFECT_NOTE);
  return null;
}

async function unitOf(
  tx: Prisma.TransactionClient,
  kind: UnitKind,
  id: string,
): Promise<{ id: string; batchId: string | null; status: UnitStatus; code: string; label: string } | null> {
  if (kind === "SLAB") {
    const s = await tx.slab.findUnique({
      where: { id },
      select: { id: true, batchId: true, status: true, code: true, label: true },
    });
    return s;
  }
  const p = await tx.piece.findUnique({
    where: { id },
    select: { id: true, batchId: true, status: true, code: true, kind: true },
  });
  return p ? { id: p.id, batchId: p.batchId, status: p.status, code: p.code, label: p.kind } : null;
}

/** Добавить дефект плите / куску + AuditLog(DEFECT_ADD) одной транзакцией. */
export async function addDefectInTx(
  tx: Prisma.TransactionClient,
  input: AddDefectInput,
): Promise<string> {
  const locale = input.locale ?? "ru";
  const t = slabsDict[locale].err;
  const bad = validateDefect(input, locale);
  if (bad) throw new SlabUnitError(isDefectKind(input.defectKind) ? "NOTE_TOO_LONG" : "BAD_KIND", bad);
  const unit = await unitOf(tx, input.kind, input.unitId);
  if (!unit) throw new SlabUnitError("NOT_FOUND", t.unitNotFound);
  const note = input.note.trim() || null;
  const defect = await tx.slabDefect.create({
    data: {
      ...(input.kind === "SLAB" ? { slabId: unit.id } : { pieceId: unit.id }),
      kind: input.defectKind as DefectKind,
      note,
      photoUrl: input.photoUrl,
      createdById: input.actorId,
    },
    select: { id: true },
  });
  await tx.auditLog.create({
    data: {
      userId: input.actorId,
      action: "DEFECT_ADD",
      entityType: input.kind === "SLAB" ? "Slab" : "Piece",
      entityId: unit.id,
      payload: {
        op: "add",
        defectId: defect.id,
        defectKind: input.defectKind,
        note,
        hasPhoto: input.photoUrl !== null,
        code: unit.code,
        batchId: unit.batchId,
      },
    },
  });
  return defect.id;
}

/** Удалить дефект (ошибочно отмечен / устранён) + запись в историю. */
export async function removeDefectInTx(
  tx: Prisma.TransactionClient,
  args: { defectId: string; actorId: string; locale?: Locale },
): Promise<void> {
  const t = slabsDict[args.locale ?? "ru"].err;
  const d = await tx.slabDefect.findUnique({
    where: { id: args.defectId },
    select: { id: true, slabId: true, pieceId: true, kind: true, note: true },
  });
  if (!d) throw new SlabUnitError("NOT_FOUND", t.defectNotFound);
  const del = await tx.slabDefect.deleteMany({ where: { id: d.id } });
  if (del.count === 0) throw new SlabUnitError("NOT_FOUND", t.defectNotFound);
  await tx.auditLog.create({
    data: {
      userId: args.actorId,
      action: "DEFECT_ADD",
      entityType: d.slabId ? "Slab" : "Piece",
      entityId: (d.slabId ?? d.pieceId) as string,
      payload: { op: "remove", defectId: d.id, defectKind: d.kind, note: d.note },
    },
  });
}

// ───────────── Списание ─────────────

export interface WriteOffInput {
  kind: UnitKind;
  unitId: string;
  reason: string;
  actorId: string;
  locale?: Locale;
}

/** Проверка причины (чисто): обязательна, не длиннее MAX. */
export function validateWriteOffReason(reason: string, locale: Locale = "ru"): string | null {
  const t = slabsDict[locale].err;
  const r = reason.trim();
  if (!r) return t.reasonRequired;
  if (r.length > MAX_WRITE_OFF_REASON) return t.reasonTooLong(MAX_WRITE_OFF_REASON);
  return null;
}

/**
 * «Списать»: AVAILABLE/RETURNED → WRITTEN_OFF под batch-lock, условным
 * updateMany. Возвращает прежний статус.
 */
export async function writeOffUnitInTx(
  tx: Prisma.TransactionClient,
  input: WriteOffInput,
): Promise<UnitStatus> {
  const locale = input.locale ?? "ru";
  const t = slabsDict[locale].err;
  const bad = validateWriteOffReason(input.reason, locale);
  if (bad) {
    throw new SlabUnitError(input.reason.trim() ? "REASON_TOO_LONG" : "REASON_REQUIRED", bad);
  }
  // batchId у единицы не меняется — читаем его, берём замок, затем статус заново.
  const first = await unitOf(tx, input.kind, input.unitId);
  if (!first) throw new SlabUnitError("NOT_FOUND", t.unitNotFound);
  if (first.batchId) await lockBatchForUpdate(tx, first.batchId);
  const unit = await unitOf(tx, input.kind, input.unitId);
  if (!unit) throw new SlabUnitError("NOT_FOUND", t.unitNotFound);
  if (!WRITE_OFF_FROM.includes(unit.status)) {
    throw new SlabUnitError("NOT_WRITABLE_OFF", t.notWritableOff(slabsDict[locale].status[unit.status]));
  }
  const where = { id: unit.id, status: unit.status };
  const data = { status: "WRITTEN_OFF" as const };
  const res =
    input.kind === "SLAB"
      ? await tx.slab.updateMany({ where, data })
      : await tx.piece.updateMany({ where, data });
  if (res.count !== 1) throw new SlabUnitError("CONFLICT", t.conflict);
  await tx.auditLog.create({
    data: {
      userId: input.actorId,
      action: "WRITE_OFF",
      entityType: input.kind === "SLAB" ? "Slab" : "Piece",
      entityId: unit.id,
      payload: {
        from: unit.status,
        to: "WRITTEN_OFF",
        reason: input.reason.trim(),
        code: unit.code,
        batchId: unit.batchId,
        ...(input.kind === "SLAB" ? { slabId: unit.id } : { pieceId: unit.id }),
      },
    },
  });
  return unit.status;
}

// ───────────── Массовая правка плит поштучной партии ─────────────

export interface SlabEditRowRaw {
  slabId: string;
  lengthMm: string;
  widthMm: string;
  thicknessMm: string;
  block: string;
  landmark: string;
}

export interface SlabEditRow {
  slabId: string;
  lengthMm: number;
  widthMm: number;
  /** null — толщина не указана. */
  thicknessMm: number | null;
  block: string;
  landmark: string;
}

const INT_RE = /^\d+$/;
const MAX_CM = 2000;

/**
 * Разбор строк таблицы (чисто). Ошибки — по ключу `row-{i}-{поле}`, чтобы
 * встать под своим полем (форма не теряет введённое).
 */
export function parseSlabEditRows(
  rows: readonly SlabEditRowRaw[],
  locale: Locale = "ru",
): { ok: true; rows: SlabEditRow[] } | { ok: false; errors: Record<string, string> } {
  const t = slabsDict[locale].err;
  const errors: Record<string, string> = {};
  const out: SlabEditRow[] = [];
  rows.forEach((r, i) => {
    const len = r.lengthMm.trim();
    const wid = r.widthMm.trim();
    const l = INT_RE.test(len) ? Number(len) : NaN;
    const w = INT_RE.test(wid) ? Number(wid) : NaN;
    if (!(l > 0 && l <= MAX_CM)) errors[`row-${i}-length`] = t.sizeCm;
    if (!(w > 0 && w <= MAX_CM)) errors[`row-${i}-width`] = t.sizeCm;
    const th = r.thicknessMm.trim() === "" ? null : parseThicknessCm(r.thicknessMm);
    if (th === undefined) errors[`row-${i}-thickness`] = t.thickness;
    const block = r.block.trim().toUpperCase();
    if (!block) errors[`row-${i}-block`] = t.blockRequired;
    if (block.length > 20) errors[`row-${i}-block`] = t.blockRequired;
    const landmark = r.landmark.trim();
    if (landmark.length > 40) errors[`row-${i}-landmark`] = t.landmarkTooLong;
    out.push({
      slabId: r.slabId,
      lengthMm: l,
      widthMm: w,
      thicknessMm: th ?? null,
      block,
      landmark,
    });
  });
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, rows: out };
}

export interface SlabEditResult {
  changed: number;
  /** Δ площади партии (сумма по плитам), м². */
  areaDeltaM2: number;
}

const floor3 = (v: number): number => Math.round(v * 1000) / 1000;
const toNum = (d: { toString(): string } | null | undefined): number | null =>
  d == null ? null : Number(d.toString());

/**
 * Правка плит поштучной партии. Новый размер = обмер: площадь плиты = длина ×
 * ширина (не оценка). Поштучная партия — это её плиты, поэтому итог партии
 * (и узора плиты) сдвигается на ту же Δ площади: свободный остаток §3 не
 * меняется (остаётся ≈0), Σ узоров = итогу партии (batch-edit) — тоже.
 * Каждая изменённая плита — своя запись в истории (ADJUSTMENT / MOVE).
 */
export async function updateTrackedSlabsInTx(
  tx: Prisma.TransactionClient,
  args: { batchId: string; rows: readonly SlabEditRow[]; actorId: string | null; locale?: Locale },
): Promise<SlabEditResult> {
  const locale = args.locale ?? "ru";
  const t = slabsDict[locale].err;
  await lockBatchForUpdate(tx, args.batchId);
  const batch = await tx.batch.findUnique({
    where: { id: args.batchId },
    select: { id: true, trackSlabs: true, areaTotalM2: true, slabsTotal: true },
  });
  if (!batch) throw new SlabUnitError("NOT_FOUND", t.batchNotFound);
  if (!batch.trackSlabs) throw new SlabUnitError("NOT_TRACKED", t.notTracked);
  const ids = args.rows.map((r) => r.slabId);
  const slabs = await tx.slab.findMany({
    where: { id: { in: ids }, batchId: args.batchId },
    select: {
      id: true,
      label: true,
      status: true,
      lengthMm: true,
      widthMm: true,
      thicknessMm: true,
      areaM2: true,
      block: true,
      landmark: true,
      batchPatternId: true,
    },
  });
  const byId = new Map(slabs.map((s) => [s.id, s]));
  const areaTotal = toNum(batch.areaTotalM2);
  const avg = areaTotal !== null && batch.slabsTotal ? areaTotal / batch.slabsTotal : null;
  let changed = 0;
  let areaDelta = 0;
  const patternDelta = new Map<string, number>();

  for (const row of args.rows) {
    const s = byId.get(row.slabId);
    if (!s) throw new SlabUnitError("NOT_FOUND", t.unitNotFound);
    const oldTh = thicknessToNumber(s.thicknessMm);
    const sizeChanged = s.lengthMm !== row.lengthMm || s.widthMm !== row.widthMm;
    const thChanged = (oldTh ?? null) !== (row.thicknessMm ?? null);
    const placeChanged = s.block !== row.block || s.landmark !== row.landmark;
    if (!sizeChanged && !thChanged && !placeChanged) continue;
    if (!EDITABLE_STATUSES.includes(s.status)) {
      throw new SlabUnitError("CONFLICT", t.notEditable(s.label, slabsDict[locale].status[s.status]));
    }
    const oldArea = toNum(s.areaM2);
    const newArea =
      areaTotal !== null && sizeChanged ? floor3((row.lengthMm * row.widthMm) / 10_000) : oldArea;
    const res = await tx.slab.updateMany({
      where: { id: s.id, status: s.status },
      data: {
        lengthMm: row.lengthMm,
        widthMm: row.widthMm,
        thicknessMm: row.thicknessMm === null ? null : row.thicknessMm.toFixed(1),
        block: row.block,
        landmark: row.landmark,
        ...(sizeChanged && newArea !== null
          ? { areaM2: newArea.toFixed(3), isAreaEstimated: false }
          : {}),
      },
    });
    if (res.count !== 1) throw new SlabUnitError("CONFLICT", t.conflict);
    changed += 1;
    let d = 0;
    if (sizeChanged && newArea !== null) {
      d = newArea - (oldArea ?? avg ?? 0);
      areaDelta += d;
      if (s.batchPatternId) patternDelta.set(s.batchPatternId, (patternDelta.get(s.batchPatternId) ?? 0) + d);
    }
    const changes: { field: string; old: unknown; new: unknown }[] = [];
    if (s.lengthMm !== row.lengthMm) changes.push({ field: "lengthMm", old: s.lengthMm, new: row.lengthMm });
    if (s.widthMm !== row.widthMm) changes.push({ field: "widthMm", old: s.widthMm, new: row.widthMm });
    if (thChanged) changes.push({ field: "thicknessMm", old: oldTh, new: row.thicknessMm });
    if (sizeChanged && newArea !== null) changes.push({ field: "areaM2", old: oldArea, new: newArea });
    const onlyPlace = !sizeChanged && !thChanged;
    await tx.auditLog.create({
      data: {
        userId: args.actorId,
        action: onlyPlace ? "MOVE" : "ADJUSTMENT",
        entityType: "Slab",
        entityId: s.id,
        payload: onlyPlace
          ? ({
              ...buildMovePayload(
                { block: s.block, landmark: s.landmark, note: null },
                { block: row.block, landmark: row.landmark, note: null },
              ),
              batchId: args.batchId,
            } as Prisma.InputJsonValue)
          : ({
              kind: "SLAB_EDIT",
              batchId: args.batchId,
              changes: [
                ...changes,
                ...(placeChanged
                  ? [
                      { field: "block", old: s.block, new: row.block },
                      { field: "landmark", old: s.landmark, new: row.landmark },
                    ]
                  : []),
              ],
              ...(d !== 0 ? { deltaAreaM2: floor3(d) } : {}),
            } as Prisma.InputJsonValue),
      },
    });
  }

  // Итог партии / узора следует за обмером плит (свободный остаток не меняется).
  if (areaTotal !== null && Math.abs(areaDelta) > 1e-9) {
    await tx.batch.update({
      where: { id: args.batchId },
      data: { areaTotalM2: Math.max(0, areaTotal + areaDelta).toFixed(3) },
    });
    for (const [pid, d] of patternDelta) {
      const p = await tx.batchPattern.findUnique({ where: { id: pid }, select: { areaM2: true } });
      if (!p) continue;
      await tx.batchPattern.update({
        where: { id: pid },
        data: { areaM2: Math.max(0, (toNum(p.areaM2) ?? 0) + d).toFixed(3) },
      });
    }
  }
  return { changed, areaDeltaM2: floor3(areaDelta) };
}
