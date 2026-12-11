// Yagona qidiruv — bazadan qidirish. So'rovni tanish: global-search-query.ts.
//
// Har bo'lim CHEKLANGAN (take) va indeksli: 1000 klient / 500 tosh / o'n minglab
// plitada ham tez. Ruxsatlar mavjud qoidalardan olinadi:
//   klientlar — canSeeClients + clientVisibleWhere (menejer — o'ziniki);
//   sotuvlar  — saleHistoryAccess (menejer — o'zining sotuvlari);
//   toshlar   — hamma xodim; aniq qoldiq faqat canSeeExactRemainder bo'lsa.

import type { Prisma, PrismaClient } from "@prisma/client";
import { clientVisibleWhere, type ClientType } from "./clients";
import { saleHistoryAccess } from "./sale-history";
import { materialWhere } from "./poisk-search";
import {
  getBatchRemainders,
  getBatchReservationHolds,
  freeRemainderFromAggregate,
  EMPTY_HOLD,
} from "./batch-remainders";
import {
  SIZE_TOLERANCE_CM,
  parseSearchQuery,
  phoneMatchRank,
  sizeDistance,
  type ParsedSearchQuery,
  type SizeQuery,
} from "./global-search-query";
import type { Capabilities } from "./permissions";
import type { Locale } from "./i18n/locale";
import { formatDebtMoney } from "./debts-ui";

const TAKE = { clients: 6, stones: 6, sizes: 8, pieces: 5, sales: 5 } as const;

export interface ClientHit {
  id: string;
  name: string;
  phone: string;
  type: ClientType;
  /** Только когда клиент найден по e-mail — показать его в строке. */
  email?: string;
}

export interface StoneHit {
  id: string;
  name: string;
  rockType: string;
  /** Erkin plitalar (alohida + partiyadagi) — null: ko'rsatilmaydi (ruxsat yo'q). */
  freeSlabs: number | null;
}

export interface SizeHit {
  key: string;
  stoneTypeId: string;
  stoneName: string;
  length: number;
  width: number;
  thickness: number | null;
  /** «partiya» — partiyadagi plitalar; «plita» — alohida ajratilgan plita. */
  kind: "batch" | "slab";
  /** Nechta plita (partiya uchun — erkin qoldiq). null — ruxsat yo'q / noma'lum. */
  count: number | null;
  exact: boolean;
  href: string;
  /** T-17 — guruhdagi nechta plitada nuqson belgilangan (faqat «slab»). */
  defects?: number;
}

export interface PieceHit {
  id: string;
  stoneTypeId: string;
  stoneName: string;
  length: number;
  width: number;
  href: string;
}

export interface SaleHit {
  id: string;
  customerName: string;
  stoneName: string | null;
  soldAt: string;
  /** «$1 200» / «15 000 000 сум» — null: narx ko'rinmaydi (ruxsat yo'q). */
  priceLabel: string | null;
  returned: boolean;
  href: string;
}

export interface GlobalSearchResult {
  q: string;
  /** Aniq ONX-kod topildi — to'g'ridan-to'g'ri o'tish. */
  codeHref: string | null;
  clients: ClientHit[];
  stones: StoneHit[];
  sizes: SizeHit[];
  pieces: PieceHit[];
  sales: SaleHit[];
  /** «Hammasini ko'rish» havolalari. */
  more: { clients: string | null; sizes: string | null; sales: string | null; stones?: string | null };
}

type Db = PrismaClient;

const EMPTY: Omit<GlobalSearchResult, "q"> = {
  codeHref: null,
  clients: [],
  stones: [],
  sizes: [],
  pieces: [],
  sales: [],
  more: { clients: null, sizes: null, sales: null },
};

function nameOr(
  variants: string[],
  field: string,
): Record<string, { contains: string; mode: "insensitive" }>[] {
  return variants.map((v) => ({ [field]: { contains: v, mode: "insensitive" as const } }));
}

/** Запрос годится для поиска по e-mail: одно слово ≥3 знаков, латиница/цифры/@._+- . */
export function emailQueryOf(text: string): string {
  const s = text.trim().toLowerCase();
  return s.length >= 3 && /^[a-z0-9@._+-]+$/.test(s) && /[a-z@]/.test(s) ? s : "";
}

