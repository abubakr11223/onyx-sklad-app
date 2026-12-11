// Тендер ТЗ T-10 (§4.8.2, §4.8.3) — отчёты по продажам: выручка, валовая
// прибыль, динамика с прошлым периодом, топ видов, тип клиента, средний чек,
// менеджеры.
//
// Правила (docs/tz-audit-2026-08-09.md §3):
// - выручка — активные продажи (returnedAt IS NULL), частичные возвраты
//   вычитаются: price − returnedAmount (как sale-net.ts);
// - UZS и USD НИКОГДА не складываются: каждая строка — одна валюта;
// - себестоимость = м² продажи × закупочная цена партии (Batch.purchasePrice,
//   иначе StoneType.purchasePrice). Закупочные цены каталога в базе без
//   валюты; их валюта — AppConfig `purchasePriceCurrency` (по умолчанию USD).
//   Прибыль считается ТОЛЬКО для продаж в этой валюте и с известной
//   себестоимостью; покрытие (сколько продаж посчитано) показываем рядом;
// - агрегация в SQL (GROUP BY), JS только складывает готовые группы.

import { Prisma, type PrismaClient } from "@prisma/client";
import { centsToStr, decToCents, decToMilli, milliToStr } from "@/lib/svodka-ratings";
import type { MoneyCurrency } from "@/lib/clients";
import { bucketStart, bucketsInRange, type Granularity, type ReportPeriod } from "./period";

type Db = PrismaClient;
type Dec = { toString(): string } | null | undefined;

export const COST_CURRENCY_KEY = "purchasePriceCurrency";

export function parseCostCurrency(raw: string | null | undefined): MoneyCurrency {
  return (raw ?? "").trim().toUpperCase() === "UZS" ? "UZS" : "USD";
}

export async function loadCostCurrency(db: Db): Promise<MoneyCurrency> {
  try {
    const row = await db.appConfig.findUnique({ where: { key: COST_CURRENCY_KEY } });
    return parseCostCurrency(row?.value);
  } catch {
    return "USD";
  }
}

// ───────────────────────── Строки SQL ─────────────────────────

/** Одна группа из SQL: ключ × валюта. */
export type SaleGroupRow = {
  key: string | null;
  currency: string;
  revenue: Dec;
  /** Себестоимость продаж с известной ценой закупки (в валюте закупки). */
  cost: Dec;
  /** Выручка тех же продаж, у которых себестоимость известна. */
  costedRevenue: Dec;
  area: Dec;
  cnt: bigint | number;
  costed: bigint | number;
};

/** Деньги одной валюты (центы — без плавающих хвостов). */
export type MoneyAgg = {
  currency: MoneyCurrency;
  revenue: bigint;
  cost: bigint;
  costedRevenue: bigint;
  areaMilli: bigint;
  count: number;
  costedCount: number;
};

export function emptyAgg(currency: MoneyCurrency): MoneyAgg {
  return { currency, revenue: 0n, cost: 0n, costedRevenue: 0n, areaMilli: 0n, count: 0, costedCount: 0 };
}

function toCurrency(v: string): MoneyCurrency | null {
  return v === "UZS" || v === "USD" ? v : null;
}

export function addGroup(acc: MoneyAgg, r: SaleGroupRow): MoneyAgg {
  acc.revenue += decToCents(r.revenue);
  acc.cost += decToCents(r.cost);
  acc.costedRevenue += decToCents(r.costedRevenue);
  acc.areaMilli += decToMilli(r.area);
  acc.count += Number(r.cnt);
  acc.costedCount += Number(r.costed);
  return acc;
}

/** Валовая прибыль: выручка с известной себестоимостью − себестоимость. null — нет данных. */
export function grossProfit(a: MoneyAgg): bigint | null {
  return a.costedCount > 0 ? a.costedRevenue - a.cost : null;
}

/** Средний чек (центы), null — нет продаж. */
export function averageCheck(a: MoneyAgg): bigint | null {
  return a.count > 0 ? a.revenue / BigInt(a.count) : null;
}

/** Изменение к прошлому периоду, %, одна десятая. null — прошлого нет. */
export function deltaPercent(cur: bigint, prev: bigint): number | null {
  if (prev === 0n) return null;
  const tenth = ((cur - prev) * 1000n) / (prev < 0n ? -prev : prev);
  return Number(tenth) / 10;
}

