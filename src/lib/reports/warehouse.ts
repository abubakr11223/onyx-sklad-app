// Тендер ТЗ T-08 (§4.8.1) — отчёты по складу: стоимость остатков на сегодня,
// структура (вид / блок / статус), оборачиваемость, неликвид, бой и остатки.
//
// Остаток НЕ считается заново: масса партии — freeRemainderFromAggregate
// (batch-remainders.ts, зеркало inventory.ts §3), брони/образцы объёма —
// getBatchReservationHolds. Выделенные плиты и куски (Piece) лежат на складе
// отдельно и прибавляются по статусу. Агрегаты — groupBy в SQL, партии
// читаются страницами по 1000 (никаких сплошных findMany с фильтром в JS).
//
// Цены за м²: закупка — Batch.purchasePrice, иначе StoneType.purchasePrice
// (видит только canSeePurchasePrice); базовая — StoneType.basePrice;
// «ориентир» продажи — StoneType.priceHintUzsM2 / priceHintUsdM2 (сум и $
// отдельно, никогда не складываются). Площадь без цены считается отдельно.

import type { PrismaClient } from "@prisma/client";
import {
  EMPTY_AGGREGATE,
  EMPTY_HOLD,
  freeRemainderFromAggregate,
  getBatchRemainders,
  getBatchReservationHolds,
} from "@/lib/batch-remainders";
import { loadCostCurrency, turnoverByStone, type TurnoverSqlRow } from "./sales";
import type { MoneyCurrency } from "@/lib/clients";
import { daysBetween, type ReportPeriod } from "./period";

type Db = PrismaClient;
type Dec = { toString(): string } | null | undefined;

const num = (d: Dec): number | null => {
  if (d == null) return null;
  const n = Number(d.toString());
  return Number.isFinite(n) ? n : null;
};

export const DEAD_STOCK_KEY = "deadStockDays";
export const DEAD_STOCK_DEFAULT_DAYS = 180;

export function parseDeadStockDays(raw: string | null | undefined): number {
  const n = Number((raw ?? "").trim());
  return Number.isInteger(n) && n > 0 && n <= 3650 ? n : DEAD_STOCK_DEFAULT_DAYS;
}

export async function loadDeadStockDays(db: Db): Promise<number> {
  try {
    const row = await db.appConfig.findUnique({ where: { key: DEAD_STOCK_KEY } });
    return parseDeadStockDays(row?.value);
  } catch {
    return DEAD_STOCK_DEFAULT_DAYS;
  }
}

// ───────────────────────── Срез стоимости ─────────────────────────

/** Статусы, в которых камень физически числится за компанией. */
export const STOCK_STATUSES = ["AVAILABLE", "RESERVED", "SHOWROOM", "SAMPLE", "RETURNED"] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

export type UnitPrices = {
  purchase: number | null;
  base: number | null;
  hintUzs: number | null;
  hintUsd: number | null;
};

export type StockSlice = {
  areaM2: number;
  slabs: number;
  pieces: number;
  /** Σ м² × цена; м² без цены — в area*Missing. */
  purchase: number;
  base: number;
  hintUzs: number;
  hintUsd: number;
  areaNoPurchase: number;
  areaNoBase: number;
};

export function emptySlice(): StockSlice {
  return {
    areaM2: 0,
    slabs: 0,
    pieces: 0,
    purchase: 0,
    base: 0,
    hintUzs: 0,
    hintUsd: 0,
    areaNoPurchase: 0,
    areaNoBase: 0,
  };
}

/** Прибавить к срезу площадь/плиты/куски по ценам за м². */
export function addToSlice(
  s: StockSlice,
  q: { areaM2: number; slabs?: number; pieces?: number },
  p: UnitPrices,
): StockSlice {
  const a = q.areaM2 > 0 ? q.areaM2 : 0;
  s.areaM2 += a;
  s.slabs += q.slabs ?? 0;
  s.pieces += q.pieces ?? 0;
  if (p.purchase != null) s.purchase += a * p.purchase;
  else s.areaNoPurchase += a;
  if (p.base != null) s.base += a * p.base;
  else s.areaNoBase += a;
  if (p.hintUzs != null) s.hintUzs += a * p.hintUzs;
  if (p.hintUsd != null) s.hintUsd += a * p.hintUsd;
  return s;
}

