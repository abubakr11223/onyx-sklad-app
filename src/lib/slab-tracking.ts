// Тендер ТЗ T-17 (§4.2, гибрид — docs/tz-tender-reja.md §0.1 Q1) — поштучный учёт.
//
// По умолчанию партия ведётся объёмом (ADR-004: плита выделяется по мере
// надобности). Дорогую / нестандартную партию можно вести плита за плитой:
// `Batch.trackSlabs = true`, и КАЖДАЯ физическая плита — своя строка Slab
// (код, размер, место, дефекты, история).
//
// Здесь одна операция на оба входа:
//   • приёмка с «Учёт поштучно» — плиты заводятся сразу после партии
//     (та же транзакция приёмки, §4.2.2 «массовое добавление»);
//   • «Перевести в поштучный учёт» — плиты выделяются из СВОБОДНОГО остатка
//     существующей партии (то, что уже продано/выделено, не трогаем).
//
// Учёт не меняется: выделенная плита в формуле §3 (inventory.computeFreeRemainder)
// вычитается в ЛЮБОМ статусе, поэтому после перевода свободный остаток партии
// ровно 0 плит / ≈0 м², а партия = плиты + продано напрямую. Площадь свободного
// остатка (партии и каждого узора) раскладывается по новым плитам пропорционально
// их размеру — сумма площадей плит = свободным м², остаток не уходит в минус и
// не «висит» м²-хвостом, который можно было бы продать объёмом.
//
// Конкурентность (ADR-007): batch-lock ПЕРВЫМ оператором, все чтения — под ним,
// создание плит + места + флаг + AuditLog(SLABS_TRACK) — одна транзакция.

import type { Prisma } from "@prisma/client";
import type { Locale } from "@/lib/i18n/locale";
import slabsDict from "@/i18n/slabs";
import { lockBatchForUpdate } from "./batch-lock";
import { computeFreeRemainder } from "./inventory";
import {
  allocateFromLocations,
  computePatternFree,
  locationsForPattern,
  patternUnitAreaM2,
  physicalBatchFree,
  type PatternCountersInput,
  type PatternMovementAggregate,
} from "./pattern-stock";
import { slabSizesFromJson, type SlabSize } from "./slab-sizes";
import { thicknessToNumber } from "./dimensions";
import { UNKNOWN_BLOCK } from "./locations";

/** Больше плит за одну операцию не заводим (тендер §5.1 — партии до 10 000 плит). */
export const MAX_TRACKED_SLABS = 10_000;
/** createMany порциями: 13 колонок × 1000 строк < 65 535 параметров Postgres. */
const CREATE_CHUNK = 1000;
const AREA_EPS = 0.001;

export type SlabTrackingErrorCode =
  | "BATCH_NOT_FOUND"
  | "NO_SLAB_COUNT"
  | "VOLUME_HOLDS"
  | "TOO_MANY"
  | "NO_ACTOR"
  | "INVARIANT";

export class SlabTrackingError extends Error {
  constructor(
    public code: SlabTrackingErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SlabTrackingError";
  }
}

// ───────────── Чистый план (без БД) ─────────────

export interface TrackBatchInput {
  slabsTotal: number | null;
  areaTotalM2: number | null;
  slabsAdjusted: number;
  areaAdjustedM2: number;
  slabsSoldDirect: number;
  areaSoldDirectM2: number;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
}

export interface TrackPatternInput extends PatternCountersInput {
  id: string;
  thicknessMm: number | null;
  slabSizes: SlabSize[] | null;
}

export interface TrackLocationInput {
  id: string;
  block: string;
  landmark: string;
  slabsHere: number | null;
  areaHereM2: number | null;
  batchPatternId: string | null;
}

export interface TrackPlanInput {
  batch: TrackBatchInput;
  patterns: readonly TrackPatternInput[];
  /** Все уже выделенные плиты партии (любой статус). */
  slabs: readonly { label: string; areaM2: number | null; batchPatternId: string | null }[];
  /** Бой прямо из партии (originSlabId IS NULL). */
  directPieces: readonly { areaM2: number | null; batchPatternId: string | null }[];
  locations: readonly TrackLocationInput[];
}

