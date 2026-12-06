// W7-A2 — idempotent intake (MutationReceipt).
// Prevents double Batch on double-submit / flaky retry / online auto-resubmit.
// Pattern: ConsumedMagicLinkToken (unique id + P2002) — here P2002 = replay of
// a successful intake, not auth deny.
//
// Pure helpers + transactional create are unit-tested with a fake tx (no DB).

import type { Locale } from "@/lib/i18n/locale";
import priemka from "@/i18n/priemka";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { ValidIntake } from "@/lib/validators/intake";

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
  /** true → domain write was skipped; returned existing batch from receipt. */
  replay: boolean;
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
    replay: true,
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

  let stoneTypeId: string;
  let stoneName: string;
  const patternIds: string[] = [];

  if (data.stoneType.kind === "existing") {
    const st = await tx.stoneType.findUnique({
      where: { id: data.stoneType.id },
      select: { id: true, name: true, isArchived: true },
    });
    if (!st || st.isArchived) {
      throw new IntakeFieldError(
        "stoneTypeId",
        priemka[args.locale ?? "ru"].receipt.stoneNotFound,
      );
    }
    stoneTypeId = st.id;
    stoneName = st.name;
  } else {
    const stNew = data.stoneType;
    const duplicate = await tx.stoneType.findUnique({
      where: { name: stNew.name },
      select: { id: true },
    });
    if (duplicate) {
      throw new IntakeFieldError(
        "newName",
        priemka[args.locale ?? "ru"].receipt.stoneExists,
      );
    }
    const basePrice =
      canSeePrices && stNew.basePrice !== null
        ? stNew.basePrice.toFixed(2)
        : null;
    const created = await tx.stoneType.create({
      data: {
        name: stNew.name,
        rockType: stNew.rockType,
        color: stNew.color,
        description: stNew.description,
        basePrice,
        qrSlug: `${slugify(stNew.name)}-${randomSuffix()}`,
      },
      select: { id: true, name: true },
    });
    stoneTypeId = created.id;
    stoneName = created.name;
  }

  // ТЗ №18 — узоры создаются ДО локаций: строке локации нужен batchPatternId
  // («Что здесь»). patternIdx валидатора выровнен с data.patterns → patternIds.
  const batch = await tx.batch.create({
    data: {
      stoneTypeId,
      arrivedAt: data.arrivedAt,
      supplierNote: data.supplierNote,
      slabsTotal: data.slabsTotal,
      areaTotalM2: data.areaTotalM2 === null ? null : String(data.areaTotalM2),
      areaManual: data.areaManual,
      lengthMm: data.lengthMm,
      widthMm: data.widthMm,
      thicknessMm: data.thicknessMm,
    },
    select: { id: true },
  });

  for (const p of data.patterns) {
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
    patternIds.push(pat.id);
  }

  const locationIds: string[] = [];
  for (const loc of data.locations) {
    const createdLoc = await tx.batchLocation.create({
      data: {
        batchId: batch.id,
        block: loc.block,
        landmark: loc.landmark,
        slabsHere: loc.slabsHere,
        areaHereM2: loc.areaHereM2 === null ? null : String(loc.areaHereM2),
        batchPatternId:
          loc.patternIdx === null ? null : (patternIds[loc.patternIdx] ?? null),
      },
      select: { id: true },
    });
    locationIds.push(createdLoc.id);
  }
  // ТЗ №19 A4 — где лежит каждый узор (для фотозапроса «сфотографируй узор»).
  const patternLocationIds = patternLocationIndexes(
    data.locations,
    patternIds.length,
  ).map((li) => (li === null ? null : (locationIds[li] ?? null)));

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
        slabsTotal: data.slabsTotal,
        areaTotalM2: data.areaTotalM2,
        // ТЗ №19 E2 — для читаемой строки Истории без разбора массивов.
        patternCount: data.patterns.length,
        locationBlocks: intakeLocationBlocks(data.locations),
        supplierNote: data.supplierNote,
        arrivedAt: data.arrivedAt.toISOString(),
        locations: data.locations.map((loc, li) => ({
          id: locationIds[li] ?? null,
          block: loc.block,
          landmark: loc.landmark,
          slabsHere: loc.slabsHere,
          areaHereM2: loc.areaHereM2,
          // ТЗ №18 — «Что здесь» (null = весь приход).
          batchPatternId:
            loc.patternIdx === null
              ? null
              : (patternIds[loc.patternIdx] ?? null),
        })),
        lengthMm: data.lengthMm,
        widthMm: data.widthMm,
        thicknessMm: data.thicknessMm,
        patterns: data.patterns.map((p, pi) => ({
          id: patternIds[pi] ?? null,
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
    replay: false,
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