/** Распределить массу партии по местам пропорционально м² (иначе плитам, иначе поровну). */
export function splitByLocations(
  locations: readonly { block: string; slabsHere: number | null; areaHereM2: number | null }[],
): { block: string; share: number }[] {
  if (locations.length === 0) return [{ block: "", share: 1 }];
  const byArea = locations.map((l) => Math.max(0, l.areaHereM2 ?? 0));
  const bySlabs = locations.map((l) => Math.max(0, l.slabsHere ?? 0));
  const sa = byArea.reduce((x, y) => x + y, 0);
  const ss = bySlabs.reduce((x, y) => x + y, 0);
  const w = sa > 0 ? byArea : ss > 0 ? bySlabs : locations.map(() => 1);
  const total = w.reduce((x, y) => x + y, 0);
  const acc = new Map<string, number>();
  locations.forEach((l, i) => acc.set(l.block, (acc.get(l.block) ?? 0) + w[i] / total));
  return [...acc].map(([block, share]) => ({ block, share }));
}

export type SliceRow = { key: string; label: string; slice: StockSlice };

export type BatchStockRow = {
  batchId: string;
  code: string;
  stoneTypeId: string;
  stoneName: string;
  arrivedAt: Date;
  slice: StockSlice;
};

export type StockReport = {
  total: StockSlice;
  byStone: SliceRow[];
  byBlock: SliceRow[];
  byStatus: SliceRow[];
  batches: BatchStockRow[];
};

/** Аккумулятор отчёта — чистый, общий для загрузчика и тестов. */
export class StockAccumulator {
  total = emptySlice();
  private stone = new Map<string, SliceRow>();
  private block = new Map<string, SliceRow>();
  private status = new Map<string, SliceRow>();

  add(
    keys: { stoneTypeId: string; stoneName: string; block: string; status: StockStatus },
    q: { areaM2: number; slabs?: number; pieces?: number },
    p: UnitPrices,
  ): void {
    addToSlice(this.total, q, p);
    const put = (m: Map<string, SliceRow>, key: string, label: string) => {
      const row = m.get(key) ?? { key, label, slice: emptySlice() };
      addToSlice(row.slice, q, p);
      m.set(key, row);
    };
    put(this.stone, keys.stoneTypeId, keys.stoneName);
    put(this.block, keys.block, keys.block);
    put(this.status, keys.status, keys.status);
  }

  result(batches: BatchStockRow[]): StockReport {
    const byArea = (a: SliceRow, b: SliceRow) => b.slice.areaM2 - a.slice.areaM2 || a.label.localeCompare(b.label);
    return {
      total: this.total,
      byStone: [...this.stone.values()].sort(byArea),
      byBlock: [...this.block.values()].sort((a, b) =>
        a.key === "" ? 1 : b.key === "" ? -1 : a.key.localeCompare(b.key, "ru", { numeric: true }),
      ),
      byStatus: STOCK_STATUSES.flatMap((s) => (this.status.has(s) ? [this.status.get(s)!] : [])),
      batches,
    };
  }
}

/** Одна партия: масса по §3, минус брони объёма → «бронь». */
export type BatchMassInput = {
  slabsTotal: number | null;
  areaTotalM2: number | null;
  slabsAdjusted: number;
  areaAdjustedM2: number;
  slabsSoldDirect: number;
  areaSoldDirectM2: number;
};