export interface PlannedSlab {
  label: string;
  batchPatternId: string | null;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  /** null — партия не ведёт м² (§3: m²-контроль выключен). */
  areaM2: number | null;
  isAreaEstimated: boolean;
  block: string;
  landmark: string;
}

export interface PlannedLocationTake {
  locationId: string;
  slabs: number;
  areaM2: number;
}

export interface TrackPlan {
  slabs: PlannedSlab[];
  takes: PlannedLocationTake[];
  /** Сколько плит по узорам (patternId → n; null — без узора). */
  byPattern: { batchPatternId: string | null; count: number }[];
}

const nominalArea = (l: number | null, w: number | null): number | null =>
  l && w && l > 0 && w > 0 ? (l * w) / 10_000 : null;

const floor3 = (v: number): number => Math.floor(v * 1000 + 1e-6) / 1000;

/**
 * Площади n плит, сумма которых = `total` (усечение до 3 знаков; хвост
 * < 0,001 м² на плиту остаётся свободным — шум, не остаток). Веса — номинальные
 * площади плит (длина × ширина); нет размеров — поровну.
 * `exact` — номинальные площади уже дают total (плиты «как есть», не оценка).
 */
export function distributeArea(
  total: number,
  nominals: readonly (number | null)[],
): { areas: number[]; exact: boolean } {
  const n = nominals.length;
  if (n === 0) return { areas: [], exact: true };
  const t = Math.max(0, total);
  const known = nominals.every((x) => x !== null && x > 0);
  const sumNom = known ? nominals.reduce<number>((s, x) => s + (x ?? 0), 0) : 0;
  if (known && Math.abs(sumNom - t) <= AREA_EPS) {
    return { areas: nominals.map((x) => floor3(x ?? 0)), exact: true };
  }
  const weights = known && sumNom > 0 ? nominals.map((x) => (x ?? 0) / sumNom) : nominals.map(() => 1 / n);
  const areas: number[] = [];
  let used = 0;
  for (let i = 0; i < n; i++) {
    const a = i === n - 1 ? floor3(Math.max(0, t - used)) : floor3(t * weights[i]);
    areas.push(a);
    used += a;
  }
  return { areas, exact: false };
}

function aggregateFor(
  rows: readonly { areaM2: number | null; batchPatternId: string | null }[],
  patternId: string,
): { count: number; areaSum: number; nullCount: number } {
  let count = 0;
  let areaSum = 0;
  let nullCount = 0;
  for (const r of rows) {
    if (r.batchPatternId !== patternId) continue;
    count += 1;
    if (r.areaM2 === null) nullCount += 1;
    else areaSum += r.areaM2;
  }
  return { count, areaSum, nullCount };
}

/** Площадь одной плиты однородной партии (как sales.homogeneousUnitAreaM2). */
function homogeneousUnit(b: TrackBatchInput): number {
  const area = b.areaTotalM2 ?? 0;
  const avg = b.slabsTotal && area > 0 ? area / b.slabsTotal : 0;
  const nominal = nominalArea(b.lengthMm, b.widthMm) ?? 0;
  if (nominal <= 0) return avg;
  if (avg <= 0) return nominal;
  return Math.abs(avg - nominal) > 1e-9 ? avg : nominal;
}

/** Следующие свободные ярлыки «Плита №N» (N от числа плит + 1, без коллизий). */
export function nextSlabLabels(existing: readonly string[], n: number): string[] {
  const taken = new Set(existing);
  const out: string[] = [];
  let k = existing.length + 1;
  while (out.length < n) {
    const label = `Плита №${k}`;
    if (!taken.has(label)) out.push(label);
    k += 1;
  }
  return out;
}

/**
 * План: сколько плит завести, какого размера и где они лежат. Источники — в
 * порядке узоров приёмки, затем «не разнесено по узорам» (или вся однородная
 * партия). Число плит каждого источника — его ФИЗИЧЕСКИ свободные плиты
 * (§2 п.4: проданные «по м²» плиты в счёт не идут), не больше свободного
 * остатка партии.
 */
