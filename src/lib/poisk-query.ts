// W1-B — «Поиск камня» vidlar sahifasi: SQL-sahifalash va JS «наличие» filtri
// BITTA joyda, kelishilgan holda.
//
// MUAMMO (page.tsx:95-129 + :256-258 HEAD holatida): SQL `take: PAGE_SIZE + 1`
// filtrdan OLDIN ishlaydi, «наличие» filtri esa (`types.filter(t => t.hasAvailability)`)
// keyin — JS'da. Natijada bo'sh so'rov + o'lchamsiz holatda sahifa 30 ta emas, 7 ta
// yoki 0 ta qator ko'rsatishi mumkin, «Показать ещё» esa baribir turadi
// («Ничего не найдено.» + «Показать ещё» — yolg'on juftlik).
//
// MUHIM (adversarial verifikatsiya xulosasi): HEAD'dagi `nextCursor` XATO EMAS.
// `StoneType.name` @unique (schema.prisma:122), kursor XOM (filtrlanmagan) kesimning
// oxirgi qatoridir — shuning uchun sahifalash monoton va yo'qotishsiz. Bu modul
// o'sha xususiyatni SAQLAYDI: kursor doim skan QILINGAN (consumed) xom qatorlarning
// oxirgisi. Sahifa to'lganda skan aynan o'sha qatorda TO'XTAYDI, shuning uchun
// «oxirgi skan qilingan xom qator» = «oxirgi ko'rinadigan qator» — orasida
// o'tkazib yuboriladigan qator BO'LMAYDI (invariant pastda).
//
// Strategiya (B) — «to'lguncha o'qish» (fetch-until-filled), qattiq chegara bilan.
// (A) — «наличие»ni SQL'ga surish — ISBOTLAB BO'LMAYDI, sabablari:
//   1. hasAvailability `slabsTotalSum > 0` ni tekshiradi, bu partiyalar bo'yicha
//      YIG'INDI; freeRemainderFromAggregate (batch-remainders.ts:90-97) nol bilan
//      CHEGARALAMAYDI → slabsFree manfiy bo'lishi mumkin. Demak `Σ > 0` ni
//      `EXISTS(batch: free > 0)` ga ajratib bo'lmaydi: {+2, −3} → Σ = −1 (false),
//      EXISTS → true. Ular AYNAN BIR XIL to'plam bermaydi.
//   2. areaFreeM2 null-maydonli plitalar uchun `areaTotalM2 / slabsTotal` o'rtacha
//      fallback'ini ishlatadi (batch-remainders.ts:102-105) — JS IEEE-754 bo'linishi
//      Postgres NUMERIC arifmetikasi bilan `> 0` chegarasida mos kelishi
//      kafolatlanmagan.
//   3. Prisma query API relatsiya bo'yicha HISOBLANGAN agregat ustidan filtrlay
//      olmaydi; `$queryRaw` kerak bo'lardi, uni esa tekshirib bo'lmaydi
//      (DATABASE_URL = prod, ulanish taqiqlangan).
// Shuning uchun (B): «наличие» predikati AYNAN bugungi JS kodi (page.tsx:231-235)
// bo'lib qoladi, faqat u endi sahifa to'lguncha takrorlanadigan skan ichida turadi.
import type { Prisma, PrismaClient } from "@prisma/client";
import { specFilterWhere, type StoneApplicationCode } from "./stone-specs";
import { materialWhere } from "./poisk-search";
import type { Locale } from "@/lib/i18n/locale";
import poisk from "@/i18n/poisk";
import type {
  BatchRemainderAggregate,
  BatchReservationHold,
} from "./batch-remainders";
import {
  EMPTY_AGGREGATE,
  EMPTY_HOLD,
  freeRemainderFromAggregate,
  getBatchRemainders,
  getBatchReservationHolds,
} from "./batch-remainders";
import type { PatternStock } from "./pattern-stock";
import { splitBatchByPatterns } from "./pattern-stock";
import { formatDim, formatThickness, thicknessToNumber } from "./dimensions";

/**
 * Bitta chaqiruvda DB'dan o'qiladigan vid qatorlarining QATTIQ chegarasi
 * (strategiya (B) talab qiladigan bound). Chegaraga yetilganda skan to'xtaydi va
 * natija `truncated: true` bilan qaytadi — shu paytgacha topilgani ko'rsatiladi,
 * kursor esa oxirgi o'qilgan qatorda qoladi (hech narsa o'tkazib yuborilmaydi).
 *
 * Nega 1000: /poisk arxivlanmagan vidlar bo'yicha ishlaydi. Katalogda 1000 tadan
 * kam arxivlanmagan vid bo'lsa — chegaraga UMUMAN yetib bo'lmaydi (skan avval
 * tugaydi), ya'ni bu masshtabda modul so'zsiz to'liq sahifa yoki halol
 * «oxirgi sahifa» beradi.
 */
export const POISK_MAX_SCAN_ROWS = 1000;

/** Prisma Decimal — runtime'da import qilinmaydi, struktura bo'yicha. */
type DecimalLike = { toString(): string };

/** Prisma Decimal | null → number | null (page.tsx:60-62 bilan bir xil). */
function toNum(d: DecimalLike | null): number | null {
  return d === null ? null : Number(d.toString());
}