export { centsToStr, milliToStr };

// ───────────────────────── Динамика ─────────────────────────

export type TrendPoint = { key: string; byCurrency: Record<MoneyCurrency, MoneyAgg> };

/**
 * Дни из SQL (key = YYYY-MM-DD) → корзины периода. Корзины без продаж —
 * нулевые (график без «дыр»). Дни вне периода отбрасываются.
 */
export function foldTrend(rows: readonly SaleGroupRow[], period: ReportPeriod): TrendPoint[] {
  const keys = bucketsInRange(period.fromISO, period.toExclISO, period.gran);
  const map = new Map<string, TrendPoint>(
    keys.map((k) => [k, { key: k, byCurrency: { UZS: emptyAgg("UZS"), USD: emptyAgg("USD") } }]),
  );
  for (const r of rows) {
    const cur = toCurrency(r.currency);
    if (!cur || !r.key || r.key < period.fromISO || r.key >= period.toExclISO) continue;
    const p = map.get(bucketStart(r.key, period.gran));
    if (p) addGroup(p.byCurrency[cur], r);
  }
  return keys.map((k) => map.get(k)!);
}

/** Итог по валютам за [fromISO, toExclISO) из дневных строк. */
export function totalsInRange(
  rows: readonly SaleGroupRow[],
  fromISO: string,
  toExclISO: string,
): Record<MoneyCurrency, MoneyAgg> {
  const out = { UZS: emptyAgg("UZS"), USD: emptyAgg("USD") };
  for (const r of rows) {
    const cur = toCurrency(r.currency);
    if (!cur || !r.key || r.key < fromISO || r.key >= toExclISO) continue;
    addGroup(out[cur], r);
  }
  return out;
}

// ───────────────────────── Группы (вид / сегмент / менеджер) ─────────────────────────

export type GroupRow = {
  key: string;
  label: string;
  byCurrency: Partial<Record<MoneyCurrency, MoneyAgg>>;
};

/** SQL-группы → строки с подписью; сортировка: UZS ↓, затем USD ↓ (валюты не складываются). */
export function buildGroups(
  rows: readonly SaleGroupRow[],
  labelOf: (key: string) => string,
): GroupRow[] {
  const map = new Map<string, GroupRow>();
  for (const r of rows) {
    const cur = toCurrency(r.currency);
    if (!cur) continue;
    const key = r.key ?? "";
    const g = map.get(key) ?? { key, label: labelOf(key), byCurrency: {} };
    g.byCurrency[cur] = addGroup(g.byCurrency[cur] ?? emptyAgg(cur), r);
    map.set(key, g);
  }
  const rev = (g: GroupRow, c: MoneyCurrency) => g.byCurrency[c]?.revenue ?? 0n;
  return [...map.values()].sort((a, b) => {
    const du = rev(b, "UZS") - rev(a, "UZS");
    if (du !== 0n) return du > 0n ? 1 : -1;
    const dd = rev(b, "USD") - rev(a, "USD");
    if (dd !== 0n) return dd > 0n ? 1 : -1;
    return a.label.localeCompare(b.label);
  });
}

/**
 * Сегмент клиента: подробный тип (Client.kind, T-02), если указан; иначе
 * B2C/B2B (Client.type); продажа без карточки — NONE.
 */
export type SegmentKey =
  | "INDIVIDUAL"
  | "COMPANY"
  | "DESIGN_STUDIO"
  | "CONTRACTOR"
  | "DEVELOPER"
  | "B2C"
  | "B2B"
  | "NONE";

export function segmentKey(kind: string | null | undefined, type: string | null | undefined): SegmentKey {
  const k = (kind ?? "").trim();
  if (["INDIVIDUAL", "COMPANY", "DESIGN_STUDIO", "CONTRACTOR", "DEVELOPER"].includes(k)) {
    return k as SegmentKey;
  }
  if (type === "B2B" || type === "B2C") return type;
  return "NONE";
}

// ───────────────────────── SQL ─────────────────────────

/**
 * Продажа → м², себестоимость, вид, дни на складе. Одна база для всех
 * группировок — цифры отчётов совпадают между собой и с экспортом.
 */
