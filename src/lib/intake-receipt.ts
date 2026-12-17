// W7-A2 — idempotent intake (MutationReceipt).
// Prevents double Batch on double-submit / flaky retry / online auto-resubmit.
// Pattern: ConsumedMagicLinkToken (unique id + P2002) — here P2002 = replay of
// a successful intake, not auth deny.
//
// Pure helpers + transactional create are unit-tested with a fake tx (no DB).

import { resolveSupplierChoice, type SupplierChoice } from "./suppliers";
import specsDict from "@/i18n/specs";
import type { Locale } from "@/lib/i18n/locale";
import priemka from "@/i18n/priemka";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { ValidIntake } from "@/lib/validators/intake";
import { planIntakeStorage } from "@/lib/intake-separate";
import { separateSlabInTx } from "@/lib/slab-separation";
import { trackBatchSlabsInTx } from "@/lib/slab-tracking";

/** Interactive transaction client (omit connection helpers). */
export type IntakeReceiptTx = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends"
>;

export const INTAKE_MUTATION_KIND = "INTAKE";
export const INTAKE_ENTITY_TYPE = "Batch";

/** UUID v4 (case-insensitive). Rejects empty / garbage so server never treats junk as a key. */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseMutationId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (!UUID_RE.test(t)) return null;
  return t.toLowerCase();
}

export interface IntakeReceiptResultJson {
  stoneName: string;
  patternIds: string[];
  /** ТЗ №19 A4 — локация каждого узора (выровнено с patternIds). */
  patternLocationIds?: (string | null)[];
  /** G3 — id отдельных плит (выровнено с data.separateSlabs). */
  separateSlabIds?: string[];
  /** T-17 — партия заведена поштучно: сколько плит создано. */
  trackedSlabs?: number;
}

export interface IntakeCreateSummary {
  stoneName: string;
  batchId: string;
  patternIds: string[];
  /**
   * ТЗ №19 A4 — id строки BatchLocation, где лежит каждый узор (выровнено с
   * patternIds; null = место узора неизвестно). Уходит в фотозапрос узора,
   * чтобы складчик знал «блок · ориентир», а не «локация не указана».
   */
  patternLocationIds: (string | null)[];
  /**
   * G3 — id выделенных отдельных плит (выровнено с data.separateSlabs и полем
   * sepPhoto формы). Пусто — отдельных плит нет.
   */
  separateSlabIds: string[];
  /** Вид камня партии (фото отдельной плиты). null — replay. */
  stoneTypeId: string | null;
  /** true → domain write was skipped; returned existing batch from receipt. */
  replay: boolean;
  /** T-17 — «Учёт поштучно»: сколько плит заведено (null — партия объёмом). */
  trackedSlabs: number | null;
}

/**
 * Thrown inside $transaction when this tx created a Batch but lost the race
 * on MutationReceipt INSERT (P2002). The transaction MUST roll back so the
 * orphan Batch is discarded; caller then uses `winner` for redirect.
 */
export class IntakeConcurrentClaimError extends Error {
  constructor(public readonly winner: IntakeCreateSummary) {
    super("INTAKE_CONCURRENT_CLAIM");
    this.name = "IntakeConcurrentClaimError";
  }
}

export interface CreateIntakeWithReceiptArgs {
  mutationId: string;
  actorId: string | null;
  data: ValidIntake;
  /** When true, new stone type may store basePrice. */
  canSeePrices: boolean;
  slugify: (name: string) => string;
  randomSuffix: () => string;
  /** Язык текстов IntakeFieldError (экран приёмки); по умолчанию русский. */
  locale?: Locale;
  /** T-17 — «Учёт поштучно»: каждая плита партии — свой Slab сразу при приёмке. */
  trackSlabs?: boolean;
  /** Тендер ТЗ T-21 — поставщик из справочника / новый по имени (нет — без поставщика). */
  supplier?: SupplierChoice;
}

function summaryFromReceipt(
  entityId: string,
  resultJson: unknown,
): IntakeCreateSummary {
  const j = (resultJson ?? {}) as Partial<IntakeReceiptResultJson>;
  return {
    batchId: entityId,
    stoneName: typeof j.stoneName === "string" ? j.stoneName : "камень",
    patternIds: Array.isArray(j.patternIds)
      ? j.patternIds.filter((x): x is string => typeof x === "string")
      : [],
    patternLocationIds: Array.isArray(j.patternLocationIds)
      ? j.patternLocationIds.map((x) => (typeof x === "string" ? x : null))
      : [],
    separateSlabIds: Array.isArray(j.separateSlabIds)
      ? j.separateSlabIds.filter((x): x is string => typeof x === "string")
      : [],
    stoneTypeId: null,
    replay: true,
    trackedSlabs: typeof j.trackedSlabs === "number" ? j.trackedSlabs : null,
  };
}