/** /poisk kartochkasi uchun kerakli partiya maydonlari (page.tsx:110-123). */
export interface PoiskBatchRow {
  id: string;
  slabsTotal: number | null;
  areaTotalM2: DecimalLike | null;
  slabsAdjusted: number;
  areaAdjustedM2: DecimalLike;
  slabsSoldDirect: number;
  areaSoldDirectM2: DecimalLike;
  _count: { patterns: number };
  /** ТЗ №19 C3: формат плиты однородной партии, см (optional — старые фикстуры). */
  lengthMm?: number | null;
  widthMm?: number | null;
  thicknessMm?: DecimalLike | number | null;
}

/**
 * ТЗ №19 C3: свободно по ОДНОЙ партии (формула §3 − брони, не ниже 0).
 * null — величина у партии не ведётся (slabsTotal / areaTotalM2 = null).
 */
export interface BatchAvailable {
  batchId: string;
  slabs: number | null;
  areaM2: number | null;
  /**
   * F1: свободно партии по §3 ДО броней и брони партии — нужны, чтобы
   * разложить смешанную партию на узоры + «не разнесено» (splitBatchByPatterns).
   * Optional: каталог и старые фикстуры строят BatchAvailable без них.
   */
  free?: { slabs: number | null; areaM2: number | null };
  held?: { slabs: number; areaM2: number };
}

/** F1: остаток вида, не разнесённый по узорам (после броней). */
export interface UnassignedStock {
  slabs: number;
  areaM2: number;
}

/** /poisk kartochkasi uchun kerakli vid maydonlari (page.tsx:105-124). */
export interface PoiskStoneTypeRow {
  id: string;
  /** ТЗ №20 G — постоянный код вида (optional — старые фикстуры). */
  code?: string;
  name: string;
  rockType: string;
  color: string | null;
  /** Правка 9 — «Применение» (пусто → подсветка «нет применения»). */
  applications?: string[];
  batches: PoiskBatchRow[];
}

/**
 * Bitta vid kartochkasining tayyor ma'lumotlari — page.tsx:237-253 qaytaradigan
 * obyekt bilan MAYDONMA-MAYDON bir xil (o'sha nomlar, o'sha semantika).
 */
export interface PoiskTypeRow {
  st: PoiskStoneTypeRow;
  slabsTotalSum: number;
  slabsFreeSum: number;
  reservedSlabsSum: number;
  slabsKnown: boolean;
  slabsUnknown: boolean;
  areaTotalSum: number;
  areaFreeSum: number;
  reservedAreaSum: number;
  areaKnown: boolean;
  areaUnknown: boolean;
  countedSlabs: number;
  countedPieces: number;
  patternsCount: number;
  hasAvailability: boolean;
  /**
   * §3 remainder went negative (before display clamp) — data inconsistency.
   * UI shows «требует проверки»; free numbers stay clamped ≥ 0.
   */
  remainderNegative: boolean;
  /** ТЗ №19 C3: свободно по каждой партии вида (порядок st.batches). */
  batchStock: BatchAvailable[];
  /**
   * F1: плиты/м² смешанных партий вне узоров (после броней). Ставит
   * reconcileTypeWithPatterns; нет поля — партий с узорами нет.
   */
  unassigned?: UnassignedStock;
}

export interface FetchPoiskTypesPageArgs {
  /** Material so'rovi (вид/тип/цвет). Bo'sh satr = filtr yo'q. */
  q: string;
  /** Gabarit (l va w ikkalasi ham berilgan) — page.tsx:88 `hasDims`. */
  hasDims: boolean;
  /** Keyset kursori: `name > after`. Bo'sh satr = birinchi sahifa. */
  after: string;
  /** Bitta sahifadagi KO'RINADIGAN vidlar soni (page.tsx PAGE_SIZE). */
  pageSize: number;
  /** Bron muddatini tekshirish momenti (page.tsx:137 `now`). */
  now?: Date;
  /** Strategiya (B) chegarasi — test uchun pasaytiriladi. */
  maxScanRows?: number;
  /** Тендер ТЗ T-03 — тег / применение (пусто — без фильтра). */
  spec?: PoiskSpecFilter;
}

export interface PoiskTypesPage {
  /**
   * Ko'rsatiladigan vidlar. Invariant: `hasMore === true && truncated === false`
   * bo'lsa — uzunligi AYNAN `pageSize` (qisqa sahifa + «Показать ещё» mumkin emas).
   */
  types: PoiskTypeRow[];
  /**
   * `nextCursor`dan KEYIN yana kamida bitta XOM (filtrlanmagan) vid qatori bormi.
   * Semantika HEAD bilan bir xil — xom qatorlar bo'yicha, ko'rinadiganlar bo'yicha emas.
   */
  hasMore: boolean;
  /**
   * Keyingi sahifa boshlanadigan nuqta — skan QILINGAN (consumed) xom qatorlarning
   * OXIRGISINING `name`i. Ko'rinadigan qatordan olinmaydi (u xom kesimning oxiridan
   * oldin bo'lsa, oradagi qatorlar qayta-qayta o'qilaverardi).
   *
   * INVARIANT: `nextCursor !== null` ⟺ `hasMore === true` (HEAD, page.tsx:129 kabi).
   * Bu MAJBURIY: «Показать ещё» bloki (page.tsx:526) `hasMore`ga emas, aynan
   * `nextCursor`ga qaraydi — null bo'lmagan kursor + hasMore=false «o'lik» havola
   * bo'lardi.
   */
  nextCursor: string | null;
  /** Shu chaqiruvda DB'dan o'qilgan XOM vid qatorlari soni (≤ maxScanRows). */
  scannedRows: number;
  /**
   * `true` → sahifa to'lmasidan skan chegarasi (maxScanRows) tugadi. Bu YAGONA
   * holatda `types.length < pageSize` va `hasMore === true` birga bo'lishi mumkin.
   */
  truncated: boolean;
}