export function batchMass(
  b: BatchMassInput,
  agg: Parameters<typeof freeRemainderFromAggregate>[1],
  hold: { reservedSlabs: number; reservedAreaM2: number },
): { free: { areaM2: number; slabs: number }; held: { areaM2: number; slabs: number }; avgSlabAreaM2: number } {
  const r = freeRemainderFromAggregate(b, agg);
  const avg = b.areaTotalM2 !== null && b.slabsTotal !== null && b.slabsTotal > 0 ? b.areaTotalM2 / b.slabsTotal : 0;
  const area = Math.max(0, r.areaFreeM2 ?? 0);
  const slabs = Math.max(0, r.slabsFree ?? 0);
  const heldArea = Math.min(area, Math.max(0, hold.reservedAreaM2));
  const heldSlabs = Math.min(slabs, Math.max(0, hold.reservedSlabs));
  return {
    free: { areaM2: area - heldArea, slabs: slabs - heldSlabs },
    held: { areaM2: heldArea, slabs: heldSlabs },
    avgSlabAreaM2: avg,
  };
}

export const STOCK_PAGE = 1000;

/** DB: стоимость и структура остатков на сейчас. */
export async function loadStockReport(db: Db, now: Date = new Date()): Promise<StockReport> {
  const types = await db.stoneType.findMany({
    select: {
      id: true,
      name: true,
      basePrice: true,
      purchasePrice: true,
      priceHintUzsM2: true,
      priceHintUsdM2: true,
    },
  });
  const typeById = new Map(types.map((t) => [t.id, t]));
  const pricesOf = (stoneTypeId: string, batchPurchase: Dec): UnitPrices => {
    const t = typeById.get(stoneTypeId);
    return {
      purchase: num(batchPurchase) ?? num(t?.purchasePrice),
      base: num(t?.basePrice),
      hintUzs: num(t?.priceHintUzsM2),
      hintUsd: num(t?.priceHintUsdM2),
    };
  };
  const nameOf = (id: string) => typeById.get(id)?.name ?? "—";

  const acc = new StockAccumulator();
  const batchesOut: BatchStockRow[] = [];
  let cursor: string | null = null;

  for (;;) {
    const page: Array<{
      id: string;
      code: string;
      stoneTypeId: string;
      arrivedAt: Date;
      slabsTotal: number | null;
      areaTotalM2: Dec;
      slabsAdjusted: number;
      areaAdjustedM2: Dec;
      slabsSoldDirect: number;
      areaSoldDirectM2: Dec;
      purchasePrice: Dec;
      locations: { block: string; slabsHere: number | null; areaHereM2: Dec }[];
    }> = await db.batch.findMany({
      where: cursor ? { id: { gt: cursor } } : {},
      orderBy: { id: "asc" },
      take: STOCK_PAGE,
      select: {
        id: true,
        code: true,
        stoneTypeId: true,
        arrivedAt: true,
        slabsTotal: true,
        areaTotalM2: true,
        slabsAdjusted: true,
        areaAdjustedM2: true,
        slabsSoldDirect: true,
        areaSoldDirectM2: true,
        purchasePrice: true,
        locations: { select: { block: true, slabsHere: true, areaHereM2: true } },
      },
    });
    if (page.length === 0) break;
    const ids = page.map((b) => b.id);
    const [remainders, holds, slabGroups, pieceGroups] = await Promise.all([
      getBatchRemainders(db, ids),
      getBatchReservationHolds(db, ids, now),
      db.slab.groupBy({
        by: ["batchId", "status", "block"],
        where: { batchId: { in: ids }, status: { in: [...STOCK_STATUSES] } },
        _count: { _all: true, areaM2: true },
        _sum: { areaM2: true },
      }),
      db.piece.groupBy({
        by: ["batchId", "status", "block"],
        where: { batchId: { in: ids }, status: { in: [...STOCK_STATUSES] } },
        _count: { _all: true, areaM2: true },
        _sum: { areaM2: true },
      }),
    ]);
    const unitsByBatch = new Map<string, Array<{ kind: "slab" | "piece"; status: StockStatus; block: string; count: number; area: number; nullArea: number }>>();
    for (const g of slabGroups) {
      const list = unitsByBatch.get(g.batchId) ?? [];
      list.push({ kind: "slab", status: g.status as StockStatus, block: g.block, count: g._count._all, area: num(g._sum.areaM2) ?? 0, nullArea: g._count._all - g._count.areaM2 });
      unitsByBatch.set(g.batchId, list);
    }
    for (const g of pieceGroups) {
      if (!g.batchId) continue;
      const list = unitsByBatch.get(g.batchId) ?? [];
      list.push({ kind: "piece", status: g.status as StockStatus, block: g.block, count: g._count._all, area: num(g._sum.areaM2) ?? 0, nullArea: g._count._all - g._count.areaM2 });
      unitsByBatch.set(g.batchId, list);
    }

    for (const b of page) {
      const prices = pricesOf(b.stoneTypeId, b.purchasePrice);
      const stoneName = nameOf(b.stoneTypeId);
      const slice = emptySlice();
      const mass = batchMass(
        {
          slabsTotal: b.slabsTotal,
          areaTotalM2: num(b.areaTotalM2),
          slabsAdjusted: b.slabsAdjusted,
          areaAdjustedM2: num(b.areaAdjustedM2) ?? 0,
          slabsSoldDirect: b.slabsSoldDirect,
          areaSoldDirectM2: num(b.areaSoldDirectM2) ?? 0,
        },
        remainders.get(b.id) ?? EMPTY_AGGREGATE,
        holds.get(b.id) ?? EMPTY_HOLD,
      );
      const shares = splitByLocations(
        b.locations.map((l) => ({ block: l.block, slabsHere: l.slabsHere, areaHereM2: num(l.areaHereM2) })),
      );
      for (const [status, q] of [
        ["AVAILABLE", mass.free],
        ["RESERVED", mass.held],
      ] as const) {
        if (q.areaM2 <= 0 && q.slabs <= 0) continue;
        for (const sh of shares) {
          acc.add(
            { stoneTypeId: b.stoneTypeId, stoneName, block: sh.block, status },
            { areaM2: q.areaM2 * sh.share, slabs: q.slabs * sh.share },
            prices,
          );
        }
        addToSlice(slice, q, prices);
      }
      for (const u of unitsByBatch.get(b.id) ?? []) {
        const q = {
          areaM2: u.area + u.nullArea * mass.avgSlabAreaM2,
          ...(u.kind === "slab" ? { slabs: u.count } : { pieces: u.count }),
        };
        acc.add({ stoneTypeId: b.stoneTypeId, stoneName, block: u.block, status: u.status }, q, prices);
        addToSlice(slice, q, prices);
      }
      if (slice.areaM2 > 0.0005 || slice.slabs > 0 || slice.pieces > 0) {
        batchesOut.push({ batchId: b.id, code: b.code, stoneTypeId: b.stoneTypeId, stoneName, arrivedAt: b.arrivedAt, slice });
      }
    }
    if (page.length < STOCK_PAGE) break;
    cursor = page[page.length - 1].id;
  }

  // Куски без партии («бесхозный» бой): площадь как есть, цена — по виду.
  const loose = await db.piece.groupBy({
    by: ["stoneTypeId", "status", "block"],
    where: { batchId: null, status: { in: [...STOCK_STATUSES] } },
    _count: { _all: true },
    _sum: { areaM2: true },
  });
  for (const g of loose) {
    acc.add(
      { stoneTypeId: g.stoneTypeId, stoneName: nameOf(g.stoneTypeId), block: g.block, status: g.status as StockStatus },
      { areaM2: num(g._sum.areaM2) ?? 0, pieces: g._count._all },
      pricesOf(g.stoneTypeId, null),
    );
  }

  return acc.result(batchesOut);
}