export function planSlabTracking(input: TrackPlanInput, locale: Locale = "ru"): TrackPlan {
  const t = slabsDict[locale].err;
  const { batch } = input;
  if (batch.slabsTotal === null) {
    throw new SlabTrackingError("NO_SLAB_COUNT", t.noSlabCount);
  }
  const free = computeFreeRemainder(
    batch,
    input.slabs.map((s) => ({ areaM2: s.areaM2 })),
    input.directPieces.map((p) => ({ areaM2: p.areaM2 })),
  );
  const areaTracked = batch.areaTotalM2 !== null;

  interface Source {
    batchPatternId: string | null;
    count: number;
    areaFree: number;
    sizes: { lengthMm: number | null; widthMm: number | null }[];
    thicknessMm: number | null;
    unitArea: number;
    locations: TrackLocationInput[];
  }
  const sources: Source[] = [];

  const patternShort: { areaShortSlabs: number }[] = [];
  let patternSlabs = 0;
  let patternArea = 0;
  for (const p of input.patterns) {
    const s = aggregateFor(input.slabs, p.id);
    const pc = aggregateFor(input.directPieces, p.id);
    const agg: PatternMovementAggregate = {
      slabCount: s.count,
      slabAreaSum: s.areaSum,
      slabNullAreaCount: s.nullCount,
      pieceCount: pc.count,
      pieceAreaSum: pc.areaSum,
      pieceNullAreaCount: pc.nullCount,
    };
    const pf = computePatternFree(p, agg);
    const countFree = p.slabsCount - p.slabsSold - s.count - pc.count;
    patternShort.push({ areaShortSlabs: Math.max(0, countFree - pf.slabsFree) });
    const n = Math.max(0, pf.slabsFree);
    patternSlabs += n;
    patternArea += Math.max(0, pf.areaFreeM2);
    if (n === 0) continue;
    // W11-A — размеры плит узора: ушедшие плиты — первые по списку, свободные — хвост.
    const sizes: Source["sizes"] = [];
    for (let i = 0; i < n; i++) {
      const sz = p.slabSizes ? p.slabSizes[p.slabsCount - n + i] : undefined;
      sizes.push(sz ? { ...sz } : { lengthMm: p.lengthMm, widthMm: p.widthMm });
    }
    const unit = patternUnitAreaM2(p);
    sources.push({
      batchPatternId: p.id,
      count: n,
      areaFree: Math.max(0, pf.areaFreeM2),
      sizes,
      thicknessMm: p.thicknessMm ?? batch.thicknessMm,
      unitArea: unit,
      locations: locationsForPattern(input.locations, p.id),
    });
  }

  // Остаток вне узоров: однородная партия целиком или «не разнесено» смешанной.
  const unit = homogeneousUnit(batch);
  const physical = physicalBatchFree(free, input.patterns.length > 0 ? patternShort : [], unit);
  const batchSlabsFree = Math.max(0, physical.slabsFree ?? 0);
  const looseCount = Math.max(0, batchSlabsFree - patternSlabs);
  const looseArea = areaTracked
    ? Math.max(0, (physical.areaFreeM2 ?? 0) - patternArea)
    : 0;
  if (looseCount > 0) {
    const sizes = Array.from({ length: looseCount }, () => ({
      lengthMm: batch.lengthMm,
      widthMm: batch.widthMm,
    }));
    sources.push({
      batchPatternId: null,
      count: looseCount,
      areaFree: looseArea,
      sizes,
      thicknessMm: batch.thicknessMm,
      unitArea: unit,
      locations:
        input.patterns.length > 0
          ? input.locations.filter((l) => l.batchPatternId === null)
          : [...input.locations],
    });
  }

  // Узоры не могут дать больше, чем свободно у партии (рассинхрон legacy-данных).
  let budget = batchSlabsFree;
  for (const s of sources) {
    if (s.count > budget) {
      s.count = budget;
      s.sizes = s.sizes.slice(0, budget);
    }
    budget -= s.count;
  }
  const total = sources.reduce((acc, s) => acc + s.count, 0);
  if (total > MAX_TRACKED_SLABS) {
    throw new SlabTrackingError("TOO_MANY", t.tooMany(MAX_TRACKED_SLABS));
  }

  const labels = nextSlabLabels(
    input.slabs.map((s) => s.label),
    total,
  );
  // Счётчики мест общие для источников («весь приход» делят узоры и остаток).
  const left = new Map(input.locations.map((l) => [l.id, l.slabsHere]));
  const counted = new Set(input.locations.filter((l) => l.slabsHere !== null).map((l) => l.id));
  const fallback = input.locations[0] ?? null;
  const slabs: PlannedSlab[] = [];
  const takes = new Map<string, PlannedLocationTake>();
  const byPattern: TrackPlan["byPattern"] = [];
  let li = 0;
  for (const s of sources) {
    if (s.count === 0) continue;
    byPattern.push({ batchPatternId: s.batchPatternId, count: s.count });
    const nominals = s.sizes.map((z) => nominalArea(z.lengthMm, z.widthMm) ?? (s.unitArea > 0 ? s.unitArea : null));
    const dist = areaTracked ? distributeArea(s.areaFree, nominals) : null;
    const allocs = allocateFromLocations(
      s.locations.map((l) => ({ ...l, slabsHere: left.get(l.id) ?? l.slabsHere })),
      s.count,
    );
    const places: { id: string | null; block: string; landmark: string }[] = [];
    for (const a of allocs) {
      if (a.locationId) {
        const cur = left.get(a.locationId);
        if (cur !== null && cur !== undefined) left.set(a.locationId, Math.max(0, cur - a.slabs));
      }
      for (let k = 0; k < a.slabs; k++) {
        places.push({
          id: a.locationId,
          block: a.block ?? fallback?.block ?? UNKNOWN_BLOCK,
          landmark: a.block ? (a.landmark ?? "") : (fallback?.landmark ?? ""),
        });
      }
    }
    for (let i = 0; i < s.count; i++) {
      const z = s.sizes[i];
      const area = dist ? dist.areas[i] : null;
      const place = places[i] ?? { id: null, block: fallback?.block ?? UNKNOWN_BLOCK, landmark: fallback?.landmark ?? "" };
      slabs.push({
        label: labels[li++],
        batchPatternId: s.batchPatternId,
        lengthMm: z.lengthMm,
        widthMm: z.widthMm,
        thicknessMm: s.thicknessMm,
        areaM2: area,
        isAreaEstimated: dist ? !dist.exact : true,
        block: place.block,
        landmark: place.landmark,
      });
      // Место «теряет» плиту вместе с её площадью (как takeFromLocationsInTx).
      if (place.id && counted.has(place.id)) {
        const cur = takes.get(place.id) ?? { locationId: place.id, slabs: 0, areaM2: 0 };
        cur.slabs += 1;
        cur.areaM2 += area ?? (s.unitArea > 0 ? s.unitArea : 0);
        takes.set(place.id, cur);
      }
    }
  }

  // Охрана §3: после плана свободный остаток не отрицательный.
  const after = computeFreeRemainder(
    batch,
    [...input.slabs.map((x) => ({ areaM2: x.areaM2 })), ...slabs.map((x) => ({ areaM2: x.areaM2 }))],
    input.directPieces.map((p) => ({ areaM2: p.areaM2 })),
  );
  if (
    (after.slabsFree !== null && after.slabsFree < 0) ||
    (after.areaFreeM2 !== null && after.areaFreeM2 < -AREA_EPS)
  ) {
    throw new SlabTrackingError("INVARIANT", t.invariant);
  }

  return { slabs, takes: [...takes.values()], byPattern };
}