/**
 * Vidlar so'rovining `where`i — page.tsx:96-102 bilan AYNAN bir xil manba.
 * Alohida eksport: /poisk sahifasi va bu modul bir xil filtrni ishlatishini test
 * qatorma-qator tekshira oladi (drift yo'q).
 */
export function poiskTypesWhere(q: string, after: string, spec?: PoiskSpecFilter) {
  // Тендер ТЗ T-03 — тег / применение; без фильтра where прежний (тест).
  const sw = spec ? specFilterWhere(spec) : null;
  return {
    isArchived: false,
    ...(materialWhere(q) ?? {}),
    ...(after ? { name: { gt: after } } : {}),
    ...(sw ? { AND: sw.AND as Prisma.StoneTypeWhereInput[] } : {}),
  };
}

/** Тендер ТЗ T-03 — фильтр видов по тегу (имя) и применению. */
export interface PoiskSpecFilter {
  tag?: string;
  app?: StoneApplicationCode | "";
}

/** Xom vid qatorlarini kursor bo'yicha o'qiydi (page.tsx:95-125 so'rovi). */
async function fetchTypeRows(
  db: PrismaClient,
  q: string,
  after: string,
  take: number,
  spec?: PoiskSpecFilter,
): Promise<PoiskStoneTypeRow[]> {
  return db.stoneType.findMany({
    where: poiskTypesWhere(q, after, spec),
    orderBy: { name: "asc" },
    take,
    select: {
      id: true,
      code: true,
      name: true,
      rockType: true,
      color: true,
      applications: true,
      batches: {
        orderBy: { arrivedAt: "asc" },
        select: {
          id: true,
          slabsTotal: true,
          areaTotalM2: true,
          slabsAdjusted: true,
          areaAdjustedM2: true,
          slabsSoldDirect: true,
          areaSoldDirectM2: true,
          // ТЗ №19 C3 — формат плиты однородной партии (строки по форматам).
          lengthMm: true,
          widthMm: true,
          thicknessMm: true,
          // ТЗ №3 / §4 — сколько узор-подгрупп в партии (индикатор «раскрыть»).
          _count: { select: { patterns: true } },
        },
      },
    },
  });
}

/** `cursor`dan keyin yana xom qator bormi (bitta yengil so'rov). */
async function hasTypeAfter(
  db: PrismaClient,
  q: string,
  cursor: string,
  spec?: PoiskSpecFilter,
): Promise<boolean> {
  const row = await db.stoneType.findFirst({
    where: poiskTypesWhere(q, cursor, spec),
    orderBy: { name: "asc" },
    select: { id: true },
  });
  return row !== null;
}

/**
 * SOF funksiya: xom vid qatorlari + agregatlar → kartochka qatorlari.
 * Mantiq page.tsx:172-254 dan QATORMA-QATOR ko'chirilgan — jumladan
 * `hasAvailability` ta'rifi (page.tsx:231-235). Uni QAYTA TA'RIFLAMANG:
 * bron (holds) `hasAvailability`ga TA'SIR QILMAYDI — u bronlardan OLDINGI
 * jamiga qaraydi; holds faqat ko'rsatiladigan «свободно / в брони» raqamlarига.
 */
