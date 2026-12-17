// Единый выбор камня — серверная часть (src/components/stone-picker).
//
// Один способ выбрать камень на всех экранах: поиск по мере ввода (название,
// порода, цвет, код ONX — тот же materialWhere, что у «Поиска»), категории по
// породе со счётчиками, страница видов по 30, затем единицы вида: партии /
// узоры, плиты, куски. Что можно выбрать — задаёт КОНТЕКСТ экрана
// (PICKER_CONTEXTS): правила те же, что были у прежних <select> каждого экрана.
//
// Чистые функции (ранжирование, страницы, область видов, строки единиц)
// тестируются без БД — src/tests/stone-picker.test.ts.
import { compareNatural } from "@/lib/natural-sort";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  EMPTY_AGGREGATE,
  freeRemainderFromAggregate,
  getBatchRemainders,
} from "./batch-remainders";
import { typePhotoWhere, coverRank } from "./catalog";
import { formatTashkentDate } from "./datetime";
import { formatArea2, formatGabarit, formatThickness } from "./dimensions";
import { nameVariantsOf } from "./global-search-query";
import type { Locale } from "./i18n/locale";
import { formatLocation } from "./locations";
import { formatLocationsShort, loadPatternStock, patternsOfBatch } from "./pattern-stock";
import type { Capabilities } from "./permissions";
import { materialWhere } from "./poisk-search";
import { SLAB_NAME_SELECT, slabName } from "./slab-name";
import { findByCode, normalizeStoneCode } from "./stone-code";
import { computeBatchVolumeHolds } from "./volume-holds";
import { homogeneousUnitAreaM2 } from "./sales";
import dict from "@/i18n/stone-picker";

// ───────────────────────────── Контексты ─────────────────────────────

export type PickerKind = "batch" | "slab" | "piece";

interface ContextRule {
  /** Кому отдаём данные (deny by default — проверяет route handler). */
  cap: keyof Capabilities;
  /** Какие единицы предлагает второй уровень; пусто — выбирается только вид. */
  kinds: readonly PickerKind[];
  /** Какие виды в списке: все неархивные или только с чем-то выбираемым. */
  scope: "all" | "stock";
  /** Статусы плит / кусков, которые показываем. */
  unitStatuses: readonly ("AVAILABLE" | "RESERVED")[];
  /** needsCheck: не показывать (как было у <select>) или показать недоступным. */
  needsCheck: "hide" | "disable" | "allow";
  /** Формат значения единицы в скрытом поле формы. */
  value: "prefixed" | "showroomBatch" | "id";
  /** Партии без свободных плит: скрыть или показать. */
  emptyBatches: "hide" | "show";
  /** Минус активные брони и образцы (как подсказка /bron). */
  holds: boolean;
}

const AVAILABLE = ["AVAILABLE"] as const;
const SELLABLE = ["AVAILABLE", "RESERVED"] as const;

/**
 * Правила экранов. Перевести ещё один экран = добавить строку здесь и
 * поставить <StonePickerField context="…"> вместо <select>.
 */
export const PICKER_CONTEXTS = {
  /** /prodazha — шаг 1 (вид); цель продажи рисует сама форма. */
  sale: { cap: "canSell", kinds: [], scope: "stock", unitStatuses: SELLABLE, needsCheck: "allow", value: "prefixed", emptyBatches: "show", holds: false },
  /** /obraztsy/vydat — то же, что продажа. */
  sample: { cap: "canSell", kinds: [], scope: "stock", unitStatuses: SELLABLE, needsCheck: "allow", value: "prefixed", emptyBatches: "show", holds: false },
  /** /bron — плита / кусок / объём партии или узора. */
  reserve: { cap: "canReserve", kinds: ["batch", "slab", "piece"], scope: "stock", unitStatuses: AVAILABLE, needsCheck: "hide", value: "prefixed", emptyBatches: "hide", holds: true },
  /** /shourum «Из партии» — «<batchId>» или «<batchId>:<patternId>». */
  showroomBatch: { cap: "canSendToShowroom", kinds: ["batch"], scope: "stock", unitStatuses: AVAILABLE, needsCheck: "hide", value: "showroomBatch", emptyBatches: "hide", holds: false },
  /** /shourum «Готовая плита» — «SLAB:<id>». */
  showroomSlab: { cap: "canSendToShowroom", kinds: ["slab"], scope: "stock", unitStatuses: AVAILABLE, needsCheck: "hide", value: "prefixed", emptyBatches: "hide", holds: false },
  /** /shourum «Бой» — «PIECE:<id>». */
  showroomPiece: { cap: "canSendToShowroom", kinds: ["piece"], scope: "stock", unitStatuses: AVAILABLE, needsCheck: "hide", value: "prefixed", emptyBatches: "hide", holds: false },
  /** /fotozapros — партия, которую просим сфотографировать. */
  photo: { cap: "canRequestPhoto", kinds: ["batch"], scope: "stock", unitStatuses: AVAILABLE, needsCheck: "allow", value: "id", emptyBatches: "show", holds: false },
  /** /podborki/dobavit — вид камня (в подборку уходит его код). */
  collection: { cap: "canManageCollections", kinds: [], scope: "all", unitStatuses: AVAILABLE, needsCheck: "allow", value: "id", emptyBatches: "show", holds: false },
  /** /priemka — вид камня новой партии (все неархивные виды). */
  intake: { cap: "canManageWarehouse", kinds: [], scope: "all", unitStatuses: AVAILABLE, needsCheck: "allow", value: "id", emptyBatches: "show", holds: false },
  /** /razbit — плита, которую разбили (в наличии или под бронью). */
  breakSlab: { cap: "canManageWarehouse", kinds: ["slab"], scope: "stock", unitStatuses: SELLABLE, needsCheck: "allow", value: "id", emptyBatches: "show", holds: false },
  /** /razbit — бой прямо из партии. */
  breakBatch: { cap: "canManageWarehouse", kinds: ["batch"], scope: "stock", unitStatuses: AVAILABLE, needsCheck: "allow", value: "id", emptyBatches: "show", holds: false },
} as const satisfies Record<string, ContextRule>;