// ───────────────────────── Неликвид ─────────────────────────

export type DeadStockRow = BatchStockRow & { days: number };

/** Партии, пришедшие раньше чем N дней назад и ещё лежащие на складе. Старые — сверху. */
export function deadStock(batches: readonly BatchStockRow[], now: Date, days: number): DeadStockRow[] {
  const cutoff = now.getTime() - days * 86400000;
  return batches
    .filter((b) => b.arrivedAt.getTime() <= cutoff)
    .map((b) => ({ ...b, days: Math.floor((now.getTime() - b.arrivedAt.getTime()) / 86400000) }))
    .sort((a, b) => b.days - a.days || a.stoneName.localeCompare(b.stoneName));
}

// ───────────────────────── Оборачиваемость ─────────────────────────

export type TurnoverRow = {
  stoneTypeId: string;
  stoneName: string;
  soldAreaM2: number;
  saleCount: number;
  /** Средние дни «приёмка → продажа» по продажам периода. */
  avgDays: number | null;
  intakeAreaM2: number;
  endStockAreaM2: number;
  /** Оценка: (начало + конец) / 2, начало = конец + продано − принято. */
  avgStockAreaM2: number;
  /** Продано / средний остаток за период. */
  turnover: number | null;
  /** На сколько дней хватит остатка при темпе продаж периода. */
  daysOfStock: number | null;
};