// ───────────── Транзакция ─────────────

const toNum = (d: { toString(): string } | null | undefined): number | null =>
  d == null ? null : Number(d.toString());

export interface TrackSlabsArgs {
  batchId: string;
  actorId: string | null;
  /** Откуда пришёл учёт: приёмка (флаг при вводе) или перевод существующей партии. */
  source: "INTAKE" | "CONVERT";
  locale?: Locale;
}

export interface TrackSlabsResult {
  created: number;
  /** Свободный остаток партии после перевода (должен быть 0 плит). */
  freeAfter: { slabsFree: number | null; areaFreeM2: number | null };
}

type TrackReader = Pick<
  Prisma.TransactionClient,
  "batch" | "reservation" | "sample" | "batchPattern" | "slab" | "piece" | "batchLocation"
>;

/** Всё, что нужно плану, одним набором чтений (в транзакции — под batch-lock). */
async function loadTrackState(reader: TrackReader, batchId: string) {
  const batch = await reader.batch.findUnique({
    where: { id: batchId },
    select: {
      id: true,
      stoneTypeId: true,
      slabsTotal: true,
      areaTotalM2: true,
      slabsAdjusted: true,
      areaAdjustedM2: true,
      slabsSoldDirect: true,
      areaSoldDirectM2: true,
      lengthMm: true,
      widthMm: true,
      thicknessMm: true,
      trackSlabs: true,
    },
  });
  if (!batch) return null;
  // Объёмная бронь / образец держат часть свободного остатка, а не конкретные
  // плиты: перевод «съел» бы их объём. Сначала снять / выдать — потом перевод.
  const [holds, samples, patterns, slabs, pieces, locations] = await Promise.all([
    reader.reservation.count({
      where: { batchId, targetType: "BATCH_VOLUME", status: "ACTIVE" },
    }),
    reader.sample.count({
      where: { batchId, targetType: "BATCH_VOLUME", status: "ACTIVE" },
    }),
    reader.batchPattern.findMany({
      where: { batchId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        slabsCount: true,
        areaM2: true,
        areaManual: true,
        slabsSold: true,
        areaSoldM2: true,
        lengthMm: true,
        widthMm: true,
        thicknessMm: true,
        slabSizes: true,
      },
    }),
    reader.slab.findMany({
      where: { batchId },
      select: { label: true, areaM2: true, batchPatternId: true },
    }),
    reader.piece.findMany({
      where: { batchId, originSlabId: null },
      select: { areaM2: true, batchPatternId: true },
    }),
    reader.batchLocation.findMany({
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
    }),
  ]);
  const input: TrackPlanInput = {
    batch: {
      slabsTotal: batch.slabsTotal,
      areaTotalM2: toNum(batch.areaTotalM2),
      slabsAdjusted: batch.slabsAdjusted,
      areaAdjustedM2: toNum(batch.areaAdjustedM2) ?? 0,
      slabsSoldDirect: batch.slabsSoldDirect,
      areaSoldDirectM2: toNum(batch.areaSoldDirectM2) ?? 0,
      lengthMm: batch.lengthMm,
      widthMm: batch.widthMm,
      thicknessMm: thicknessToNumber(batch.thicknessMm),
    },
    patterns: patterns.map((p) => ({
      id: p.id,
      slabsCount: p.slabsCount,
      areaM2: toNum(p.areaM2) ?? 0,
      areaManual: p.areaManual,
      slabsSold: p.slabsSold,
      areaSoldM2: toNum(p.areaSoldM2) ?? 0,
      lengthMm: p.lengthMm,
      widthMm: p.widthMm,
      thicknessMm: thicknessToNumber(p.thicknessMm),
      slabSizes: slabSizesFromJson(p.slabSizes),
    })),
    slabs: slabs.map((s) => ({
      label: s.label,
      areaM2: toNum(s.areaM2),
      batchPatternId: s.batchPatternId,
    })),
    directPieces: pieces.map((p) => ({ areaM2: toNum(p.areaM2), batchPatternId: p.batchPatternId })),
    locations: locations.map((l) => ({ ...l, areaHereM2: toNum(l.areaHereM2) })),
  };
  return { batch, holds: holds + samples, input };
}