function saleBase(range: { from: Date; to: Date }, costCurrency: MoneyCurrency): Prisma.Sql {
  return Prisma.sql`
    WITH u AS (
      SELECT
        sr.id,
        sr.currency::text AS currency,
        sr."managerId" AS "managerId",
        to_char(sr."soldAt" + interval '5 hours', 'YYYY-MM-DD') AS "saleDay",
        GREATEST(COALESCE(sr.price, 0) - sr."returnedAmount", 0) AS revenue,
        COALESCE(sl."stoneTypeId", pc."stoneTypeId", ub."stoneTypeId") AS "stoneTypeId",
        cl.kind::text AS "clientKind",
        cl.type::text AS "clientType",
        ub."arrivedAt" AS "arrivedAt",
        sr."soldAt" AS "soldAt",
        CASE
          WHEN sr."targetType" = 'SLAB'
            THEN COALESCE(sl."areaM2", ub."areaTotalM2" / NULLIF(ub."slabsTotal", 0))
          WHEN sr."targetType" = 'PIECE' THEN pc."areaM2"
          ELSE COALESCE(
            GREATEST(sr."qtyAreaM2" - sr."returnedAreaM2", 0),
            GREATEST(COALESCE(sr."qtySlabs", 0) - sr."returnedSlabs", 0)
              * ub."areaTotalM2" / NULLIF(ub."slabsTotal", 0)
          )
        END AS area,
        COALESCE(ub."purchasePrice", st."purchasePrice") AS "unitCost"
      FROM "SaleRecord" sr
      LEFT JOIN "Slab" sl ON sl.id = sr."slabId"
      LEFT JOIN "Piece" pc ON pc.id = sr."pieceId"
      LEFT JOIN "Batch" ub ON ub.id = COALESCE(sr."batchId", sl."batchId", pc."batchId")
      LEFT JOIN "StoneType" st ON st.id = COALESCE(sl."stoneTypeId", pc."stoneTypeId", ub."stoneTypeId")
      LEFT JOIN "Client" cl ON cl.id = sr."clientId"
      WHERE sr."returnedAt" IS NULL
        AND sr."soldAt" >= ${range.from}
        AND sr."soldAt" < ${range.to}
    ),
    s AS (
      SELECT u.*,
        CASE WHEN u.currency = ${costCurrency} AND u.area IS NOT NULL AND u."unitCost" IS NOT NULL
          THEN u.area * u."unitCost" END AS cost
      FROM u
    )`;
}

export type SaleDimension = "day" | "stoneType" | "segment" | "manager";

const DIMENSION_SQL: Record<SaleDimension, Prisma.Sql> = {
  day: Prisma.sql`s."saleDay"`,
  stoneType: Prisma.sql`s."stoneTypeId"`,
  segment: Prisma.sql`COALESCE(s."clientKind", s."clientType", 'NONE')`,
  manager: Prisma.sql`s."managerId"`,
};

/** GROUP BY ключ × валюта (продажи без валюты — legacy — не входят в деньги). */
export async function groupSales(
  db: Db,
  range: { from: Date; to: Date },
  costCurrency: MoneyCurrency,
  dim: SaleDimension,
): Promise<SaleGroupRow[]> {
  const keyExpr = DIMENSION_SQL[dim];
  return db.$queryRaw<SaleGroupRow[]>`
    ${saleBase(range, costCurrency)}
    SELECT ${keyExpr} AS "key", s.currency AS "currency",
      ROUND(SUM(s.revenue), 2) AS revenue,
      ROUND(SUM(s.cost), 2) AS cost,
      ROUND(SUM(s.revenue) FILTER (WHERE s.cost IS NOT NULL), 2) AS "costedRevenue",
      ROUND(SUM(s.area), 3) AS area,
      COUNT(*) AS cnt,
      COUNT(s.cost) AS costed
    FROM s
    WHERE s.currency IS NOT NULL
    GROUP BY 1, 2`;
}

/** Оборачиваемость по видам: м² продаж и средние дни «приёмка → продажа» (все валюты). */
export type TurnoverSqlRow = {
  stoneTypeId: string | null;
  area: Dec;
  cnt: bigint | number;
  avgDays: Dec;
};