export function buildTypeRows(
  rows: readonly PoiskStoneTypeRow[],
  remainders: ReadonlyMap<string, BatchRemainderAggregate>,
  holds: ReadonlyMap<string, BatchReservationHold>,
  slabCountMap: ReadonlyMap<string, number>,
  pieceCountMap: ReadonlyMap<string, number>,
): PoiskTypeRow[] {
  return rows.map((st) => {
    let slabsTotalSum = 0;
    let reservedSlabsSum = 0;
    let slabsKnown = false;
    let slabsUnknown = false;
    let areaTotalSum = 0;
    let reservedAreaSum = 0;
    let areaKnown = false;
    let areaUnknown = false;
    let remainderNegative = false;
    const batchStock: BatchAvailable[] = [];
    for (const b of st.batches) {
      const agg = remainders.get(b.id) ?? EMPTY_AGGREGATE;
      const hold = holds.get(b.id) ?? EMPTY_HOLD;
      const free = freeRemainderFromAggregate(
        {
          slabsTotal: b.slabsTotal,
          areaTotalM2: toNum(b.areaTotalM2),
          slabsAdjusted: b.slabsAdjusted,
          areaAdjustedM2: Number(b.areaAdjustedM2),
          slabsSoldDirect: b.slabsSoldDirect,
          areaSoldDirectM2: Number(b.areaSoldDirectM2),
        },
        agg,
      );
      if (free.slabsFree === null) slabsUnknown = true;
      else {
        slabsKnown = true;
        if (free.slabsFree < 0) remainderNegative = true;
        slabsTotalSum += free.slabsFree;
        reservedSlabsSum += hold.reservedSlabs;
      }
      if (free.areaFreeM2 === null) areaUnknown = true;
      else {
        areaKnown = true;
        if (free.areaFreeM2 < 0) remainderNegative = true;
        areaTotalSum += free.areaFreeM2;
        reservedAreaSum += hold.reservedAreaM2;
      }
      batchStock.push(availableFromFree(b.id, free, hold));
    }

    // Erkin = max(0, jami − band) — invariant buzilsa ham manfiy ko'rsatilmaydi.
    const unclampedSlabs = slabsTotalSum - reservedSlabsSum;
    const unclampedArea = areaTotalSum - reservedAreaSum;
    if (slabsKnown && unclampedSlabs < 0) remainderNegative = true;
    if (areaKnown && unclampedArea < 0) remainderNegative = true;
    const slabsFreeSum = Math.max(0, unclampedSlabs);
    const areaFreeSum = Math.max(0, unclampedArea);

    // needsCheck birliklari sonlarga KIRMAYDI (TZ §7.4), lekin naliche summasida.
    const countedSlabs = slabCountMap.get(st.id) ?? 0;
    const countedPieces = pieceCountMap.get(st.id) ?? 0;

    // ТЗ №3 / §4 — узор-подгрупп по всем партиям вида (B2C: «раскрыть узоры»).
    const patternsCount = st.batches.reduce(
      (sum, b) => sum + b._count.patterns,
      0,
    );

    const hasAvailability =
      slabsTotalSum > 0 ||
      areaTotalSum > 0 ||
      countedSlabs > 0 ||
      countedPieces > 0;

    return {
      st,
      slabsTotalSum,
      slabsFreeSum,
      reservedSlabsSum,
      slabsKnown,
      slabsUnknown,
      areaTotalSum,
      areaFreeSum,
      reservedAreaSum,
      areaKnown,
      areaUnknown,
      countedSlabs,
      countedPieces,
      patternsCount,
      hasAvailability,
      remainderNegative,
      batchStock,
    };
  });
}

/** Свободно партии после броней, не ниже 0 (как «свободно» карточки вида). */
function availableFromFree(
  batchId: string,
  free: { slabsFree: number | null; areaFreeM2: number | null },
  hold: BatchReservationHold,
): BatchAvailable {
  return {
    batchId,
    slabs:
      free.slabsFree === null
        ? null
        : Math.max(0, free.slabsFree - hold.reservedSlabs),
    areaM2:
      free.areaFreeM2 === null
        ? null
        : Math.max(0, free.areaFreeM2 - hold.reservedAreaM2),
    free: { slabs: free.slabsFree, areaM2: free.areaFreeM2 },
    held: { slabs: hold.reservedSlabs, areaM2: hold.reservedAreaM2 },
  };
}

/** Поля партии для формулы §3 (подмножество PoiskBatchRow). */
export type BatchCountersRow = Pick<
  PoiskBatchRow,
  | "id"
  | "slabsTotal"
  | "areaTotalM2"
  | "slabsAdjusted"
  | "areaAdjustedM2"
  | "slabsSoldDirect"
  | "areaSoldDirectM2"
>;

/**
 * ТЗ №19 C2: свободно по партиям (однородным) для выдачи «по размеру» — те же
 * агрегаты и брони, что у карточки вида (getBatchRemainders + holds), два
 * SQL-запроса на весь набор, без N+1.
 */