export interface TrackPreview {
  trackSlabs: boolean;
  /** Сколько плит заведёт перевод сейчас (0 — нечего). */
  count: number;
  /** Почему перевести нельзя (текст для экрана) — null, если можно. */
  blocked: string | null;
}

/** Предпросмотр перевода (только чтение, без замка) — для кнопки на экране. */
export async function previewSlabTracking(
  reader: TrackReader,
  batchId: string,
  locale: Locale = "ru",
): Promise<TrackPreview | null> {
  const st = await loadTrackState(reader, batchId);
  if (!st) return null;
  const t = slabsDict[locale].err;
  if (st.holds > 0) return { trackSlabs: st.batch.trackSlabs, count: 0, blocked: t.volumeHolds };
  try {
    const plan = planSlabTracking(st.input, locale);
    return { trackSlabs: st.batch.trackSlabs, count: plan.slabs.length, blocked: null };
  } catch (e) {
    if (e instanceof SlabTrackingError) {
      return { trackSlabs: st.batch.trackSlabs, count: 0, blocked: e.message };
    }
    throw e;
  }
}

/**
 * Перевод партии в поштучный учёт ВНУТРИ транзакции вызывающего: batch-lock →
 * чтение под замком → план → плиты (createMany порциями) → места → флаг →
 * AuditLog(SLABS_TRACK). Повторный вызов на уже поштучной партии заводит только
 * то, что появилось в свободном остатке (например, владелец увеличил партию).
 */