async function searchClients(
  db: Db,
  p: ParsedSearchQuery,
  caps: Capabilities,
  actorId: string | null,
): Promise<ClientHit[]> {
  if (!caps.canSeeClients) return [];
  const or: Prisma.ClientWhereInput[] = [...nameOr(p.nameVariants, "name")];
  if (p.phoneDigits) or.push({ phoneDigits: { contains: p.phoneDigits } });
  // E-mail: «ivan@», «mail.ru», «client0» — одно слово латиницей от 3 знаков.
  const emailQ = emailQueryOf(p.text);
  if (emailQ) or.push({ email: { contains: emailQ, mode: "insensitive" } });
  if (or.length === 0) return [];
  const scope = clientVisibleWhere({ canSeeAllClients: caps.canSeeAllClients, actorId });
  const rows = await db.client.findMany({
    where: { AND: [scope, { OR: or }] },
    select: { id: true, name: true, phone: true, type: true, phoneDigits: true, email: true },
    orderBy: { name: "asc" },
    take: 30,
  });
  const lowVariants = p.nameVariants.map((v) => v.toLocaleLowerCase("ru"));
  const rank = (c: (typeof rows)[number]): number => {
    const ph = phoneMatchRank(c.phoneDigits ?? "", p.phoneDigits);
    const n = c.name.toLocaleLowerCase("ru");
    const nm = lowVariants.some((v) => n.startsWith(v)) ? 0 : lowVariants.some((v) => n.includes(v)) ? 1 : 9;
    return Math.min(ph, nm, emailHit(c) ? 1 : 9);
  };
  const emailHit = (c: (typeof rows)[number]): boolean =>
    !!emailQ && !!c.email && c.email.toLowerCase().includes(emailQ);
  return rows
    .map((c) => ({ c, r: rank(c) }))
    .sort((x, y) => x.r - y.r)
    .slice(0, TAKE.clients)
    .map(({ c }) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      type: c.type as ClientType,
      ...(emailHit(c) ? { email: c.email! } : {}),
    }));
}

async function freeSlabsByBatch(
  db: Db,
  batches: {
    id: string;
    slabsTotal: number | null;
    areaTotalM2: Prisma.Decimal | null;
    slabsAdjusted: number;
    areaAdjustedM2: Prisma.Decimal;
    slabsSoldDirect: number;
    areaSoldDirectM2: Prisma.Decimal;
  }[],
): Promise<Map<string, number | null>> {
  const ids = batches.map((b) => b.id);
  const [aggs, holds] = await Promise.all([
    getBatchRemainders(db, ids),
    getBatchReservationHolds(db, ids),
  ]);
  const out = new Map<string, number | null>();
  for (const b of batches) {
    const agg = aggs.get(b.id);
    if (!agg) {
      out.set(b.id, null);
      continue;
    }
    const free = freeRemainderFromAggregate(
      {
        slabsTotal: b.slabsTotal,
        areaTotalM2: b.areaTotalM2 === null ? null : Number(b.areaTotalM2),
        slabsAdjusted: b.slabsAdjusted,
        areaAdjustedM2: Number(b.areaAdjustedM2),
        slabsSoldDirect: b.slabsSoldDirect,
        areaSoldDirectM2: Number(b.areaSoldDirectM2),
      },
      agg,
    );
    const hold = holds.get(b.id) ?? EMPTY_HOLD;
    out.set(b.id, free.slabsFree === null ? null : Math.max(0, free.slabsFree - hold.reservedSlabs));
  }
  return out;
}

function sizeRange(v: number): Prisma.IntNullableFilter {
  return { gte: v - SIZE_TOLERANCE_CM, lte: v + SIZE_TOLERANCE_CM };
}

type LW = { lengthMm?: Prisma.IntNullableFilter; widthMm?: Prisma.IntNullableFilter };