/**
 * ТЗ №19 A4 — индекс строки локации для каждого узора (длина = patternCount).
 *  1) первая строка, где выбран именно этот узор («Что здесь»);
 *  2) иначе — единственная строка «весь приход» (узор лежит там вместе с
 *     остальным приходом; в т.ч. партия с одной локацией);
 *  3) иначе null — место узора неизвестно («локация не указана»).
 */
export function patternLocationIndexes(
  locations: readonly { patternIdx: number | null }[],
  patternCount: number,
): (number | null)[] {
  const wholeRows = locations
    .map((l, i) => (l.patternIdx === null ? i : -1))
    .filter((i) => i >= 0);
  const fallback = wholeRows.length === 1 ? wholeRows[0] : null;
  const out: (number | null)[] = [];
  for (let p = 0; p < patternCount; p++) {
    const own = locations.findIndex((l) => l.patternIdx === p);
    out.push(own >= 0 ? own : fallback);
  }
  return out;
}

/**
 * ТЗ №19 E2 — уникальные блоки локаций в порядке строк («A1, A2») для
 * читаемой строки Истории: «Приёмка · Травертин · 6 пл. / 24,69 м² · 2 узора · A1, A2».
 */
export function intakeLocationBlocks(
  locations: readonly { block: string }[],
): string[] {
  const seen: string[] = [];
  for (const l of locations) {
    if (l.block && !seen.includes(l.block)) seen.push(l.block);
  }
  return seen;
}

/**
 * Вид камня приёмки: существующий (не в архиве) или новый (имя свободно).
 * Общая часть приёмки плит и приёмки боя (правка 43). Правка 9 — новый вид
 * сразу получает «Применение», отмеченное при приёмке.
 */
export async function resolveIntakeStoneTypeInTx(
  tx: IntakeReceiptTx,
  stoneType: ValidIntake["stoneType"],
  opts: {
    canSeePrices: boolean;
    slugify: (name: string) => string;
    randomSuffix: () => string;
    locale?: Locale;
  },
): Promise<{ stoneTypeId: string; stoneName: string }> {
  if (stoneType.kind === "existing") {
    const st = await tx.stoneType.findUnique({
      where: { id: stoneType.id },
      select: { id: true, name: true, isArchived: true },
    });
    if (!st || st.isArchived) {
      throw new IntakeFieldError(
        "stoneTypeId",
        priemka[opts.locale ?? "ru"].receipt.stoneNotFound,
      );
    }
    return { stoneTypeId: st.id, stoneName: st.name };
  }
  const duplicate = await tx.stoneType.findUnique({
    where: { name: stoneType.name },
    select: { id: true },
  });
  if (duplicate) {
    throw new IntakeFieldError(
      "newName",
      priemka[opts.locale ?? "ru"].receipt.stoneExists,
    );
  }
  const basePrice =
    opts.canSeePrices && stoneType.basePrice !== null
      ? stoneType.basePrice.toFixed(2)
      : null;
  const created = await tx.stoneType.create({
    data: {
      name: stoneType.name,
      rockType: stoneType.rockType,
      color: stoneType.color,
      description: stoneType.description,
      basePrice,
      applications: stoneType.applications ?? [],
      qrSlug: `${opts.slugify(stoneType.name)}-${opts.randomSuffix()}`,
    },
    select: { id: true, name: true },
  });
  return { stoneTypeId: created.id, stoneName: created.name };
}

/**
 * Single-transaction intake: check receipt → create domain → write receipt.
 * Concurrent second writer: receipt create P2002 → load winner → throw
 * IntakeConcurrentClaimError (rolls back this tx's Batch).
 */