export async function trackBatchSlabsInTx(
  tx: Prisma.TransactionClient,
  args: TrackSlabsArgs,
): Promise<TrackSlabsResult> {
  const locale = args.locale ?? "ru";
  const t = slabsDict[locale].err;
  await lockBatchForUpdate(tx, args.batchId);

  const st = await loadTrackState(tx, args.batchId);
  if (!st) throw new SlabTrackingError("BATCH_NOT_FOUND", t.batchNotFound);
  const actorId = args.actorId;
  if (!actorId) throw new SlabTrackingError("NO_ACTOR", t.noActor);
  if (st.holds > 0) throw new SlabTrackingError("VOLUME_HOLDS", t.volumeHolds);
  const { batch, input } = st;
  const batchInput = input.batch;
  const locations = input.locations;
  const plan = planSlabTracking(input, locale);

  for (let i = 0; i < plan.slabs.length; i += CREATE_CHUNK) {
    await tx.slab.createMany({
      data: plan.slabs.slice(i, i + CREATE_CHUNK).map((s) => ({
        batchId: args.batchId,
        stoneTypeId: batch.stoneTypeId,
        label: s.label,
        batchPatternId: s.batchPatternId,
        lengthMm: s.lengthMm,
        widthMm: s.widthMm,
        thicknessMm: s.thicknessMm === null ? null : s.thicknessMm.toFixed(1),
        areaM2: s.areaM2 === null ? null : s.areaM2.toFixed(3),
        isAreaEstimated: s.isAreaEstimated,
        block: s.block,
        landmark: s.landmark,
        needsCheck: false,
        separatedById: actorId,
      })),
    });
  }

  // Места: плиты ушли из «массы» партии — счётчики мест уменьшаются (как при
  // выделении одной плиты, slab-separation.ts).
  const locById = new Map(locations.map((l) => [l.id, l]));
  for (const take of plan.takes) {
    const loc = locById.get(take.locationId);
    if (!loc || loc.slabsHere === null) continue;
    const area = loc.areaHereM2;
    await tx.batchLocation.update({
      where: { id: take.locationId },
      data: {
        slabsHere: Math.max(0, loc.slabsHere - take.slabs),
        ...(area !== null ? { areaHereM2: Math.max(0, area - take.areaM2).toFixed(3) } : {}),
      },
    });
  }

  if (!batch.trackSlabs) {
    await tx.batch.update({ where: { id: args.batchId }, data: { trackSlabs: true } });
  }

  const freeAfter = computeFreeRemainder(
    batchInput,
    [...input.slabs, ...plan.slabs].map((s) => ({ areaM2: s.areaM2 })),
    input.directPieces.map((p) => ({ areaM2: p.areaM2 })),
  );

  await tx.auditLog.create({
    data: {
      userId: actorId,
      action: "SLABS_TRACK",
      entityType: "Batch",
      entityId: args.batchId,
      payload: {
        source: args.source,
        created: plan.slabs.length,
        wasTracked: batch.trackSlabs,
        byPattern: plan.byPattern,
        labels:
          plan.slabs.length > 0
            ? [plan.slabs[0].label, plan.slabs[plan.slabs.length - 1].label]
            : [],
        freeAfter: {
          slabs: freeAfter.slabsFree,
          areaM2: freeAfter.areaFreeM2 === null ? null : Math.round(freeAfter.areaFreeM2 * 1000) / 1000,
        },
      },
    },
  });

  return { created: plan.slabs.length, freeAfter };
}