export type PickerContext = keyof typeof PICKER_CONTEXTS;

export function isPickerContext(v: unknown): v is PickerContext {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(PICKER_CONTEXTS, v);
}

function ruleOf(context: PickerContext): ContextRule {
  return PICKER_CONTEXTS[context];
}

/** Роль видит данные этого контекста? (те же capability, что у страницы). */
export function pickerAllowed(context: PickerContext, caps: Capabilities): boolean {
  return caps[ruleOf(context).cap] === true;
}

export function pickerKinds(context: PickerContext): readonly PickerKind[] {
  return ruleOf(context).kinds;
}

// ───────────────────────────── Типы ответа ─────────────────────────────

export const PICKER_PAGE_SIZE = 30;
/** Сколько совпадений ранжируем за один запрос (страницы режутся из них). */
export const PICKER_MATCH_CAP = 400;
export const PICKER_QUERY_MAX = 80;

export interface PickerCategory {
  rockType: string;
  count: number;
}

export interface PickerType {
  id: string;
  name: string;
  rockType: string;
  color: string | null;
  code: string;
  photoId: string | null;
  /** «12 плит · 3 куска · 2 партии» — что есть у вида в этом контексте. */
  facts: string;
}

export type PickerBadgeTone = "warning" | "danger" | "neutral";

export interface PickerUnit {
  /** Значение скрытого поля формы — ровно то, что слал прежний <select>. */
  value: string;
  kind: "SLAB" | "PIECE" | "BATCH" | "PATTERN";
  id: string;
  stoneTypeId: string;
  stoneName: string;
  title: string;
  /** Размер · толщина · площадь / свободный остаток. */
  subtitle: string;
  /** Блок · ориентир. */
  place: string | null;
  /** Постоянный код ONX единицы (этикетка / QR); у старых записей может не быть. */
  code: string | null;
  photoId: string | null;
  badges: { label: string; tone: PickerBadgeTone }[];
  /** Нельзя выбрать здесь — короткая причина (строка серая, без тапа). */
  disabledReason: string | null;
  /** Свободно под объём (партия / узор); null — измерение не ведётся. */
  freeSlabs?: number | null;
  freeAreaM2?: number | null;
  /** Правка №32 — м² одной плиты партии / узора (плиты ⇄ м² в брони). */
  unitAreaM2?: number | null;
}

export interface PickerTypesPage {
  items: PickerType[];
  total: number;
  nextOffset: number | null;
}

export interface PickerHome {
  categories: PickerCategory[];
  total: number;
}

export interface PickerUnitsPage {
  type: PickerType;
  kinds: { kind: PickerKind; count: number }[];
  kind: PickerKind | null;
  items: PickerUnit[];
  nextOffset: number | null;
}

type Db = PrismaClient;

// ───────────────────────── Чистая логика: поиск ─────────────────────────

/** Обрезка и нормализация запроса (пробелы, длина). */
export function normalizePickerQuery(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(/\s+/g, " ").slice(0, PICKER_QUERY_MAX);
}

export interface RankableType {
  id: string;
  name: string;
  rockType: string;
  color: string | null;
  code: string;
}

const lower = (s: string) => s.toLocaleLowerCase("ru").replace(/ё/g, "е");

/**
 * Ранг совпадения (меньше — выше в списке):
 *   0 — точный код ONX вида; 1 — название целиком; 2 — название начинается с
 *   запроса; 3 — слово названия начинается с запроса; 4 — запрос внутри
 *   названия; 5 — порода; 6 — цвет; 7 — совпало иначе (код партии / плиты).
 * variants — запрос и его раскладки (кириллица ⇄ латиница, nameVariantsOf).
 */
export function rankStoneType(row: RankableType, variants: readonly string[], code: string | null): number {
  if (code && row.code === code) return 0;
  const name = lower(row.name);
  const rock = lower(row.rockType);
  const color = lower(row.color ?? "");
  let best = 7;
  for (const v of variants) {
    const q = lower(v);
    if (!q) continue;
    let r = 7;
    if (name === q) r = 1;
    else if (name.startsWith(q)) r = 2;
    else if (name.split(/[\s\-–—/().,]+/).some((w) => w.startsWith(q))) r = 3;
    else if (name.includes(q)) r = 4;
    else if (rock.includes(q)) r = 5;
    else if (color.includes(q)) r = 6;
    if (r < best) best = r;
  }
  return best;
}

/** Совпадения → по рангу, внутри ранга по названию (стабильно, по id). */
export function sortByRank<T extends RankableType>(rows: readonly T[], q: string): T[] {
  const text = normalizePickerQuery(q);
  if (!text) return [...rows];
  const variants = nameVariantsOf(text);
  const code = normalizeStoneCode(text);
  return rows
    .map((row) => ({ row, r: rankStoneType(row, variants.length > 0 ? variants : [text], code) }))
    .sort(
      (a, b) =>
        a.r - b.r ||
        a.row.name.localeCompare(b.row.name, "ru") ||
        (a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0),
    )
    .map((x) => x.row);
}

/** Страница из уже отсортированного списка. */
export function pageOf<T>(
  rows: readonly T[],
  offset: number,
  size: number = PICKER_PAGE_SIZE,
): { items: T[]; nextOffset: number | null } {
  const from = Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0;
  const items = rows.slice(from, from + size);
  const next = from + items.length;
  return { items, nextOffset: next < rows.length ? next : null };
}

/** Фильтр запроса: любая из раскладок по названию / породе / цвету / коду. */
export function pickerQueryWhere(q: string): Prisma.StoneTypeWhereInput | null {
  const text = normalizePickerQuery(q);
  if (!text) return null;
  const variants = nameVariantsOf(text);
  const ors: Prisma.StoneTypeWhereInput[] = [];
  for (const v of variants.length > 0 ? variants : [text]) {
    const w = materialWhere(v);
    if (w) ors.push(w);
  }
  return ors.length > 0 ? { OR: ors } : null;
}

