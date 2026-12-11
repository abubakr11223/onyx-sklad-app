// Тендер ТЗ T-18/T-19 — какая единица открыта на /razbit/forma и /razbit/rez
// (?slab=<id> или ?piece=<id>) и её данные для чертежа. Только чтение.

import { db } from "@/lib/db";
import { cutPolygonForUnit } from "@/lib/razbit-shape-plan";
import type { UnitRef } from "@/lib/razbit-shape";
import type { Pt } from "@/lib/geometry";
import type { UnitStatus } from "@prisma/client";
import { normalizeStoneCode } from "@/lib/stone-code";

type SP = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? "").trim();

/** ?slab= / ?piece= → ссылка на единицу (id — только безопасные символы). */
export function parseUnitRef(sp: SP): UnitRef | null {
  const slab = one(sp.slab);
  const piece = one(sp.piece);
  const ok = (s: string) => /^[A-Za-z0-9_-]{1,64}$/.test(s);
  if (slab && ok(slab)) return { type: "SLAB", id: slab };
  if (piece && ok(piece)) return { type: "PIECE", id: piece };
  return null;
}

/** То же из полей формы (unitType + unitId). */
export function unitRefFromForm(type: string, id: string): UnitRef | null {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  if (type === "SLAB" || type === "PIECE") return { type, id };
  return null;
}

export function unitQuery(ref: UnitRef): string {
  return ref.type === "SLAB" ? `slab=${encodeURIComponent(ref.id)}` : `piece=${encodeURIComponent(ref.id)}`;
}

export interface UnitForShape {
  ref: UnitRef;
  code: string;
  /** «Плита №2» или null для куска. */
  label: string | null;
  pieceKind: "BROKEN" | "OFFCUT" | null;
  stoneName: string;
  status: UnitStatus;
  needsCheck: boolean;
  shape: unknown;
  length: number | null;
  width: number | null;
  thicknessCm: number | null;
  block: string;
  landmark: string;
  /** Контур для разреза (null — у куска стороны без углов). */
  polygon: Pt[] | null;
}

export async function loadUnitForShape(ref: UnitRef): Promise<UnitForShape | null> {
  if (ref.type === "SLAB") {
    const s = await db.slab.findUnique({
      where: { id: ref.id },
      select: {
        code: true,
        label: true,
        status: true,
        needsCheck: true,
        shape: true,
        lengthMm: true,
        widthMm: true,
        thicknessMm: true,
        block: true,
        landmark: true,
        stoneType: { select: { name: true } },
      },
    });
    if (!s) return null;
    return {
      ref,
      code: s.code,
      label: s.label,
      pieceKind: null,
      stoneName: s.stoneType.name,
      status: s.status,
      needsCheck: s.needsCheck,
      shape: s.shape,
      length: s.lengthMm,
      width: s.widthMm,
      thicknessCm: s.thicknessMm === null ? null : Number(s.thicknessMm),
      block: s.block,
      landmark: s.landmark,
      polygon: cutPolygonForUnit({ shape: s.shape, length: s.lengthMm, width: s.widthMm }),
    };
  }
  const p = await db.piece.findUnique({
    where: { id: ref.id },
    select: {
      code: true,
      kind: true,
      status: true,
      needsCheck: true,
      shape: true,
      sidesMm: true,
      boundingLengthMm: true,
      boundingWidthMm: true,
      thicknessMm: true,
      block: true,
      landmark: true,
      stoneType: { select: { name: true } },
    },
  });
  if (!p) return null;
  return {
    ref,
    code: p.code,
    label: null,
    pieceKind: p.kind,
    stoneName: p.stoneType.name,
    status: p.status,
    needsCheck: p.needsCheck,
    shape: p.shape,
    length: p.boundingLengthMm,
    width: p.boundingWidthMm,
    thicknessCm: p.thicknessMm === null ? null : Number(p.thicknessMm),
    block: p.block,
    landmark: p.landmark,
    polygon: cutPolygonForUnit({
      shape: p.shape,
      length: p.boundingLengthMm,
      width: p.boundingWidthMm,
      sidesMm: p.sidesMm,
    }),
  };
}

/** ?code= (код с этикетки, ссылка /k/…) → плита или кусок; иначе null. */
export async function unitRefByCode(raw: string): Promise<UnitRef | null> {
  const code = normalizeStoneCode(raw);
  if (!code) return null;
  const [slab, piece] = await Promise.all([
    db.slab.findUnique({ where: { code }, select: { id: true } }),
    db.piece.findUnique({ where: { code }, select: { id: true } }),
  ]);
  if (slab) return { type: "SLAB", id: slab.id };
  if (piece) return { type: "PIECE", id: piece.id };
  return null;
}

/** Сырой ?code= (для повторного показа в поле). */
export function codeParam(sp: SP): string {
  return one(sp.code).slice(0, 80);
}