export function buildTurnover(args: {
  sold: readonly TurnoverSqlRow[];
  intake: ReadonlyMap<string, number>;
  stock: readonly SliceRow[];
  periodDays: number;
  nameOf: (id: string) => string;
}): TurnoverRow[] {
  const ids = new Set<string>();
  const sold = new Map<string, TurnoverSqlRow>();
  for (const r of args.sold) {
    if (!r.stoneTypeId) continue;
    sold.set(r.stoneTypeId, r);
    ids.add(r.stoneTypeId);
  }
  const stock = new Map(args.stock.map((s) => [s.key, s.slice.areaM2]));
  for (const id of args.intake.keys()) ids.add(id);
  for (const id of stock.keys()) ids.add(id);
  const rows: TurnoverRow[] = [];
  for (const id of ids) {
    const s = sold.get(id);
    const soldArea = num(s?.area) ?? 0;
    const intake = args.intake.get(id) ?? 0;
    const end = stock.get(id) ?? 0;
    const start = Math.max(0, end + soldArea - intake);
    const avg = (start + end) / 2;
    const perDay = args.periodDays > 0 ? soldArea / args.periodDays : 0;
    rows.push({
      stoneTypeId: id,
      stoneName: args.nameOf(id),
      soldAreaM2: soldArea,
      saleCount: Number(s?.cnt ?? 0),
      avgDays: num(s?.avgDays),
      intakeAreaM2: intake,
      endStockAreaM2: end,
      avgStockAreaM2: avg,
      turnover: avg > 0 ? soldArea / avg : null,
      daysOfStock: perDay > 0 ? end / perDay : null,
    });
  }
  return rows
    .filter((r) => r.soldAreaM2 > 0 || r.endStockAreaM2 > 0.0005 || r.intakeAreaM2 > 0)
    .sort((a, b) => b.soldAreaM2 - a.soldAreaM2 || b.endStockAreaM2 - a.endStockAreaM2);
}

export async function loadIntakeByStone(db: Db, range: { from: Date; to: Date }): Promise<Map<string, number>> {
  const g = await db.batch.groupBy({
    by: ["stoneTypeId"],
    where: { arrivedAt: { gte: range.from, lt: range.to } },
    _sum: { areaTotalM2: true },
  });
  return new Map(g.map((x) => [x.stoneTypeId, num(x._sum.areaTotalM2) ?? 0]));
}

// ───────────────────────── Бой и остатки ─────────────────────────

export type BrokenRow = {
  stoneTypeId: string;
  stoneName: string;
  kind: "BROKEN" | "OFFCUT";
  count: number;
  areaM2: number;
  /** Куски без площади — в м² не вошли. */
  noAreaCount: number;
};

