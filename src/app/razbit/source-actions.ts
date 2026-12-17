"use server";

// «Разбить камень»: данные ВЫБРАННОЙ плиты / партии для формы (карточка,
// толщина куска, узоры партии). Сам выбор — единый выбор камня
// (/api/stone-picker), поэтому страница больше не грузит списки целиком.
// Гейт тот же, что у страницы: canManageWarehouse.
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { formatTashkentDate } from "@/lib/datetime";
import { formatArea2, thicknessToNumber } from "@/lib/dimensions";
import {
  EMPTY_AGGREGATE,
  freeRemainderFromAggregate,
  getBatchRemainders,
} from "@/lib/batch-remainders";
import {
  formatLocationsShort,
  formatSourceLine,
  loadPatternStock,
  patternsOfBatch,
} from "@/lib/pattern-stock";
import razbit from "@/i18n/razbit";
import common from "@/i18n/common";
import type { BatchOption, BreakInitial, SlabOption } from "./BreakForm";
import { loadPickerType, resolvePickerUnit } from "@/lib/stone-picker";

export async function loadBreakSlab(id: string): Promise<SlabOption | null> {
  if (!(await getCapabilities()).canManageWarehouse) return null;
  if (typeof id !== "string" || !id) return null;
  const s = await db.slab.findFirst({
    where: { id, status: { in: ["AVAILABLE", "RESERVED"] } },
    select: {
      id: true,
      label: true,
      status: true,
      block: true,
      landmark: true,
      lengthMm: true,
      widthMm: true,
      thicknessMm: true,
      areaM2: true,
      stoneType: { select: { name: true } },
      photos: { select: { id: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!s) return null;
  return {
    id: s.id,
    label: s.label,
    stoneName: s.stoneType.name,
    reserved: s.status === "RESERVED",
    block: s.block,
    landmark: s.landmark,
    lengthMm: s.lengthMm,
    widthMm: s.widthMm,
    thicknessMm: thicknessToNumber(s.thicknessMm),
    areaM2: s.areaM2 != null ? Number(s.areaM2) : null,
    photoId: s.photos[0]?.id ?? null,
  };
}

export async function loadBreakBatch(id: string): Promise<BatchOption | null> {
  if (!(await getCapabilities()).canManageWarehouse) return null;
  if (typeof id !== "string" || !id) return null;
  const locale = await getLocale();
  const m = razbit[locale];
  const b = await db.batch.findUnique({
    where: { id },
    select: {
      id: true,
      arrivedAt: true,
      slabsTotal: true,
      areaTotalM2: true,
      slabsAdjusted: true,
      areaAdjustedM2: true,
      slabsSoldDirect: true,
      areaSoldDirectM2: true,
      thicknessMm: true,
      stoneType: { select: { name: true } },
      // Правка 42 — одно место у партии → кусок по умолчанию туда же.
      locations: { select: { block: true, landmark: true } },
    },
  });
  if (!b) return null;
  const places = new Set(b.locations.map((l) => `${l.block}\u0000${l.landmark}`));
  const place = places.size === 1 ? b.locations[0]! : null;
  // ТЗ №19 B3 — СВОБОДНЫЙ остаток (не принятый) и узоры партии с их
  // «свободно» из единого расчёта.
  const [remainders, patternStock] = await Promise.all([
    getBatchRemainders(db, [b.id]),
    loadPatternStock(db, [b.id]),
  ]);
  const free = freeRemainderFromAggregate(
    {
      slabsTotal: b.slabsTotal,
      areaTotalM2: b.areaTotalM2 === null ? null : Number(b.areaTotalM2),
      slabsAdjusted: b.slabsAdjusted,
      areaAdjustedM2: Number(b.areaAdjustedM2),
      slabsSoldDirect: b.slabsSoldDirect,
      areaSoldDirectM2: Number(b.areaSoldDirectM2),
    },
    remainders.get(b.id) ?? EMPTY_AGGREGATE,
  );
  return {
    id: b.id,
    stoneName: b.stoneType.name,
    arrived: formatTashkentDate(b.arrivedAt),
    qty: m.freeQty(
      [
        free.slabsFree !== null && m.slabs(Math.max(0, free.slabsFree)),
        free.areaFreeM2 !== null && `${formatArea2(Math.max(0, free.areaFreeM2))} ${common[locale].m2}`,
      ]
        .filter(Boolean)
        .join(" / "),
    ),
    thicknessMm: thicknessToNumber(b.thicknessMm),
    location: place ? { block: place.block, landmark: place.landmark } : null,
    patterns: patternsOfBatch(patternStock, b.id).map((ps) => ({
      id: ps.id,
      label: formatSourceLine({
        description: ps.description,
        lengthMm: ps.lengthMm,
        widthMm: ps.widthMm,
        thicknessMm: ps.thicknessMm,
        slabsFree: ps.slabsFree,
        areaFreeM2: ps.areaFreeM2,
        locationText: formatLocationsShort(ps.locations, locale),
        locale,
      }),
      thicknessMm: ps.thicknessMm,
      hasFree: ps.slabsFree > 0,
    })),
  };
}

/**
 * Предвыбор источника из ссылки с карточки камня: /razbit?slab=<id> или
 * /razbit?batch=<id>[&pattern=<id>]. Единица проверяется ТЕМИ ЖЕ правилами,
 * что и в выборе камня (контексты breakSlab / breakBatch: статус, архив вида),
 * и только для роли со складом. Не выбираемо → null (форма открывается пустой).
 */
export async function resolveBreakPreselect(args: {
  slab?: string;
  batch?: string;
  pattern?: string;
}): Promise<BreakInitial | null> {
  if (!(await getCapabilities()).canManageWarehouse) return null;
  const locale = await getLocale();
  const slab = (args.slab ?? "").trim().slice(0, 64);
  const batch = (args.batch ?? "").trim().slice(0, 64);
  const context = slab ? ("breakSlab" as const) : ("breakBatch" as const);
  const id = slab || batch;
  if (!id) return null;
  const unit = await resolvePickerUnit(db, { context, value: id, locale });
  if (!unit) return null;
  const type = await loadPickerType(db, { context, stoneTypeId: unit.stoneTypeId, locale });
  if (!type) return null;
  if (slab) {
    return { mode: "slab", pick: { type, unit }, info: await loadBreakSlab(unit.id) };
  }
  const info = await loadBreakBatch(unit.id);
  const wanted = (args.pattern ?? "").trim();
  const pat = info?.patterns?.find((p) => p.id === wanted && p.hasFree);
  return { mode: "direct", pick: { type, unit }, info, patternId: pat?.id ?? "" };
}