export async function loadBatchAvailability(
  db: PrismaClient,
  batches: readonly BatchCountersRow[],
  now: Date = new Date(),
): Promise<Map<string, BatchAvailable>> {
  const out = new Map<string, BatchAvailable>();
  if (batches.length === 0) return out;
  const ids = batches.map((b) => b.id);
  const [remainders, holds] = await Promise.all([
    getBatchRemainders(db, ids),
    getBatchReservationHolds(db, ids, now),
  ]);
  for (const b of batches) {
    const free = freeRemainderFromAggregate(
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
    out.set(b.id, availableFromFree(b.id, free, holds.get(b.id) ?? EMPTY_HOLD));
  }
  return out;
}

// ───────────── ТЗ №19 C3 — строки по форматам в карточке вида ─────────────

/**
 * Узор для сводки форматов (подмножество PatternStock — тест без БД).
 * slabsFree / areaFreeM2 / hold нужны только для includeUnassigned.
 */
export type FormatPatternStock = Pick<
  PatternStock,
  "batchId" | "lengthMm" | "widthMm" | "thicknessMm" | "availableSlabs"
> &
  Partial<Pick<PatternStock, "slabsFree" | "areaFreeM2" | "hold" | "areaShortSlabs">>;

/**
 * ТЗ №21 А1 + F1 — итог вида в карточке Поиска («плит ~N», «≈ M м²»).
 * Партия с узорами = свободно узоров + «не разнесено по узорам»
 * (splitBatchByPatterns — один расчёт с карточкой камня и каталогом). Раньше
 * итог ЗАМЕНЯЛСЯ суммой узоров, и плиты вне узоров пропадали (Травертин:
 * 6 вместо 38), хотя каталог их считал. Теперь, пока Σ узоров ≤ партии,
 * итог Поиска = итог каталога (без выделенных плит — они строкой «отдельных
 * плит»). Брони — как раньше: партийные снимаются с итога вида один раз.
 * Остаток вне узоров возвращается в `unassigned` (строка в карточке).
 * Партии без узоров не меняются.
 */
export type ReconcilePatternStock = Pick<
  PatternStock,
  "batchId" | "slabsFree" | "areaFreeM2" | "hold" | "areaShortSlabs"
>;

export function reconcileTypeWithPatterns<
  T extends Pick<
    PoiskTypeRow,
    | "batchStock"
    | "slabsFreeSum"
    | "areaFreeSum"
    | "slabsTotalSum"
    | "areaTotalSum"
    | "reservedSlabsSum"
    | "reservedAreaSum"
  >,
>(
  t: T,
  patternStock: ReadonlyMap<string, ReconcilePatternStock>,
): T & { unassigned?: UnassignedStock } {
  const byBatch = new Map<string, ReconcilePatternStock[]>();
  for (const p of patternStock.values()) {
    const arr = byBatch.get(p.batchId) ?? [];
    arr.push(p);
    byBatch.set(p.batchId, arr);
  }
  if (!t.batchStock.some((s) => byBatch.has(s.batchId))) return t;

  let slabsDelta = 0;
  let areaDelta = 0;
  let reservedSlabsDelta = 0;
  let reservedAreaDelta = 0;
  const unassigned: UnassignedStock = { slabs: 0, areaM2: 0 };
  const batchStock = t.batchStock.map((s): BatchAvailable => {
    const pats = byBatch.get(s.batchId);
    if (!pats) return s;
    // Без free/held (старые вызовы) — свободно = доступно, броней нет.
    const free = s.free ?? { slabs: s.slabs, areaM2: s.areaM2 };
    const held = s.held ?? { slabs: 0, areaM2: 0 };
    const split = splitBatchByPatterns({ batchFree: free, batchHold: held, patterns: pats });
    // buildTypeRows уже сложил §3 партии (и её брони), если величина ведётся.
    if (free.slabs !== null) slabsDelta += split.totalFree.slabs - free.slabs;
    else {
      slabsDelta += split.totalFree.slabs;
      reservedSlabsDelta += held.slabs;
    }
    if (free.areaM2 !== null) areaDelta += split.totalFree.areaM2 - free.areaM2;
    else {
      areaDelta += split.totalFree.areaM2;
      reservedAreaDelta += held.areaM2;
    }
    unassigned.slabs += split.unassignedAvailable.slabs;
    unassigned.areaM2 += split.unassignedAvailable.areaM2;
    return {
      batchId: s.batchId,
      slabs: split.available.slabs,
      areaM2: split.available.areaM2,
      free: { slabs: split.totalFree.slabs, areaM2: split.totalFree.areaM2 },
      held,
    };
  });
  const slabsTotalSum = t.slabsTotalSum + slabsDelta;
  const areaTotalSum = t.areaTotalSum + areaDelta;
  const reservedSlabsSum = t.reservedSlabsSum + reservedSlabsDelta;
  const reservedAreaSum = t.reservedAreaSum + reservedAreaDelta;
  return {
    ...t,
    batchStock,
    slabsTotalSum,
    areaTotalSum,
    reservedSlabsSum,
    reservedAreaSum,
    slabsFreeSum: Math.max(0, slabsTotalSum - reservedSlabsSum),
    areaFreeSum: Math.max(0, areaTotalSum - reservedAreaSum),
    unassigned,
  };
}

/**
 * F1: «не разнесено по узорам — 32 пл. · 182,2 м²» (только ненулевые части);
 * нечего показать → null (строку не рисуем).
 */
export function formatUnassignedLine(
  u: UnassignedStock | null | undefined,
  locale: Locale = "ru",
): string | null {
  if (!u) return null;
  const t = poisk[locale] ?? poisk.ru;
  const parts: string[] = [];
  if (u.slabs > 0) parts.push(t.slabsAbbr(u.slabs));
  if (u.areaM2 >= 0.05) parts.push(t.areaM2(UNASSIGNED_M2_FMT.format(u.areaM2)));
  return parts.length > 0 ? t.unassignedPatterns(parts.join(" · ")) : null;
}

/** м² как в карточке Поиска (page.tsx m2Fmt). */
const UNASSIGNED_M2_FMT = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

/** Один формат плиты вида: L×W×T (null — не указан) и свободных плит. */
export interface TypeFormatEntry {
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  slabs: number;
}

/**
 * ТЗ №19 C3: свободные плиты вида по форматам. Формат — габарит узора (у
 * партии с узорами; пустое поле узора → поле партии), у однородной партии —
 * габарит партии. Количество — свободно после броней/образцов: узор — из
 * pattern-stock (availableSlabs), партия — batchStock. Порядок — первое
 * появление (партии по приходу, узоры по приёмке). Нули не показываем.
 *
 * L1 — includeUnassigned (каталог): остаток смешанной партии вне узоров
 * (splitBatchByPatterns, «не разнесено по узорам» Поиска) идёт форматом самой
 * партии — Σ форматов = итог вида Поиска. В Поиске он — отдельной строкой
 * (formatUnassignedLine), поэтому там флаг не ставится.
 */
export function typeFormatSummary(
  batches: readonly Pick<
    PoiskBatchRow,
    "id" | "lengthMm" | "widthMm" | "thicknessMm"
  >[],
  batchStock: readonly BatchAvailable[],
  patternStock: ReadonlyMap<string, FormatPatternStock>,
  opts: { includeUnassigned?: boolean } = {},
): TypeFormatEntry[] {
  const patternsByBatch = new Map<string, FormatPatternStock[]>();
  for (const p of patternStock.values()) {
    const arr = patternsByBatch.get(p.batchId) ?? [];
    arr.push(p);
    patternsByBatch.set(p.batchId, arr);
  }
  const freeByBatch = new Map(batchStock.map((s) => [s.batchId, s.slabs]));
  const stockByBatch = new Map(batchStock.map((s) => [s.batchId, s]));

  const byKey = new Map<string, TypeFormatEntry>();
  const add = (
    L: number | null,
    W: number | null,
    T: number | null,
    slabs: number | null,
  ) => {
    if (slabs === null || slabs <= 0) return;
    const key = `${L ?? ""}×${W ?? ""}×${T ?? ""}`;
    const cur = byKey.get(key);
    if (cur) cur.slabs += slabs;
    else byKey.set(key, { lengthMm: L, widthMm: W, thicknessMm: T, slabs });
  };

  for (const b of batches) {
    const bL = b.lengthMm ?? null;
    const bW = b.widthMm ?? null;
    const bT = thicknessToNumber(b.thicknessMm);
    const pats = patternsByBatch.get(b.id);
    if (pats && pats.length > 0) {
      for (const p of pats) {
        add(p.lengthMm ?? bL, p.widthMm ?? bW, p.thicknessMm ?? bT, p.availableSlabs);
      }
      const s = stockByBatch.get(b.id);
      if (opts.includeUnassigned && s) {
        add(bL, bW, bT, unassignedSlabsOf(s, pats));
      }
    } else {
      add(bL, bW, bT, freeByBatch.get(b.id) ?? null);
    }
  }
  return [...byKey.values()];
}

/**
 * Плиты партии вне узоров после броней (splitBatchByPatterns — тот же расчёт,
 * что reconcileTypeWithPatterns). Узор без slabsFree/areaFreeM2/hold → 0.
 */
function unassignedSlabsOf(
  s: BatchAvailable,
  pats: readonly FormatPatternStock[],
): number {
  const patterns: ReconcilePatternStock[] = [];
  for (const p of pats) {
    if (p.slabsFree === undefined || p.areaFreeM2 === undefined || !p.hold) return 0;
    patterns.push({
      batchId: p.batchId,
      slabsFree: p.slabsFree,
      areaFreeM2: p.areaFreeM2,
      hold: p.hold,
      areaShortSlabs: p.areaShortSlabs, // §2 п.4 — без фантома «не разнесено»
    });
  }
  const split = splitBatchByPatterns({
    batchFree: s.free ?? { slabs: s.slabs, areaM2: s.areaM2 },
    batchHold: s.held ?? { slabs: 0, areaM2: 0 },
    patterns,
  });
  return split.unassignedAvailable.slabs;
}

/** «220×160×2 — 50 пл. · 280×160×2 — 3 пл.»; пусто → null (строку не рисуем). */
export function formatTypeFormatsLine(
  entries: readonly TypeFormatEntry[],
  locale: Locale = "ru",
): string | null {
  if (entries.length === 0) return null;
  const t = poisk[locale] ?? poisk.ru;
  return entries
    .map((e) => {
      const fmt =
        e.lengthMm !== null && e.widthMm !== null
          ? `${formatDim(e.lengthMm)}×${formatDim(e.widthMm)}${
              e.thicknessMm !== null ? `×${formatThickness(e.thicknessMm)}` : ""
            }`
          : t.formatUnknown;
      return `${fmt} — ${t.slabsAbbr(e.slabs)}`;
    })
    .join(" · ");
}

/** Сколько форматов показываем полностью; больше — сводка (диапазон + топ). */
export const FORMATS_FULL_MAX = 4;
/** Сколько самых частых форматов показываем в сводке. */
export const FORMATS_TOP = 3;

function rangeText(values: readonly number[]): string {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min === max ? formatDim(min) : `${formatDim(min)}–${formatDim(max)}`;
}

/**
 * Диапазон габаритов вида: «210–290 × 125–170». Форматы без размера не
 * участвуют; нет ни одного — null.
 */
export function formatSizeRange(entries: readonly TypeFormatEntry[]): string | null {
  const sized = entries.filter(
    (e): e is TypeFormatEntry & { lengthMm: number; widthMm: number } =>
      e.lengthMm !== null && e.widthMm !== null,
  );
  if (sized.length === 0) return null;
  return `${rangeText(sized.map((e) => e.lengthMm))} × ${rangeText(sized.map((e) => e.widthMm))}`;
}

/**
 * Короткая строка форматов для списка (Поиск). До FORMATS_FULL_MAX форматов —
 * как formatTypeFormatsLine; больше — две строки, чтобы не «рябило»:
 *   range: «Размеры 210–290 × 125–170 см · 47 форматов»
 *   top:   «250×160×1,8 — 25 пл. · 225×170×1,8 — 11 пл. · 240×160×1,8 — 10 пл. · и ещё 44»
 * Полный список — в карточке камня.
 */
export function formatTypeFormatsCompact(
  entries: readonly TypeFormatEntry[],
  locale: Locale = "ru",
): { range: string | null; top: string } | null {
  if (entries.length === 0) return null;
  if (entries.length <= FORMATS_FULL_MAX) {
    return { range: null, top: formatTypeFormatsLine(entries, locale) ?? "" };
  }
  const t = poisk[locale] ?? poisk.ru;
  const top = [...entries].sort((a, b) => b.slabs - a.slabs).slice(0, FORMATS_TOP);
  const range = formatSizeRange(entries);
  const rest = entries.length - FORMATS_TOP;
  return {
    range: t.formatsRange(range, entries.length),
    top: `${formatTypeFormatsLine(top, locale)} · ${t.andMore(rest)}`,
  };
}

/** Bitta bo'lak xom qator uchun agregatlarni oladi (page.tsx:131-170). */
async function enrichTypeRows(
  db: PrismaClient,
  rows: readonly PoiskStoneTypeRow[],
  now: Date,
): Promise<PoiskTypeRow[]> {
  const typeIds = rows.map((t) => t.id);
  const batchIds = rows.flatMap((t) => t.batches.map((b) => b.id));

  const [remainders, holds, slabCounts, pieceCounts] = await Promise.all([
    getBatchRemainders(db, batchIds),
    getBatchReservationHolds(db, batchIds, now),
    typeIds.length > 0
      ? db.slab.groupBy({
          by: ["stoneTypeId"],
          where: {
            stoneTypeId: { in: typeIds },
            status: "AVAILABLE",
            needsCheck: false,
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    typeIds.length > 0
      ? db.piece.groupBy({
          by: ["stoneTypeId"],
          where: {
            stoneTypeId: { in: typeIds },
            status: "AVAILABLE",
            needsCheck: false,
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);

  const slabCountMap = new Map(
    slabCounts.map((g) => [g.stoneTypeId, g._count._all]),
  );
  const pieceCountMap = new Map(
    pieceCounts.map((g) => [g.stoneTypeId, g._count._all]),
  );

  return buildTypeRows(rows, remainders, holds, slabCountMap, pieceCountMap);
}

/**
 * Bitta sahifa KO'RINADIGAN vidlarni oladi.
 *
 * Algoritm (strategiya (B)): kursordan boshlab xom qatorlar bo'laklab o'qiladi
 * (birinchi bo'lak — `pageSize + 1`, ya'ni HEAD'dagi so'rovning AYNAN o'zi, keyin
 * ikki barobar o'sadi → chegaragacha ≤ 6 iteratsiya), har bir bo'lak page.tsx
 * agregatlari bilan boyitiladi va o'sha JS predikati qo'llanadi. Skan `pageSize`
 * ko'rinadigan qator to'plangan qatorda TO'XTAYDI.
 *
 * INVARIANT (nega o'tkazib yuborish yo'q): skan har doim kursordan keyingi xom
 * qatorlarning UZLUKSIZ prefiksini iste'mol qiladi, `nextCursor` esa o'sha
 * prefiksning oxirgi qatoridir. Demak `nextCursor`dan keyin hech qachon
 * o'qilmagan-yu tashlab yuborilgan qator qolmaydi.
 *   • sahifa to'lgan holat: prefiks aynan `pageSize`-chi ko'rinadigan qatorda
 *     tugaydi → oxirgi iste'mol qilingan qator = oxirgi ko'rinadigan qator;
 *   • chegara (truncated) holati: prefiks oxirida ko'rinmaydigan qatorlar bo'lishi
 *     mumkin, lekin ular ta'rifi bo'yicha KO'RSATILMAYDIGANLAR — oxirgi ko'rinadigan
 *     qatordan keyin ko'rinadigan qator bo'lganida u to'plamga tushgan bo'lardi.
 *
 * HAMMASI HEAD bilan bir xil qoladigan joylar: `where` (poiskTypesWhere),
 * tartib (`name asc`), `hasAvailability` ta'rifi, `hasMore` semantikasi (xom
 * qatorlar bo'yicha) va `q`/gabarit bo'lganda filtr QO'LLANMASLIGI.
 */
export async function fetchPoiskTypesPage(
  db: PrismaClient,
  args: FetchPoiskTypesPageArgs,
): Promise<PoiskTypesPage> {
  const {
    q,
    hasDims,
    after,
    pageSize,
    now = new Date(),
    maxScanRows = POISK_MAX_SCAN_ROWS,
  } = args;

  if (pageSize < 1) {
    return {
      types: [],
      hasMore: false,
      nextCursor: null,
      scannedRows: 0,
      truncated: false,
    };
  }

  // Talab №2 (page.tsx:256-258): «наличие» filtri FAQAT bo'sh so'rov + o'lchamsiz
  // holatda. Boshqa hollarda xatti-harakat bugungidek — filtrsiz.
  const filterByAvailability = !q && !hasDims;

  const collected: PoiskTypeRow[] = [];
  let cursor = after;
  let scannedRows = 0;
  let consumedRows = 0;
  let exhausted = false;
  /** Sahifa to'lgan xom qatorning nomi (to'lmagan bo'lsa — null). */
  let filledAt: string | null = null;
  /** Kesim nuqtasidan keyin AYNI bo'lakda yana qator ko'ringanmi. */
  let moreSeenInChunk = false;
  let chunkSize = pageSize + 1;

  while (
    collected.length < pageSize &&
    scannedRows < maxScanRows &&
    !exhausted
  ) {
    const take = Math.min(chunkSize, maxScanRows - scannedRows);
    const rows = await fetchTypeRows(db, q, cursor, take, args.spec);
    scannedRows += rows.length;
    // So'ralgandan kam qaytdi → kursordan keyingi qatorlar tugadi.
    if (rows.length < take) exhausted = true;
    if (rows.length === 0) break;

    const enriched = await enrichTypeRows(db, rows, now);
    for (let i = 0; i < enriched.length; i++) {
      const t = enriched[i];
      consumedRows++;
      cursor = t.st.name; // iste'mol qilingan OXIRGI xom qator
      if (!filterByAvailability || t.hasAvailability) collected.push(t);
      if (collected.length === pageSize) {
        filledAt = t.st.name;
        moreSeenInChunk = i + 1 < enriched.length;
        break;
      }
    }

    chunkSize *= 2;
  }

  if (filledAt !== null) {
    const hasMore =
      moreSeenInChunk || (!exhausted && (await hasTypeAfter(db, q, filledAt, args.spec)));
    return {
      types: collected,
      hasMore,
      // Kursor faqat davom etadigan bo'lsa beriladi (invariant: ⟺ hasMore).
      nextCursor: hasMore ? filledAt : null,
      scannedRows,
      truncated: false,
    };
  }

  if (exhausted) {
    // Qatorlar tugadi — bu OXIRGI sahifa. «Показать ещё» ko'rsatilmaydi, shuning
    // uchun «Ничего не найдено.» + «Показать ещё» juftligi endi imkonsiz.
    return {
      types: collected,
      hasMore: false,
      nextCursor: null,
      scannedRows,
      truncated: false,
    };
  }

  // Skan chegarasi sahifa to'lmasdan tugadi. Bor narsani ko'rsatamiz va kursorni
  // o'qilgan oxirgi qatorda qoldiramiz — qolgani keyingi sahifada ochiladi
  // (yashirib qo'yishdan ko'ra ko'rsatib qo'yish afzal).
  const lastConsumed = consumedRows > 0 ? cursor : null;
  const hasMore =
    lastConsumed !== null && (await hasTypeAfter(db, q, lastConsumed, args.spec));
  return {
    types: collected,
    hasMore,
    nextCursor: hasMore ? lastConsumed : null,
    scannedRows,
    truncated: true,
  };
}

// ──────────────────── W6-A — boy/qoldiq ranking (§6.5) ────────────────────

/**
 * Display/ranking key for «продать остатки первыми»: bounding rectangle area
 * (mm²). Always defined — `boundingLengthMm` / `boundingWidthMm` are NOT NULL
 * on Piece (schema.prisma). Independent of nullable `areaM2`.
 */
export function pieceBoundingAreaMm2(
  boundingLengthMm: number,
  boundingWidthMm: number,
): number {
  return boundingLengthMm * boundingWidthMm;
}

export interface RankablePiece {
  id: string;
  boundingLengthMm: number;
  boundingWidthMm: number;
}

export interface RankAndCapResult<T> {
  /** Top `max` by bounding area ASC (id tie-break) — display order. */
  ranked: T[];
  /** True iff input had more than `max` rows (some did not make the list). */
  capped: boolean;
  /** Full matching set size before cap. */
  total: number;
}

/**
 * W6-A / W6-A2 — rank pieces by the **display** key (L×W), then cap.
 *
 * Page query (W6-A2): SQL `ORDER BY boundingAreaMm2 ASC, id ASC`
 * `take: max + 1` on the generated column (= L×W). This function re-applies
 * the same key + id tie-break on that bounded prefix and sets `capped` from
 * the +1 probe — so UI order matches SQL and behaviour stays stable if the
 * caller ever passes an unsorted bag (unit tests).
 *
 * Do **not** pre-cap by `areaM2` (old bug): different key, NULLS LAST.
 * `areaM2` is ignored here (nullable; real polygon area ≠ bounding box).
 */
export function rankAndCapFittingPieces<T extends RankablePiece>(
  rows: readonly T[],
  max: number,
): RankAndCapResult<T> {
  if (max < 0) {
    throw new Error("rankAndCapFittingPieces: max must be ≥ 0");
  }
  const sorted = [...rows].sort((a, b) => {
    const da = pieceBoundingAreaMm2(a.boundingLengthMm, a.boundingWidthMm);
    const db = pieceBoundingAreaMm2(b.boundingLengthMm, b.boundingWidthMm);
    return da - db || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  const capped = sorted.length > max;
  return {
    ranked: capped ? sorted.slice(0, max) : sorted,
    capped,
    total: sorted.length,
  };
}