export async function loadBrokenOffcuts(
  db: Db,
  range: { from: Date; to: Date },
  nameOf: (id: string) => string,
): Promise<BrokenRow[]> {
  const g = await db.piece.groupBy({
    by: ["kind", "stoneTypeId"],
    where: { createdAt: { gte: range.from, lt: range.to } },
    _count: { _all: true, areaM2: true },
    _sum: { areaM2: true },
  });
  return g
    .map((x) => ({
      stoneTypeId: x.stoneTypeId,
      stoneName: nameOf(x.stoneTypeId),
      kind: x.kind as "BROKEN" | "OFFCUT",
      count: x._count._all,
      areaM2: num(x._sum.areaM2) ?? 0,
      noAreaCount: x._count._all - x._count.areaM2,
    }))
    .sort((a, b) => b.areaM2 - a.areaM2 || a.stoneName.localeCompare(b.stoneName));
}

export function brokenTotals(rows: readonly BrokenRow[]): Record<"BROKEN" | "OFFCUT", { count: number; areaM2: number }> {
  const out = { BROKEN: { count: 0, areaM2: 0 }, OFFCUT: { count: 0, areaM2: 0 } };
  for (const r of rows) {
    out[r.kind].count += r.count;
    out[r.kind].areaM2 += r.areaM2;
  }
  return out;
}

// ───────────────────────── Весь отчёт ─────────────────────────

export type WarehouseReport = {
  stock: StockReport;
  deadDays: number;
  dead: DeadStockRow[];
  turnover: TurnoverRow[];
  broken: BrokenRow[];
  withPurchase: boolean;
  /** Валюта цен каталога (basePrice / purchasePrice) — AppConfig purchasePriceCurrency. */
  catalogCurrency: MoneyCurrency;
};

/** Убрать закупочную стоимость (пользователь без canSeePurchasePrice). */
export function stripPurchase(r: WarehouseReport): WarehouseReport {
  const clean = (s: StockSlice): StockSlice => ({ ...s, purchase: 0, areaNoPurchase: 0 });
  const rows = (x: SliceRow[]) => x.map((r) => ({ ...r, slice: clean(r.slice) }));
  return {
    ...r,
    withPurchase: false,
    stock: {
      total: clean(r.stock.total),
      byStone: rows(r.stock.byStone),
      byBlock: rows(r.stock.byBlock),
      byStatus: rows(r.stock.byStatus),
      batches: r.stock.batches.map((b) => ({ ...b, slice: clean(b.slice) })),
    },
    dead: r.dead.map((b) => ({ ...b, slice: clean(b.slice) })),
  };
}

export async function loadWarehouseReport(
  db: Db,
  args: { period: ReportPeriod; canSeePurchasePrice: boolean; now?: Date },
): Promise<WarehouseReport> {
  const now = args.now ?? new Date();
  const range = { from: args.period.from, to: args.period.toExclusive };
  const [stock, deadDays, sold, intake, names, catalogCurrency] = await Promise.all([
    loadStockReport(db, now),
    loadDeadStockDays(db),
    turnoverByStone(db, range),
    loadIntakeByStone(db, range),
    db.stoneType.findMany({ select: { id: true, name: true } }),
    loadCostCurrency(db),
  ]);
  const nameMap = new Map(names.map((n) => [n.id, n.name]));
  const nameOf = (id: string) => nameMap.get(id) ?? "—";
  const broken = await loadBrokenOffcuts(db, range, nameOf);
  const report: WarehouseReport = {
    stock,
    deadDays,
    dead: deadStock(stock.batches, now, deadDays),
    turnover: buildTurnover({
      sold,
      intake,
      stock: stock.byStone,
      periodDays: daysBetween(args.period.fromISO, args.period.toExclISO),
      nameOf,
    }),
    broken,
    withPurchase: true,
    catalogCurrency,
  };
  return args.canSeePurchasePrice ? report : stripPurchase(report);
}