/** Ikkala tomon (burish bilan) yoki bitta son — istalgan tomoni ≈ shu son. */
function sizeWhereLW(q: SizeQuery): LW[] {
  if (q.b === null) return [{ lengthMm: sizeRange(q.a) }, { widthMm: sizeRange(q.a) }];
  return [
    { lengthMm: sizeRange(q.a), widthMm: sizeRange(q.b) },
    { lengthMm: sizeRange(q.b), widthMm: sizeRange(q.a) },
  ];
}

async function searchSizes(
  db: Db,
  size: SizeQuery,
  caps: Capabilities,
): Promise<{ sizes: SizeHit[]; pieces: PieceHit[] }> {
  const lw = sizeWhereLW(size);
  const [batches, slabs] = await Promise.all([
    db.batch.findMany({
      where: { stoneType: { isArchived: false }, OR: lw },
      select: {
        id: true,
        stoneTypeId: true,
        lengthMm: true,
        widthMm: true,
        thicknessMm: true,
        slabsTotal: true,
        areaTotalM2: true,
        slabsAdjusted: true,
        areaAdjustedM2: true,
        slabsSoldDirect: true,
        areaSoldDirectM2: true,
        stoneType: { select: { name: true } },
      },
      orderBy: { arrivedAt: "desc" },
      take: 40,
    }),
    db.slab.findMany({
      where: {
        status: "AVAILABLE",
        stoneType: { isArchived: false },
        OR: lw,
      },
      select: {
        id: true,
        stoneTypeId: true,
        lengthMm: true,
        widthMm: true,
        thicknessMm: true,
        stoneType: { select: { name: true } },
        // T-17 — nuqson belgisi (ro'yxat bilan bitta so'rovda, COUNT subquery).
        _count: { select: { defects: true } },
      },
      take: 60,
    }),
  ]);

  const free = await freeSlabsByBatch(db, batches);
  const hits: (SizeHit & { dist: number })[] = [];
  for (const b of batches) {
    const n = free.get(b.id) ?? null;
    if (n !== null && n <= 0) continue; // tugagan partiya — taklif qilinmaydi
    const dist = sizeDistance(size, b.lengthMm, b.widthMm);
    hits.push({
      key: `b-${b.id}`,
      stoneTypeId: b.stoneTypeId,
      stoneName: b.stoneType.name,
      length: b.lengthMm ?? 0,
      width: b.widthMm ?? 0,
      thickness: b.thicknessMm === null ? null : Number(b.thicknessMm),
      kind: "batch",
      count: caps.canSeeExactRemainder ? n : null,
      exact: dist === 0,
      href: `/kamen/${b.stoneTypeId}`,
      dist,
    });
  }
  // Alohida plitalar: bir xil tosh + o'lcham → bitta qator, soni bilan.
  const grouped = new Map<string, SizeHit & { dist: number }>();
  for (const s of slabs) {
    const k = `s-${s.stoneTypeId}-${s.lengthMm}-${s.widthMm}`;
    const prev = grouped.get(k);
    const hasDefect = (s._count?.defects ?? 0) > 0 ? 1 : 0;
    if (prev) {
      prev.count = (prev.count ?? 0) + 1;
      prev.defects = (prev.defects ?? 0) + hasDefect;
      continue;
    }
    const dist = sizeDistance(size, s.lengthMm, s.widthMm);
    grouped.set(k, {
      key: k,
      stoneTypeId: s.stoneTypeId,
      stoneName: s.stoneType.name,
      length: s.lengthMm ?? 0,
      width: s.widthMm ?? 0,
      thickness: s.thicknessMm === null ? null : Number(s.thicknessMm),
      kind: "slab",
      count: 1,
      exact: dist === 0,
      href: `/kamen/${s.stoneTypeId}`,
      dist,
      defects: hasDefect,
    });
  }
  for (const g of grouped.values()) {
    if (!caps.canSeeExactRemainder) g.count = null;
    hits.push(g);
  }
  const thick = size.thickness;
  hits.sort((x, y) => {
    const tx = thick !== null && x.thickness !== null && Math.abs(x.thickness - thick) < 0.05 ? 0 : 1;
    const ty = thick !== null && y.thickness !== null && Math.abs(y.thickness - thick) < 0.05 ? 0 : 1;
    return x.dist - y.dist || tx - ty || x.stoneName.localeCompare(y.stoneName, "ru");
  });

  // Bo'lak/qoldiq: shu o'lcham SIG'ADIGANLARI (eng kichigi birinchi — isrof kam).
  let pieces: PieceHit[] = [];
  if (size.b !== null) {
    const big = Math.max(size.a, size.b);
    const small = Math.min(size.a, size.b);
    const rows = await db.piece.findMany({
      where: {
        status: "AVAILABLE",
        stoneType: { isArchived: false },
        OR: [
          { boundingLengthMm: { gte: big }, boundingWidthMm: { gte: small } },
          { boundingLengthMm: { gte: small }, boundingWidthMm: { gte: big } },
        ],
      },
      select: {
        id: true,
        stoneTypeId: true,
        boundingLengthMm: true,
        boundingWidthMm: true,
        stoneType: { select: { name: true } },
      },
      orderBy: { boundingAreaMm2: "asc" },
      take: TAKE.pieces,
    });
    pieces = rows.map((r) => ({
      id: r.id,
      stoneTypeId: r.stoneTypeId,
      stoneName: r.stoneType.name,
      length: r.boundingLengthMm,
      width: r.boundingWidthMm,
      href: `/kamen/${r.stoneTypeId}`,
    }));
  }

  return {
    sizes: hits.slice(0, TAKE.sizes).map((h) => {
      const { dist, ...rest } = h;
      void dist;
      return rest;
    }),
    pieces,
  };
}