export async function turnoverByStone(db: Db, range: { from: Date; to: Date }): Promise<TurnoverSqlRow[]> {
  return db.$queryRaw<TurnoverSqlRow[]>`
    ${saleBase(range, "USD")}
    SELECT s."stoneTypeId" AS "stoneTypeId",
      ROUND(SUM(s.area), 3) AS area,
      COUNT(*) AS cnt,
      ROUND((AVG(EXTRACT(EPOCH FROM (s."soldAt" - s."arrivedAt")) / 86400.0)
        FILTER (WHERE s."arrivedAt" IS NOT NULL AND s."soldAt" >= s."arrivedAt"))::numeric, 1) AS "avgDays"
    FROM s
    GROUP BY 1`;
}

// ───────────────────────── Загрузка отчёта ─────────────────────────

export type SalesReport = {
  period: ReportPeriod;
  prev: ReportPeriod;
  costCurrency: MoneyCurrency;
  /** Видна ли себестоимость/прибыль этому пользователю. */
  withProfit: boolean;
  trend: TrendPoint[];
  totals: Record<MoneyCurrency, MoneyAgg>;
  prevTotals: Record<MoneyCurrency, MoneyAgg>;
  stones: GroupRow[];
  segments: GroupRow[];
  managers: GroupRow[];
};

/** Убрать себестоимость из агрегата (пользователь без canSeePurchasePrice). */
function hideCost(a: MoneyAgg): MoneyAgg {
  return { ...a, cost: 0n, costedRevenue: 0n, costedCount: 0 };
}

export function stripCosts(r: SalesReport): SalesReport {
  const g = (rows: GroupRow[]) =>
    rows.map((x) => ({
      ...x,
      byCurrency: Object.fromEntries(
        Object.entries(x.byCurrency).map(([k, v]) => [k, v ? hideCost(v) : v]),
      ) as GroupRow["byCurrency"],
    }));
  const rec = (x: Record<MoneyCurrency, MoneyAgg>) => ({ UZS: hideCost(x.UZS), USD: hideCost(x.USD) });
  return {
    ...r,
    withProfit: false,
    trend: r.trend.map((p) => ({ ...p, byCurrency: rec(p.byCurrency) })),
    totals: rec(r.totals),
    prevTotals: rec(r.prevTotals),
    stones: g(r.stones),
    segments: g(r.segments),
    managers: g(r.managers),
  };
}

export async function loadSalesReport(
  db: Db,
  args: {
    period: ReportPeriod;
    prev: ReportPeriod;
    canSeePurchasePrice: boolean;
    segmentLabel: (k: SegmentKey) => string;
    unknownLabel: string;
  },
): Promise<SalesReport> {
  const { period, prev } = args;
  const costCurrency = await loadCostCurrency(db);
  const range = { from: period.from, to: period.toExclusive };
  const [days, stoneRows, segmentRows, managerRows] = await Promise.all([
    groupSales(db, { from: prev.from, to: period.toExclusive }, costCurrency, "day"),
    groupSales(db, range, costCurrency, "stoneType"),
    groupSales(db, range, costCurrency, "segment"),
    groupSales(db, range, costCurrency, "manager"),
  ]);
  const stoneIds = [...new Set(stoneRows.map((r) => r.key).filter((k): k is string => !!k))];
  const managerIds = [...new Set(managerRows.map((r) => r.key).filter((k): k is string => !!k))];
  const [stones, users] = await Promise.all([
    stoneIds.length
      ? db.stoneType.findMany({ where: { id: { in: stoneIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
    managerIds.length
      ? db.user.findMany({ where: { id: { in: managerIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);
  const stoneName = new Map(stones.map((s) => [s.id, s.name]));
  const userName = new Map(users.map((u) => [u.id, u.name]));

  const report: SalesReport = {
    period,
    prev,
    costCurrency,
    withProfit: true,
    trend: foldTrend(days, period),
    totals: totalsInRange(days, period.fromISO, period.toExclISO),
    prevTotals: totalsInRange(days, prev.fromISO, prev.toExclISO),
    stones: buildGroups(stoneRows, (k) => stoneName.get(k) ?? args.unknownLabel),
    segments: buildGroups(segmentRows, (k) => args.segmentLabel(segmentKey(k, k))),
    managers: buildGroups(managerRows, (k) => userName.get(k) ?? args.unknownLabel),
  };
  return args.canSeePurchasePrice ? report : stripCosts(report);
}

export type { Granularity };