export async function createIntakeWithReceipt(
  tx: IntakeReceiptTx,
  args: CreateIntakeWithReceiptArgs,
): Promise<IntakeCreateSummary> {
  const { mutationId, actorId, data, canSeePrices, slugify, randomSuffix } =
    args;

  const existing = await tx.mutationReceipt.findUnique({
    where: { mutationId },
    select: { entityId: true, resultJson: true },
  });
  if (existing) {
    return summaryFromReceipt(existing.entityId, existing.resultJson);
  }

  const { stoneTypeId, stoneName } = await resolveIntakeStoneTypeInTx(tx, data.stoneType, {
    canSeePrices,
    slugify,
    randomSuffix,
    locale: args.locale,
  });
  const patternIds: string[] = [];

  // G3 — отдельные плиты: узор на 1 плиту + выделенная плита (план — в
  // intake-separate.ts). Без отдельных плит план = data (как раньше).
  const plan = planIntakeStorage(data);
  // Выделенной плите нужен автор (Slab.separatedById NOT NULL).
  if ((plan.separate.length > 0 || args.trackSlabs) && !actorId) {
    throw new IntakeFieldError("form", priemka[args.locale ?? "ru"].receipt.noActor);
  }

  // Тендер ТЗ T-21 — поставщик: тот же tx, что и партия (новый заводится здесь).
  let supplierId: string | null = null;
  if (args.supplier && args.supplier.kind !== "none") {
    const sup = await resolveSupplierChoice(tx, args.supplier);
    if (!sup) {
      throw new IntakeFieldError("supplierId", specsDict[args.locale ?? "ru"].picker.gone);
    }
    supplierId = sup.id;
  }

  // ТЗ №18 — узоры создаются ДО локаций: строке локации нужен batchPatternId
  // («Что здесь»). patternIdx плана выровнен с plan.patterns → allPatternIds.
  const batch = await tx.batch.create({
    data: {
      stoneTypeId,
      arrivedAt: data.arrivedAt,
      supplierNote: data.supplierNote,
      supplierId,
      slabsTotal: plan.slabsTotal,
      areaTotalM2: plan.areaTotalM2 === null ? null : String(plan.areaTotalM2),
      areaManual: plan.areaManual,
      lengthMm: plan.lengthMm,
      widthMm: plan.widthMm,
      thicknessMm: plan.thicknessMm,
    },
    select: { id: true },
  });

  const allPatternIds: string[] = [];
  for (const p of plan.patterns) {
    const pat = await tx.batchPattern.create({
      data: {
        batchId: batch.id,
        description: p.description,
        thicknessMm: p.thicknessMm,
        lengthMm: p.lengthMm,
        widthMm: p.widthMm,
        slabsCount: p.slabs,
        areaM2: String(p.areaM2),
        areaManual: p.areaManual,
        // W11-A — размеры плит, если разные (null — один размер на все).
        ...(p.slabSizes ? { slabSizes: p.slabSizes as unknown as Prisma.InputJsonValue } : {}),
      },
      select: { id: true },
    });
    allPatternIds.push(pat.id);
  }
  // Фото узоров и фотозапросы — только по узорам, введённым складчиком.
  patternIds.push(...allPatternIds.slice(0, plan.userPatternCount));

  const locationIds: string[] = [];
  for (const loc of plan.locations) {
    const createdLoc = await tx.batchLocation.create({
      data: {
        batchId: batch.id,
        block: loc.block,
        landmark: loc.landmark,
        slabsHere: loc.slabsHere,
        areaHereM2: loc.areaHereM2 === null ? null : String(loc.areaHereM2),
        batchPatternId:
          loc.patternIdx === null ? null : (allPatternIds[loc.patternIdx] ?? null),
      },
      select: { id: true },
    });
    locationIds.push(createdLoc.id);
  }
  // ТЗ №19 A4 — где лежит каждый узор (для фотозапроса «сфотографируй узор»).
  const patternLocationIds = patternLocationIndexes(
    plan.locations,
    patternIds.length,
  ).map((li) => (li === null ? null : (locationIds[li] ?? null)));

  // G3 — отдельные плиты: выделяем «Плиту №N» из её узора тем же
  // separateSlabInTx (batch-lock, guard остатка, нумерация, размер/толщина
  // узора). Место — первая строка мест партии; раскладку мест не трогаем
  // (плиты в неё не входили). Площадь — точная (длина × ширина).
  const separateSlabIds: string[] = [];
  const place = plan.locations[0];
  for (const s of plan.separate) {
    const slabId = await separateSlabInTx(tx as unknown as Prisma.TransactionClient, {
      batchId: batch.id,
      stoneTypeId,
      batchPatternId: allPatternIds[s.patternIdx],
      block: place?.block ?? "?",
      landmark: place?.landmark ?? "",
      needsCheck: false,
      separatedById: actorId as string,
      locale: args.locale,
      placedByCaller: true,
    });
    await tx.slab.update({
      where: { id: slabId },
      data: {
        areaM2: s.areaM2.toFixed(3),
        isAreaEstimated: false,
        // Цены видят только canSeePrices — без права заметку не пишем.
        priceNote: canSeePrices ? s.priceNote : null,
      },
    });
    separateSlabIds.push(slabId);
  }

  // T-17 — «Учёт поштучно»: остальные плиты партии — по одной Slab сразу (та же
  // транзакция, batch-lock, AuditLog SLABS_TRACK). Отдельные плиты G3 уже
  // выделены выше — их план не трогает (§3 вычитает их из свободного).
  const trackedSlabs = args.trackSlabs
    ? (
        await trackBatchSlabsInTx(tx as unknown as Prisma.TransactionClient, {
          batchId: batch.id,
          actorId,
          source: "INTAKE",
          locale: args.locale,
        })
      ).created
    : null;

  await tx.auditLog.create({
    data: {
      userId: actorId,
      action: "INTAKE",
      entityType: "Batch",
      entityId: batch.id,
      payload: {
        mutationId,
        stoneTypeId,
        stoneName,
        newStoneType: data.stoneType.kind === "new",
        slabsTotal: plan.slabsTotal,
        areaTotalM2: plan.areaTotalM2,
        // ТЗ №19 E2 — для читаемой строки Истории без разбора массивов.
        patternCount: plan.patterns.length,
        // G3 — сколько плит заведено отдельно (id — в separateSlabIds).
        ...(separateSlabIds.length > 0
          ? { separateSlabs: separateSlabIds.length, separateSlabIds }
          : {}),
        ...(trackedSlabs !== null ? { trackSlabs: true, trackedSlabs } : {}),
        locationBlocks: intakeLocationBlocks(data.locations),
        supplierNote: data.supplierNote,
        ...(supplierId ? { supplierId } : {}),
        arrivedAt: data.arrivedAt.toISOString(),
        locations: plan.locations.map((loc, li) => ({
          id: locationIds[li] ?? null,
          block: loc.block,
          landmark: loc.landmark,
          slabsHere: loc.slabsHere,
          areaHereM2: loc.areaHereM2,
          // ТЗ №18 — «Что здесь» (null = весь приход).
          batchPatternId:
            loc.patternIdx === null
              ? null
              : (allPatternIds[loc.patternIdx] ?? null),
        })),
        lengthMm: plan.lengthMm,
        widthMm: plan.widthMm,
        thicknessMm: plan.thicknessMm,
        patterns: plan.patterns.map((p, pi) => ({
          id: allPatternIds[pi] ?? null,
          description: p.description,
          thicknessMm: p.thicknessMm,
          lengthMm: p.lengthMm,
          widthMm: p.widthMm,
          slabs: p.slabs,
          areaM2: p.areaM2,
          ...(p.slabSizes ? { slabSizes: p.slabSizes } : {}),
        })),
      },
    },
  });

  // Prisma InputJsonValue — plain object without index signature.
  const resultJson = {
    stoneName,
    patternIds,
    patternLocationIds,
    ...(separateSlabIds.length > 0 ? { separateSlabIds } : {}),
    ...(trackedSlabs !== null ? { trackedSlabs } : {}),
  } as Prisma.InputJsonValue;

  try {
    await tx.mutationReceipt.create({
      data: {
        mutationId,
        kind: INTAKE_MUTATION_KIND,
        userId: actorId,
        entityType: INTAKE_ENTITY_TYPE,
        entityId: batch.id,
        resultJson,
      },
    });
  } catch (e) {
    if (isUniqueViolation(e)) {
      const winner = await tx.mutationReceipt.findUnique({
        where: { mutationId },
        select: { entityId: true, resultJson: true },
      });
      if (winner) {
        // Roll back this tx's Batch (orphan) — outer $transaction aborts.
        throw new IntakeConcurrentClaimError(
          summaryFromReceipt(winner.entityId, winner.resultJson),
        );
      }
    }
    throw e;
  }

  return {
    stoneName,
    batchId: batch.id,
    patternIds,
    patternLocationIds,
    separateSlabIds,
    stoneTypeId,
    replay: false,
    trackedSlabs,
  };
}

/** Field-level error — same contract as priemka/actions IntakeFieldError. */
export class IntakeFieldError extends Error {
  constructor(
    public field: string,
    message: string,
  ) {
    super(message);
    this.name = "IntakeFieldError";
  }
}

/** Detect P2002 whether from real Prisma or a test double. */
export function isUniqueViolation(e: unknown): boolean {
  return (
    (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") ||
    (typeof e === "object" &&
      e !== null &&
      "code" in e &&
      (e as { code: string }).code === "P2002")
  );
}