async function searchStones(db: Db, p: ParsedSearchQuery, caps: Capabilities): Promise<StoneHit[]> {
  const ors: Prisma.StoneTypeWhereInput[] = [];
  for (const v of p.nameVariants) {
    const w = materialWhere(v);
    if (w) ors.push(w);
  }
  if (p.code) {
    const w = materialWhere(p.code);
    if (w) ors.push(w);
  }
  if (ors.length === 0) return [];
  const rows = await db.stoneType.findMany({
    where: { isArchived: false, OR: ors },
    select: { id: true, name: true, rockType: true },
    orderBy: { name: "asc" },
    take: TAKE.stones,
  });
  if (rows.length === 0) return [];
  let counts = new Map<string, number>();
  if (caps.canSeeExactRemainder) {
    const ids = rows.map((r) => r.id);
    const batches = await db.batch.findMany({
      where: { stoneTypeId: { in: ids } },
      select: {
        id: true,
        stoneTypeId: true,
        slabsTotal: true,
        areaTotalM2: true,
        slabsAdjusted: true,
        areaAdjustedM2: true,
        slabsSoldDirect: true,
        areaSoldDirectM2: true,
      },
      take: 300,
    });
    const [free, separated] = await Promise.all([
      freeSlabsByBatch(db, batches),
      db.slab.groupBy({
        by: ["stoneTypeId"],
        where: { stoneTypeId: { in: ids }, status: "AVAILABLE" },
        _count: { _all: true },
      }),
    ]);
    counts = new Map(ids.map((id) => [id, 0]));
    for (const b of batches) counts.set(b.stoneTypeId, (counts.get(b.stoneTypeId) ?? 0) + (free.get(b.id) ?? 0));
    for (const g of separated) counts.set(g.stoneTypeId, (counts.get(g.stoneTypeId) ?? 0) + g._count._all);
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    rockType: r.rockType,
    freeSlabs: caps.canSeeExactRemainder ? (counts.get(r.id) ?? 0) : null,
  }));
}