function unitWhere(rule: ContextRule): { status: { in: ("AVAILABLE" | "RESERVED")[] }; needsCheck?: false } {
  return {
    status: { in: [...rule.unitStatuses] },
    ...(rule.needsCheck === "hide" ? { needsCheck: false as const } : {}),
  };
}

/**
 * Какие виды показывает контекст. «stock» — у вида есть хоть что-то из того,
 * что здесь выбирают (плита / кусок нужного статуса или партия); точный
 * свободный остаток партии считается на втором уровне.
 */
export function typeScopeWhere(context: PickerContext): Prisma.StoneTypeWhereInput {
  const rule = ruleOf(context);
  if (rule.scope === "all") return { isArchived: false };
  // Вид без единиц (sale / sample) выбирает цель в своей форме — там и плиты,
  // и куски, и партии.
  const kinds: readonly PickerKind[] = rule.kinds.length > 0 ? rule.kinds : ["batch", "slab", "piece"];
  const ors: Prisma.StoneTypeWhereInput[] = [];
  if (kinds.includes("slab")) ors.push({ slabs: { some: unitWhere(rule) } });
  if (kinds.includes("piece")) ors.push({ pieces: { some: unitWhere(rule) } });
  if (kinds.includes("batch")) {
    ors.push({ batches: { some: rule.value === "showroomBatch" ? { needsCheck: false } : {} } });
  }
  return { isArchived: false, OR: ors };
}