async function searchSales(
  db: Db,
  p: ParsedSearchQuery,
  caps: Capabilities,
  actorId: string | null,
  clientIds: string[],
  locale: Locale,
): Promise<SaleHit[]> {
  const access = saleHistoryAccess({
    canSell: caps.canSell,
    canSeeHistory: caps.canSeeHistory,
    actorId,
  });
  if (!access.allowed) return [];
  const or: Prisma.SaleRecordWhereInput[] = [...nameOr(p.nameVariants, "customerName")];
  if (p.phoneDigits && p.phoneDigits.length >= 3) {
    or.push({ customerContact: { contains: p.phoneDigits } });
  }
  if (clientIds.length > 0) or.push({ clientId: { in: clientIds } });
  if (p.code) {
    or.push({ slab: { code: p.code } }, { piece: { code: p.code } }, { batch: { code: p.code } });
  }
  if (or.length === 0) return [];
  const rows = await db.saleRecord.findMany({
    where: {
      ...(access.managerId ? { managerId: access.managerId } : {}),
      OR: or,
    },
    select: {
      id: true,
      customerName: true,
      soldAt: true,
      price: true,
      currency: true,
      returnedAt: true,
      clientId: true,
      slab: { select: { stoneType: { select: { name: true } } } },
      piece: { select: { stoneType: { select: { name: true } } } },
      batch: { select: { stoneType: { select: { name: true } } } },
    },
    orderBy: [{ soldAt: "desc" }, { id: "desc" }],
    take: TAKE.sales,
  });
  return rows.map((s) => ({
    id: s.id,
    customerName: s.customerName,
    stoneName:
      s.slab?.stoneType.name ?? s.piece?.stoneType.name ?? s.batch?.stoneType.name ?? null,
    soldAt: s.soldAt.toISOString(),
    priceLabel:
      caps.canSeePrices && s.price !== null && (s.currency === "UZS" || s.currency === "USD")
        ? formatDebtMoney(s.price.toString(), s.currency, locale)
        : null,
    returned: s.returnedAt !== null,
    href:
      s.clientId && caps.canSeeClients
        ? `/klienty/${s.clientId}`
        : `/prodazha?view=history&q=${encodeURIComponent(s.customerName)}`,
  }));
}

async function findCodeHref(db: Db, code: string): Promise<string | null> {
  const [st, b, sl, pc] = await Promise.all([
    db.stoneType.findFirst({ where: { code }, select: { id: true } }),
    db.batch.findFirst({ where: { code }, select: { id: true } }),
    db.slab.findFirst({ where: { code }, select: { id: true } }),
    db.piece.findFirst({ where: { code }, select: { id: true } }),
  ]);
  return st || b || sl || pc ? `/k/${code}` : null;
}

/** Yagona qidiruv: hamma bo'lim parallel, har biri cheklangan. */
export async function runGlobalSearch(
  db: Db,
  raw: string,
  caps: Capabilities,
  actorId: string | null,
  locale: Locale = "ru",
): Promise<GlobalSearchResult> {
  const p = parseSearchQuery(raw);
  if (!p.phoneDigits && !p.size && !p.code && p.nameVariants.length === 0) {
    return { q: p.text, ...EMPTY };
  }
  const [clients, stones, sized, codeHref] = await Promise.all([
    searchClients(db, p, caps, actorId),
    searchStones(db, p, caps),
    p.size ? searchSizes(db, p.size, caps) : Promise.resolve({ sizes: [], pieces: [] }),
    p.code ? findCodeHref(db, p.code) : Promise.resolve(null),
  ]);
  const sales = await searchSales(
    db,
    p,
    caps,
    actorId,
    clients.map((c) => c.id),
    locale,
  );
  const size = p.size;
  return {
    q: p.text,
    codeHref,
    clients,
    stones,
    sizes: sized.sizes,
    pieces: sized.pieces,
    sales,
    more: {
      clients: caps.canSeeClients && clients.length >= TAKE.clients ? `/klienty?q=${encodeURIComponent(p.text)}` : null,
      sizes:
        size && size.b !== null && (sized.sizes.length > 0 || sized.pieces.length > 0)
          ? `/poisk?l=${size.a}&w=${size.b}`
          : null,
      // Видов больше, чем влезло в подсказку — весь список в «Поиске камня».
      stones: stones.length >= TAKE.stones ? `/poisk?q=${encodeURIComponent(p.text)}` : null,
      sales:
        sales.length >= TAKE.sales && p.nameVariants.length > 0
          ? `/prodazha?view=history&q=${encodeURIComponent(p.text)}`
          : null,
    },
  };
}