/** «12 плит · 3 куска · 2 партии» (нулевые части не пишем). */
export function typeFacts(
  counts: { slabs: number; pieces: number; batches: number },
  locale: Locale,
): string {
  const t = dict[locale];
  return [
    counts.batches > 0 && t.nBatches(counts.batches),
    counts.slabs > 0 && t.nSlabs(counts.slabs),
    counts.pieces > 0 && t.nPieces(counts.pieces),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** «≈12 пл. · 60,5 м²» — свободный остаток партии / узора; пусто → null. */
export function formatFree(
  freeSlabs: number | null,
  freeAreaM2: number | null,
  locale: Locale,
): string | null {
  const t = dict[locale];
  const parts: string[] = [];
  if (freeSlabs !== null) parts.push(t.slabsShort(Math.max(0, freeSlabs)));
  if (freeAreaM2 !== null) parts.push(`${formatArea2(Math.max(0, freeAreaM2))} ${t.m2}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

const toNum = (d: { toString(): string } | null | undefined): number | null =>
  d == null ? null : Number(d.toString());

interface SlabRow {
  id: string;
  label: string;
  code?: string | null;
  status: string;
  needsCheck: boolean;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: { toString(): string } | null;
  areaM2: { toString(): string } | null;
  isAreaEstimated: boolean;
  block: string;
  landmark: string;
  stoneTypeId: string;
  stoneType: { name: string };
  _count: { defects: number };
  photos: { id: string }[];
  reservations: { manager: { name: string } }[];
}

/** Размер · толщина · площадь одной строкой («280×160×2 см · 4,48 м²»). */
export function unitSizeLine(
  args: {
    lengthMm: number | null;
    widthMm: number | null;
    thicknessMm: number | null;
    areaM2: number | null;
    areaEstimated?: boolean;
  },
  locale: Locale,
): string {
  const t = dict[locale];
  const parts: string[] = [];
  if (args.lengthMm != null && args.widthMm != null) {
    parts.push(formatGabarit(args.lengthMm, args.widthMm, args.thicknessMm, locale));
  } else if (args.thicknessMm != null) {
    parts.push(`${formatThickness(args.thicknessMm)} ${locale === "uz" ? "sm" : "см"}`);
  }
  if (args.areaM2 != null) {
    parts.push(`${args.areaEstimated ? "≈" : ""}${formatArea2(args.areaM2)} ${t.m2}`);
  }
  return parts.length > 0 ? parts.join(" · ") : t.noDims;
}

/** Плита → строка выбора по правилам контекста (чистая — тестируется). */
export function slabUnit(context: PickerContext, s: SlabRow, locale: Locale): PickerUnit {
  const rule = ruleOf(context);
  const t = dict[locale];
  const badges: PickerUnit["badges"] = [];
  if (s.status === "RESERVED") {
    const by = s.reservations[0]?.manager.name;
    badges.push({ label: by ? t.stReservedBy(by) : t.stReserved, tone: "warning" });
  }
  if (s.needsCheck) badges.push({ label: t.stNeedsCheck, tone: "warning" });
  if (s._count.defects > 0) badges.push({ label: t.defect(s._count.defects), tone: "danger" });
  return {
    value: rule.value === "id" ? s.id : `SLAB:${s.id}`,
    kind: "SLAB",
    id: s.id,
    stoneTypeId: s.stoneTypeId,
    stoneName: s.stoneType.name,
    title: s.label,
    subtitle: unitSizeLine(
      {
        lengthMm: s.lengthMm,
        widthMm: s.widthMm,
        thicknessMm: toNum(s.thicknessMm),
        areaM2: toNum(s.areaM2),
        areaEstimated: s.isAreaEstimated,
      },
      locale,
    ),
    place: formatLocation(s.block, s.landmark, locale),
    code: s.code?.trim() || null,
    photoId: s.photos[0]?.id ?? null,
    badges,
    disabledReason: s.needsCheck && rule.needsCheck === "disable" ? t.stNeedsCheck : null,
  };
}

interface PieceRow {
  id: string;
  kind: string;
  code?: string | null;
  status: string;
  needsCheck: boolean;
  boundingLengthMm: number;
  boundingWidthMm: number;
  thicknessMm: { toString(): string } | null;
  areaM2: { toString(): string } | null;
  block: string;
  landmark: string;
  stoneTypeId: string;
  stoneType: { name: string };
  _count: { defects: number };
  photos: { id: string }[];
}

export function pieceUnit(context: PickerContext, p: PieceRow, locale: Locale): PickerUnit {
  const rule = ruleOf(context);
  const t = dict[locale];
  const badges: PickerUnit["badges"] = [];
  if (p.status === "RESERVED") badges.push({ label: t.stReserved, tone: "warning" });
  if (p.needsCheck) badges.push({ label: t.stNeedsCheck, tone: "warning" });
  if (p._count.defects > 0) badges.push({ label: t.defect(p._count.defects), tone: "danger" });
  return {
    value: rule.value === "id" ? p.id : `PIECE:${p.id}`,
    kind: "PIECE",
    id: p.id,
    stoneTypeId: p.stoneTypeId,
    stoneName: p.stoneType.name,
    title: t.pieceKind[p.kind] ?? p.kind,
    subtitle: unitSizeLine(
      {
        lengthMm: p.boundingLengthMm,
        widthMm: p.boundingWidthMm,
        thicknessMm: toNum(p.thicknessMm),
        areaM2: toNum(p.areaM2),
        areaEstimated: true,
      },
      locale,
    ),
    place: formatLocation(p.block, p.landmark, locale),
    code: p.code?.trim() || null,
    photoId: p.photos[0]?.id ?? null,
    badges,
    disabledReason: p.needsCheck && rule.needsCheck === "disable" ? t.stNeedsCheck : null,
  };
}

// ───────────────────────────── Запросы ─────────────────────────────

const TYPE_SELECT = { id: true, name: true, rockType: true, color: true, code: true } as const;

/** Обложки видов одним запросом (те же источники, что у каталога сотрудника). */
async function coverPhotos(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const photos = await db.photo.findMany({
    where: typePhotoWhere(ids, { includeBatch: true }),
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 600,
    select: {
      id: true,
      kind: true,
      stoneTypeId: true,
      batchPattern: { select: { batch: { select: { stoneTypeId: true } } } },
      batch: { select: { stoneTypeId: true } },
    },
  });
  const best = new Map<string, { id: string; rank: number }>();
  for (const p of photos) {
    const typeId = p.stoneTypeId ?? p.batchPattern?.batch.stoneTypeId ?? p.batch?.stoneTypeId ?? null;
    if (!typeId) continue;
    const rank = coverRank(p.kind);
    const cur = best.get(typeId);
    if (!cur || rank < cur.rank) best.set(typeId, { id: p.id, rank });
  }
  for (const [k, v] of best) out.set(k, v.id);
  return out;
}

/** Счётчики «что есть у вида» для страницы видов — три groupBy, без N+1. */
async function typeCounts(
  db: Db,
  context: PickerContext,
  ids: readonly string[],
): Promise<Map<string, { slabs: number; pieces: number; batches: number }>> {
  const rule = ruleOf(context);
  const out = new Map(ids.map((id) => [id, { slabs: 0, pieces: 0, batches: 0 }]));
  if (ids.length === 0) return out;
  const kinds: readonly PickerKind[] = rule.kinds.length > 0 ? rule.kinds : ["batch", "slab", "piece"];
  const inIds = { in: [...ids] };
  const [slabs, pieces, batches] = await Promise.all([
    kinds.includes("slab")
      ? db.slab.groupBy({ by: ["stoneTypeId"], where: { stoneTypeId: inIds, ...unitWhere(rule) }, _count: { _all: true } })
      : Promise.resolve([]),
    kinds.includes("piece")
      ? db.piece.groupBy({ by: ["stoneTypeId"], where: { stoneTypeId: inIds, ...unitWhere(rule) }, _count: { _all: true } })
      : Promise.resolve([]),
    kinds.includes("batch")
      ? db.batch.groupBy({ by: ["stoneTypeId"], where: { stoneTypeId: inIds }, _count: { _all: true } })
      : Promise.resolve([]),
  ]);
  for (const g of slabs) out.get(g.stoneTypeId)!.slabs = g._count._all;
  for (const g of pieces) out.get(g.stoneTypeId)!.pieces = g._count._all;
  for (const g of batches) out.get(g.stoneTypeId)!.batches = g._count._all;
  return out;
}

async function decorateTypes(
  db: Db,
  context: PickerContext,
  rows: readonly RankableType[],
  locale: Locale,
): Promise<PickerType[]> {
  const ids = rows.map((r) => r.id);
  const [photos, counts] = await Promise.all([coverPhotos(db, ids), typeCounts(db, context, ids)]);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    rockType: r.rockType,
    color: r.color,
    code: r.code,
    photoId: photos.get(r.id) ?? null,
    facts: typeFacts(counts.get(r.id) ?? { slabs: 0, pieces: 0, batches: 0 }, locale),
  }));
}

/** Категории по породе со счётчиками (из данных, не из справочника). */
export async function loadPickerHome(db: Db, context: PickerContext): Promise<PickerHome> {
  const groups = await db.stoneType.groupBy({
    by: ["rockType"],
    where: typeScopeWhere(context),
    _count: { _all: true },
  });
  const categories = groups
    .map((g) => ({ rockType: g.rockType, count: g._count._all }))
    .filter((c) => c.rockType.trim() !== "")
    .sort((a, b) => b.count - a.count || a.rockType.localeCompare(b.rockType, "ru"));
  return { categories, total: groups.reduce((s, g) => s + g._count._all, 0) };
}

/** Страница видов: запрос и/или порода; без запроса — по названию. */
export async function searchPickerTypes(
  db: Db,
  args: { context: PickerContext; q?: string; rockType?: string; offset?: number; locale: Locale },
): Promise<PickerTypesPage> {
  const q = normalizePickerQuery(args.q);
  const offset = Math.max(0, Math.floor(args.offset ?? 0));
  const scope = typeScopeWhere(args.context);
  const rock = (args.rockType ?? "").trim();
  const qWhere = pickerQueryWhere(q);
  const where: Prisma.StoneTypeWhereInput = {
    AND: [scope, ...(rock ? [{ rockType: rock }] : []), ...(qWhere ? [qWhere] : [])],
  };

  if (!q) {
    const [rows, total] = await Promise.all([
      db.stoneType.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: offset,
        take: PICKER_PAGE_SIZE,
        select: TYPE_SELECT,
      }),
      db.stoneType.count({ where }),
    ]);
    const next = offset + rows.length;
    return {
      items: await decorateTypes(db, args.context, rows, args.locale),
      total,
      nextOffset: next < total ? next : null,
    };
  }

  // С запросом: лёгкие строки совпадений (до PICKER_MATCH_CAP) ранжируем
  // в памяти и режем страницу — порядок «лучшее сверху» одинаков на всех страницах.
  const matches = await db.stoneType.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: PICKER_MATCH_CAP,
    select: TYPE_SELECT,
  });
  const ranked = sortByRank(matches, q);
  const page = pageOf(ranked, offset);
  return {
    items: await decorateTypes(db, args.context, page.items, args.locale),
    total: ranked.length,
    nextOffset: page.nextOffset,
  };
}

const SLAB_SELECT = {
  id: true,
  label: true,
  code: true,
  status: true,
  needsCheck: true,
  lengthMm: true,
  widthMm: true,
  thicknessMm: true,
  areaM2: true,
  isAreaEstimated: true,
  block: true,
  landmark: true,
  stoneTypeId: true,
  stoneType: { select: { name: true } },
  _count: { select: { defects: true } },
  photos: {
    where: { kind: "SLAB" as const },
    orderBy: [{ takenAt: "desc" as const }, { id: "desc" as const }],
    take: 1,
    select: { id: true },
  },
  reservations: {
    where: { status: "ACTIVE" as const },
    select: { manager: { select: { name: true } } },
    take: 1,
  },
} satisfies Prisma.SlabSelect;

const PIECE_SELECT = {
  id: true,
  kind: true,
  code: true,
  status: true,
  needsCheck: true,
  boundingLengthMm: true,
  boundingWidthMm: true,
  thicknessMm: true,
  areaM2: true,
  block: true,
  landmark: true,
  stoneTypeId: true,
  stoneType: { select: { name: true } },
  _count: { select: { defects: true } },
  photos: {
    orderBy: [{ takenAt: "desc" as const }, { id: "desc" as const }],
    take: 1,
    select: { id: true },
  },
} satisfies Prisma.PieceSelect;

/**
 * Порядок плит в выборе: сначала без «нужна сверка», внутри — по номеру
 * («№2» раньше «№10»), при равной подписи (разные партии) — по id.
 */
export function orderSlabsForPicking<T extends { id: string; label: string; needsCheck: boolean }>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(a.needsCheck) - Number(b.needsCheck) ||
      compareNatural(a.label, b.label) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

function slabSearchWhere(q: string): Prisma.SlabWhereInput {
  const text = normalizePickerQuery(q);
  if (!text) return {};
  const code = normalizeStoneCode(text);
  return {
    OR: [
      { label: { contains: text, mode: "insensitive" } },
      { block: { contains: text, mode: "insensitive" } },
      { landmark: { contains: text, mode: "insensitive" } },
      ...(code ? [{ code }] : []),
    ],
  };
}

function pieceSearchWhere(q: string): Prisma.PieceWhereInput {
  const text = normalizePickerQuery(q);
  if (!text) return {};
  const code = normalizeStoneCode(text);
  return {
    OR: [
      { block: { contains: text, mode: "insensitive" } },
      { landmark: { contains: text, mode: "insensitive" } },
      ...(code ? [{ code }] : []),
    ],
  };
}

/**
 * Партии (и узоры) вида как строки выбора. Число партий у вида небольшое —
 * грузим все и считаем «свободно» едиными помощниками (§3 + узоры + hold'ы).
 */
async function loadBatchUnits(
  db: Db,
  args: { context: PickerContext; stoneTypeId: string; locale: Locale; now: Date; onlyBatchId?: string },
): Promise<PickerUnit[]> {
  const rule = ruleOf(args.context);
  const t = dict[args.locale];
  const { locale, now } = args;
  const batches = await db.batch.findMany({
    where: {
      stoneTypeId: args.stoneTypeId,
      ...(args.onlyBatchId ? { id: args.onlyBatchId } : {}),
      ...(rule.value === "showroomBatch" ? { needsCheck: false } : {}),
    },
    // Бронь — как было: старые партии первыми; шоу-рум — свежие первыми.
    orderBy:
      rule.value === "prefixed"
        ? [{ arrivedAt: "asc" }, { id: "asc" }]
        : [{ arrivedAt: "desc" }, { id: "desc" }],
    take: 200,
    select: {
      id: true,
      code: true,
      arrivedAt: true,
      needsCheck: true,
      slabsTotal: true,
      areaTotalM2: true,
      slabsAdjusted: true,
      areaAdjustedM2: true,
      slabsSoldDirect: true,
      areaSoldDirectM2: true,
      lengthMm: true,
      widthMm: true,
      thicknessMm: true,
      stoneType: { select: { name: true } },
      locations: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { block: true, landmark: true, slabsHere: true, batchPatternId: true },
      },
      photos: { orderBy: [{ takenAt: "desc" }, { id: "desc" }], take: 1, select: { id: true } },
      reservations: {
        where: { status: "ACTIVE", targetType: "BATCH_VOLUME" },
        select: { qtySlabs: true, qtyAreaM2: true, expiresAt: true },
      },
      samples: {
        where: { status: "ACTIVE", targetType: "BATCH_VOLUME" },
        select: { qtySlabs: true, qtyAreaM2: true },
      },
    },
  });
  if (batches.length === 0) return [];
  const ids = batches.map((b) => b.id);
  const [remainders, patternStock] = await Promise.all([
    getBatchRemainders(db, ids),
    loadPatternStock(db, ids, now),
  ]);

  const out: PickerUnit[] = [];
  for (const b of batches) {
    const dateTitle = t.batchFrom(formatTashkentDate(b.arrivedAt));
    const photoId = b.photos[0]?.id ?? null;
    const checkBadge: PickerUnit["badges"] = b.needsCheck
      ? [{ label: t.stNeedsCheck, tone: "warning" }]
      : [];
    const checkOff = b.needsCheck && rule.needsCheck !== "allow" ? t.stNeedsCheck : null;
    const pats = patternsOfBatch(patternStock, b.id);

    // Смешанная партия выбирается узором (ТЗ №19): строка на каждый узор.
    if (pats.length > 0 && (rule.value === "prefixed" || rule.value === "showroomBatch")) {
      for (const ps of pats) {
        const hasFree = ps.availableSlabs > 0 || ps.availableAreaM2 > 0.0005;
        if (!hasFree && rule.emptyBatches === "hide") continue;
        // Шоу-рум выделяет плиты: нужен хотя бы один свободный лист.
        if (rule.value === "showroomBatch" && ps.availableSlabs <= 0) continue;
        const free = formatFree(ps.availableSlabs, rule.value === "showroomBatch" ? null : ps.availableAreaM2, locale);
        out.push({
          value: rule.value === "showroomBatch" ? `${b.id}:${ps.id}` : `PATTERN:${ps.id}`,
          kind: "PATTERN",
          id: ps.id,
          stoneTypeId: args.stoneTypeId,
          stoneName: b.stoneType.name,
          title: ps.description,
          subtitle: [
            dateTitle,
            ps.lengthMm != null && ps.widthMm != null
              ? formatGabarit(ps.lengthMm, ps.widthMm, ps.thicknessMm, locale)
              : null,
            free ? t.free(free) : t.freeUnknown,
          ]
            .filter(Boolean)
            .join(" · "),
          place: formatLocationsShort(ps.locations, locale),
          code: null,
          photoId,
          badges: [...checkBadge, ...(hasFree ? [] : [{ label: t.stNoFree, tone: "neutral" as const }])],
          disabledReason: checkOff ?? (hasFree ? null : t.stNoFree),
          freeSlabs: ps.availableSlabs,
          freeAreaM2: ps.availableAreaM2,
          unitAreaM2: ps.unitAreaM2 > 0 ? ps.unitAreaM2 : null,
        });
      }
      continue;
    }

    const raw = freeRemainderFromAggregate(
      {
        slabsTotal: b.slabsTotal,
        areaTotalM2: toNum(b.areaTotalM2),
        slabsAdjusted: b.slabsAdjusted,
        areaAdjustedM2: Number(b.areaAdjustedM2),
        slabsSoldDirect: b.slabsSoldDirect,
        areaSoldDirectM2: Number(b.areaSoldDirectM2),
      },
      remainders.get(b.id) ?? EMPTY_AGGREGATE,
    );
    let freeSlabs = raw.slabsFree;
    let freeAreaM2 = raw.areaFreeM2;
    if (rule.holds) {
      // Та же формула, что подсказка «свободно под бронь» (bron/free-hint).
      const holds = computeBatchVolumeHolds({
        reservations: b.reservations.map((r) => ({
          qtySlabs: r.qtySlabs,
          qtyAreaM2: toNum(r.qtyAreaM2),
          expiresAt: r.expiresAt,
        })),
        samples: b.samples.map((s) => ({ qtySlabs: s.qtySlabs, qtyAreaM2: toNum(s.qtyAreaM2) })),
        now,
      });
      freeSlabs = freeSlabs === null ? null : Math.max(0, freeSlabs - holds.totalSlabs);
      freeAreaM2 = freeAreaM2 === null ? null : Math.max(0, freeAreaM2 - holds.totalAreaM2);
    }
    const hasFree =
      rule.value === "showroomBatch"
        ? freeSlabs === null || freeSlabs > 0
        : (freeSlabs !== null && freeSlabs > 0) || (freeAreaM2 !== null && freeAreaM2 > 0);
    if (!hasFree && rule.emptyBatches === "hide") continue;
    const free = formatFree(freeSlabs, rule.value === "showroomBatch" ? null : freeAreaM2, locale);
    const unitAreaM2 = homogeneousUnitAreaM2({
      lengthMm: b.lengthMm,
      widthMm: b.widthMm,
      slabsTotal: b.slabsTotal,
      areaTotalM2: b.areaTotalM2,
    });
    const gabarit =
      b.lengthMm != null && b.widthMm != null
        ? formatGabarit(b.lengthMm, b.widthMm, toNum(b.thicknessMm), locale)
        : null;
    out.push({
      value: rule.value === "prefixed" ? `BATCH:${b.id}` : b.id,
      kind: "BATCH",
      id: b.id,
      stoneTypeId: args.stoneTypeId,
      stoneName: b.stoneType.name,
      title: dateTitle,
      subtitle: [gabarit, free ? t.free(free) : t.freeUnknown].filter(Boolean).join(" · "),
      place: b.locations.length > 0 ? formatLocationsShort(b.locations, locale) : null,
      code: b.code?.trim() || null,
      photoId,
      badges: checkBadge,
      disabledReason: checkOff,
      freeSlabs,
      freeAreaM2,
      unitAreaM2: unitAreaM2 > 0 ? unitAreaM2 : null,
    });
  }
  return out;
}

function matchesText(u: PickerUnit, q: string): boolean {
  const text = lower(normalizePickerQuery(q));
  if (!text) return true;
  if ([u.title, u.subtitle, u.place ?? ""].some((s) => lower(s).includes(text))) return true;
  // Код ONX партии — точное совпадение (как у плит и кусков).
  const code = normalizeStoneCode(q);
  return code !== null && u.code === code;
}

/**
 * Единицы вида для второго уровня: вкладки по типам (партии / плиты / куски)
 * со счётчиками и одна страница выбранного типа.
 */
export async function loadPickerUnits(
  db: Db,
  args: {
    context: PickerContext;
    stoneTypeId: string;
    kind?: PickerKind | null;
    q?: string;
    offset?: number;
    locale: Locale;
    now?: Date;
  },
): Promise<PickerUnitsPage | null> {
  const rule = ruleOf(args.context);
  const now = args.now ?? new Date();
  const q = normalizePickerQuery(args.q);
  const offset = Math.max(0, Math.floor(args.offset ?? 0));
  const typeRow = await db.stoneType.findFirst({
    where: { id: args.stoneTypeId, isArchived: false },
    select: TYPE_SELECT,
  });
  if (!typeRow) return null;
  const [type] = await decorateTypes(db, args.context, [typeRow], args.locale);

  const slabWhere: Prisma.SlabWhereInput = { stoneTypeId: typeRow.id, ...unitWhere(rule), ...slabSearchWhere(q) };
  const pieceWhere: Prisma.PieceWhereInput = { stoneTypeId: typeRow.id, ...unitWhere(rule), ...pieceSearchWhere(q) };

  const [batchUnitsAll, slabCount, pieceCount] = await Promise.all([
    rule.kinds.includes("batch")
      ? loadBatchUnits(db, { context: args.context, stoneTypeId: typeRow.id, locale: args.locale, now })
      : Promise.resolve([] as PickerUnit[]),
    rule.kinds.includes("slab") ? db.slab.count({ where: slabWhere }) : Promise.resolve(0),
    rule.kinds.includes("piece") ? db.piece.count({ where: pieceWhere }) : Promise.resolve(0),
  ]);
  const batchUnits = batchUnitsAll.filter((u) => matchesText(u, q));
  const counts: Record<PickerKind, number> = {
    batch: batchUnits.length,
    slab: slabCount,
    piece: pieceCount,
  };
  const kinds = rule.kinds.map((kind) => ({ kind, count: counts[kind] }));
  // Вкладка по умолчанию — первая непустая (порядок контекста).
  const requested = args.kind && rule.kinds.includes(args.kind) ? args.kind : null;
  const kind = requested ?? kinds.find((k) => k.count > 0)?.kind ?? rule.kinds[0] ?? null;

  let items: PickerUnit[] = [];
  let nextOffset: number | null = null;
  if (kind === "batch") {
    const page = pageOf(batchUnits, offset);
    items = page.items;
    nextOffset = page.nextOffset;
  } else if (kind === "slab") {
    // «Плита №2» раньше «№10»: ORDER BY label в БД — строковый («№1, №10, №2»),
    // поэтому порядок страницы считаем по лёгкой выборке id+label, а полные
    // строки грузим только для страницы.
    const order = await db.slab.findMany({
      where: slabWhere,
      select: { id: true, label: true, needsCheck: true },
    });
    const pageIds = orderSlabsForPicking(order)
      .slice(offset, offset + PICKER_PAGE_SIZE)
      .map((s) => s.id);
    const found = await db.slab.findMany({ where: { id: { in: pageIds } }, select: SLAB_SELECT });
    const byId = new Map(found.map((s) => [s.id, s]));
    const rows = pageIds.flatMap((id) => {
      const s = byId.get(id);
      return s ? [s] : [];
    });
    items = rows.map((s) => slabUnit(args.context, s, args.locale));
    const next = offset + rows.length;
    nextOffset = next < slabCount ? next : null;
  } else if (kind === "piece") {
    const rows = await db.piece.findMany({
      where: pieceWhere,
      orderBy: [{ needsCheck: "asc" }, { id: "asc" }],
      skip: offset,
      take: PICKER_PAGE_SIZE,
      select: PIECE_SELECT,
    });
    items = rows.map((p) => pieceUnit(args.context, p, args.locale));
    const next = offset + rows.length;
    nextOffset = next < pieceCount ? next : null;
  }
  return { type, kinds, kind, items, nextOffset };
}

/** Один вид по id (для «Недавних» и предвыбора из ссылки). */
export async function loadPickerType(
  db: Db,
  args: { context: PickerContext; stoneTypeId: string; locale: Locale },
): Promise<PickerType | null> {
  const row = await db.stoneType.findFirst({
    where: { id: args.stoneTypeId, isArchived: false },
    select: TYPE_SELECT,
  });
  if (!row) return null;
  return (await decorateTypes(db, args.context, [row], args.locale))[0];
}

/**
 * Единица по значению поля («SLAB:<id>», «BATCH:<id>», «<batchId>:<patternId>»…)
 * в правилах контекста — предвыбор из глубокой ссылки и «похожие» в брони.
 * Не выбираемо здесь → null (форма открывается как обычно).
 */
export async function resolvePickerUnit(
  db: Db,
  args: { context: PickerContext; value: string; locale: Locale; now?: Date },
): Promise<PickerUnit | null> {
  const rule = ruleOf(args.context);
  const now = args.now ?? new Date();
  const raw = args.value.trim();
  if (!raw) return null;
  let kind: "SLAB" | "PIECE" | "BATCH" | "PATTERN";
  let id: string;
  if (rule.value === "showroomBatch") {
    kind = "BATCH";
    id = raw.split(":", 1)[0];
  } else if (rule.value === "prefixed") {
    const i = raw.indexOf(":");
    if (i <= 0) return null;
    const k = raw.slice(0, i);
    if (k !== "SLAB" && k !== "PIECE" && k !== "BATCH" && k !== "PATTERN") return null;
    kind = k;
    id = raw.slice(i + 1);
  } else {
    kind = rule.kinds[0] === "slab" ? "SLAB" : rule.kinds[0] === "piece" ? "PIECE" : "BATCH";
    id = raw;
  }
  if (!id) return null;

  if (kind === "SLAB") {
    if (!rule.kinds.includes("slab")) return null;
    const s = await db.slab.findFirst({
      where: { id, ...unitWhere(rule), stoneType: { isArchived: false } },
      select: SLAB_SELECT,
    });
    return s ? slabUnit(args.context, s, args.locale) : null;
  }
  if (kind === "PIECE") {
    if (!rule.kinds.includes("piece")) return null;
    const p = await db.piece.findFirst({
      where: { id, ...unitWhere(rule), stoneType: { isArchived: false } },
      select: PIECE_SELECT,
    });
    return p ? pieceUnit(args.context, p, args.locale) : null;
  }
  if (!rule.kinds.includes("batch")) return null;
  let batchId = id;
  if (kind === "PATTERN") {
    const pat = await db.batchPattern.findUnique({ where: { id }, select: { batchId: true } });
    if (!pat) return null;
    batchId = pat.batchId;
  }
  const batch = await db.batch.findFirst({
    where: { id: batchId, stoneType: { isArchived: false } },
    select: { stoneTypeId: true },
  });
  if (!batch) return null;
  const units = await loadBatchUnits(db, {
    context: args.context,
    stoneTypeId: batch.stoneTypeId,
    locale: args.locale,
    now,
    onlyBatchId: batchId,
  });
  const exact = units.find((u) => u.value === raw);
  if (exact) return exact.disabledReason ? null : exact;
  // «<batchId>» партии с узорами (шоу-рум) — первый узор со свободными плитами.
  if (rule.value === "showroomBatch" && !raw.includes(":")) {
    return units.find((u) => u.value.startsWith(`${batchId}:`) && !u.disabledReason) ?? null;
  }
  return null;
}

export interface PickerCodeHit {
  type: PickerType;
  /** Единица, если код — плиты / куска / партии / узора и её можно выбрать здесь. */
  unit: PickerUnit | null;
  /** Что за код (для форм, которые сами выбирают цель: продажа). */
  target: { kind: "STONE_TYPE" | "BATCH" | "PATTERN" | "SLAB" | "PIECE"; id: string };
  /**
   * Подпись найденной единицы для строки «по коду» («Плита №3 · 276×148 см ·
   * ONX-…»); null — код самого вида. Есть и там, где единицу выбирает форма.
   */
  targetLabel: string | null;
}

/** Подпись единицы, найденной по коду (плита — тем же slabName, что в списках). */
async function codeTargetLabel(
  db: Db,
  target: PickerCodeHit["target"],
  code: string,
  locale: Locale,
): Promise<string | null> {
  const t = dict[locale];
  if (target.kind === "SLAB") {
    const s = await db.slab.findUnique({ where: { id: target.id }, select: SLAB_NAME_SELECT });
    return s ? slabName(s, locale) : null;
  }
  if (target.kind === "PIECE") {
    const p = await db.piece.findUnique({
      where: { id: target.id },
      select: { kind: true, boundingLengthMm: true, boundingWidthMm: true },
    });
    if (!p) return null;
    return [
      t.pieceKind[p.kind] ?? p.kind,
      formatGabarit(p.boundingLengthMm, p.boundingWidthMm, null, locale),
      code,
    ].join(" · ");
  }
  if (target.kind === "PATTERN") {
    const pat = await db.batchPattern.findUnique({ where: { id: target.id }, select: { description: true } });
    return pat ? [pat.description, code].filter(Boolean).join(" · ") : null;
  }
  if (target.kind === "BATCH") {
    const b = await db.batch.findUnique({ where: { id: target.id }, select: { arrivedAt: true } });
    return b ? `${t.batchFrom(formatTashkentDate(b.arrivedAt))} · ${code}` : null;
  }
  return null;
}

/** Скан QR / код ONX → вид и (если можно) сама единица. */
export async function resolvePickerCode(
  db: Db,
  args: { context: PickerContext; code: string; locale: Locale; now?: Date },
): Promise<PickerCodeHit | null> {
  const hit = await findByCode(db, args.code);
  if (!hit) return null;
  const rule = ruleOf(args.context);
  const scoped = await db.stoneType.findFirst({
    where: { AND: [{ id: hit.stoneTypeId }, typeScopeWhere(args.context)] },
    select: TYPE_SELECT,
  });
  if (!scoped) return null;
  const [type] = await decorateTypes(db, args.context, [scoped], args.locale);
  const target: PickerCodeHit["target"] =
    hit.kind === "SLAB" && hit.ids.slabId
      ? { kind: "SLAB", id: hit.ids.slabId }
      : hit.kind === "PIECE" && hit.ids.pieceId
        ? { kind: "PIECE", id: hit.ids.pieceId }
        : hit.kind === "PATTERN" && hit.ids.batchPatternId
          ? { kind: "PATTERN", id: hit.ids.batchPatternId }
          : hit.kind === "BATCH" && hit.ids.batchId
            ? { kind: "BATCH", id: hit.ids.batchId }
            : { kind: "STONE_TYPE", id: hit.stoneTypeId };
  let unit: PickerUnit | null = null;
  if (target.kind !== "STONE_TYPE" && rule.kinds.length > 0) {
    const value =
      rule.value === "prefixed"
        ? `${target.kind}:${target.id}`
        : rule.value === "showroomBatch"
          ? target.kind === "PATTERN" && hit.ids.batchId
            ? `${hit.ids.batchId}:${target.id}`
            : target.id
          : target.id;
    const kindOk =
      (target.kind === "SLAB" && rule.kinds.includes("slab")) ||
      (target.kind === "PIECE" && rule.kinds.includes("piece")) ||
      ((target.kind === "BATCH" || target.kind === "PATTERN") && rule.kinds.includes("batch"));
    if (kindOk) {
      unit = await resolvePickerUnit(db, { context: args.context, value, locale: args.locale, now: args.now });
    }
  }
  return { type, unit, target, targetLabel: await codeTargetLabel(db, target, hit.code, args.locale) };
}
