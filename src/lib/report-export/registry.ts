// Тендер ТЗ T-09 — реестр отчётов: имя → доступ, разбор фильтров из URL,
// загрузка (те же загрузчики, что у страниц /otchety — цифры совпадают с UI)
// и сборка ReportDoc. Сборка — чистые функции (тестируются без БД).

import type { PrismaClient } from "@prisma/client";
import type { Capabilities } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/locale";
import type { MoneyCurrency } from "@/lib/clients";
import otchety, { type OtchetyT } from "@/i18n/otchety";
import { formatTashkentDate } from "@/lib/datetime";
import {
  addDaysISO,
  isIsoDate,
  parseReportPeriod,
  previousPeriod,
  tashkentDayStart,
  type ReportPeriod,
} from "@/lib/reports/period";
import { todayTashkentISO } from "@/lib/datetime";
import {
  averageCheck,
  centsToStr,
  deltaPercent,
  grossProfit,
  loadSalesReport,
  milliToStr,
  type GroupRow,
  type MoneyAgg,
  type SalesReport,
  type SegmentKey,
} from "@/lib/reports/sales";
import {
  brokenTotals,
  loadWarehouseReport,
  type SliceRow,
  type StockSlice,
  type WarehouseReport,
} from "@/lib/reports/warehouse";
import type { CellValue, ReportColumn, ReportDoc, ReportTable } from "./types";

export type ReportName = "sklad" | "prodazhi";
export const REPORT_NAMES: readonly ReportName[] = ["sklad", "prodazhi"];

export function isReportName(v: unknown): v is ReportName {
  return typeof v === "string" && (REPORT_NAMES as readonly string[]).includes(v);
}

/**
 * Доступ (deny by default):
 * - склад — владелец и менеджер (видят цены и точные остатки); закупочная
 *   стоимость — только с canSeePurchasePrice;
 * - продажи — только владелец (все продажи всех менеджеров, прибыль).
 */
export function canSeeReport(name: ReportName, caps: Capabilities): boolean {
  if (name === "sklad") return caps.canSeePrices && caps.canSeeExactRemainder;
  if (name === "prodazhi") return caps.canSeeAllClients && caps.canSeePrices;
  return false;
}

export function canSeeAnyReport(caps: Capabilities): boolean {
  return REPORT_NAMES.some((n) => canSeeReport(n, caps));
}

export type ReportParams = { from?: string | null; to?: string | null; g?: string | null };

/** Склад: период оборачиваемости/боя; по умолчанию последние 90 дней. */
export function warehousePeriod(sp: ReportParams, now: Date = new Date()): ReportPeriod {
  const from = (sp.from ?? "").trim();
  const to = (sp.to ?? "").trim();
  if (isIsoDate(from) && isIsoDate(to) && from <= to) return parseReportPeriod(sp, now, "month");
  const toExclISO = addDaysISO(todayTashkentISO(now), 1);
  const fromISO = addDaysISO(toExclISO, -90);
  return {
    gran: "month",
    fromISO,
    toISO: addDaysISO(toExclISO, -1),
    toExclISO,
    from: tashkentDayStart(fromISO),
    toExclusive: tashkentDayStart(toExclISO),
  };
}

export function salesPeriod(sp: ReportParams, now: Date = new Date()): ReportPeriod {
  return parseReportPeriod(sp, now, "month");
}

const ruDate = (iso: string) => iso.split("-").reverse().join(".");
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const money = (c: bigint | null): CellValue => (c === null ? null : Number(centsToStr(c)));

// ───────────────────────── Склад ─────────────────────────

function sliceColumns(t: OtchetyT, first: ReportColumn, cur: MoneyCurrency): ReportColumn[] {
  return [
    first,
    { key: "area", label: t.colArea, kind: "area" },
    { key: "slabs", label: t.colSlabs, kind: "int" },
    { key: "pieces", label: t.colPieces, kind: "int" },
    { key: "purchase", label: `${t.colPurchase}, ${cur}`, kind: "money", purchase: true },
    { key: "base", label: `${t.colBase}, ${cur}`, kind: "money" },
    { key: "hintUzs", label: t.colHintUzs, kind: "money" },
    { key: "hintUsd", label: t.colHintUsd, kind: "money" },
  ];
}

function sliceCells(s: StockSlice): Record<string, CellValue> {
  return {
    area: round(s.areaM2, 3),
    slabs: Math.round(s.slabs),
    pieces: s.pieces,
    purchase: round(s.purchase, 2),
    base: round(s.base, 2),
    hintUzs: round(s.hintUzs, 2),
    hintUsd: round(s.hintUsd, 2),
  };
}

function sliceTable(
  t: OtchetyT,
  cur: MoneyCurrency,
  title: string,
  label: string,
  rows: SliceRow[],
  total: StockSlice,
  labelOf: (r: SliceRow) => string,
): ReportTable {
  return {
    title,
    columns: sliceColumns(t, { key: "label", label, kind: "text" }, cur),
    rows: rows.map((r) => ({ label: labelOf(r), ...sliceCells(r.slice) })),
    footer: { label: t.total, ...sliceCells(total) },
    note: t.pricesPerM2,
  };
}

export function buildWarehouseDoc(r: WarehouseReport, period: ReportPeriod, locale: Locale, now: Date = new Date()): ReportDoc {
  const t = otchety[locale];
  const total = r.stock.total;
  const tables: ReportTable[] = [
    sliceTable(t, r.catalogCurrency, t.byStone, t.colStone, r.stock.byStone, total, (x) => x.label),
    sliceTable(t, r.catalogCurrency, t.byBlock, t.colBlock, r.stock.byBlock, total, (x) => x.key || t.noBlock),
    sliceTable(t, r.catalogCurrency, t.byStatus, t.colStatus, r.stock.byStatus, total, (x) => t.status[x.key] ?? x.key),
    {
      title: t.turnoverTitle,
      note: t.turnoverHint,
      columns: [
        { key: "stone", label: t.colStone, kind: "text" },
        { key: "sold", label: t.colSold, kind: "area" },
        { key: "sales", label: t.colSales, kind: "int" },
        { key: "avgDays", label: t.colAvgDays, kind: "number" },
        { key: "intake", label: t.colIntake, kind: "area" },
        { key: "stock", label: t.colStock, kind: "area" },
        { key: "avgStock", label: t.colAvgStock, kind: "area" },
        { key: "turnover", label: t.colTurnover, kind: "number" },
        { key: "daysOfStock", label: t.colDaysOfStock, kind: "int" },
      ],
      rows: r.turnover.map((x) => ({
        stone: x.stoneName,
        sold: round(x.soldAreaM2, 3),
        sales: x.saleCount,
        avgDays: x.avgDays,
        intake: round(x.intakeAreaM2, 3),
        stock: round(x.endStockAreaM2, 3),
        avgStock: round(x.avgStockAreaM2, 3),
        turnover: x.turnover === null ? null : round(x.turnover, 2),
        daysOfStock: x.daysOfStock === null ? null : Math.round(x.daysOfStock),
      })),
    },
    {
      title: t.deadTitle(r.deadDays),
      note: t.deadHint,
      columns: [
        { key: "stone", label: t.colStone, kind: "text" },
        { key: "batch", label: t.colBatch, kind: "text" },
        { key: "arrived", label: t.colArrived, kind: "date" },
        { key: "days", label: t.colDays, kind: "int" },
        { key: "area", label: t.colArea, kind: "area" },
        { key: "slabs", label: t.colSlabs, kind: "int" },
        { key: "pieces", label: t.colPieces, kind: "int" },
        { key: "purchase", label: `${t.colPurchase}, ${r.catalogCurrency}`, kind: "money", purchase: true },
        { key: "base", label: `${t.colBase}, ${r.catalogCurrency}`, kind: "money" },
      ],
      rows: r.dead.map((d) => ({
        stone: d.stoneName,
        batch: d.code,
        arrived: formatTashkentDate(d.arrivedAt),
        days: d.days,
        area: round(d.slice.areaM2, 3),
        slabs: Math.round(d.slice.slabs),
        pieces: d.slice.pieces,
        purchase: round(d.slice.purchase, 2),
        base: round(d.slice.base, 2),
      })),
    },
    {
      title: t.brokenTitle,
      columns: [
        { key: "stone", label: t.colStone, kind: "text" },
        { key: "kind", label: t.colKind, kind: "text" },
        { key: "count", label: t.colCount, kind: "int" },
        { key: "area", label: t.colArea, kind: "area" },
        { key: "noArea", label: t.colNoArea, kind: "int" },
      ],
      rows: r.broken.map((b) => ({
        stone: b.stoneName,
        kind: t.kind[b.kind],
        count: b.count,
        area: round(b.areaM2, 3),
        noArea: b.noAreaCount,
      })),
      footer: (() => {
        const bt = brokenTotals(r.broken);
        return {
          stone: t.total,
          kind: "",
          count: bt.BROKEN.count + bt.OFFCUT.count,
          area: round(bt.BROKEN.areaM2 + bt.OFFCUT.areaM2, 3),
          noArea: null,
        };
      })(),
    },
  ];
  return {
    name: "sklad",
    title: t.warehouseTitle,
    range: { fromISO: period.fromISO, toISO: period.toISO },
    filters: [
      { label: t.filterPeriod, value: `${ruDate(period.fromISO)} — ${ruDate(period.toISO)}` },
      { label: t.filterDeadDays, value: String(r.deadDays) },
    ],
    tables,
    generatedAt: now,
  };
}

// ───────────────────────── Продажи ─────────────────────────

const CURRENCIES: readonly MoneyCurrency[] = ["UZS", "USD"];

function aggCells(a: MoneyAgg): Record<string, CellValue> {
  return {
    currency: a.currency,
    revenue: money(a.revenue),
    count: a.count,
    avgCheck: money(averageCheck(a)),
    area: Number(milliToStr(a.areaMilli)),
    profit: money(grossProfit(a)),
    costed: a.costedCount,
  };
}

function groupTable(t: OtchetyT, title: string, label: string, rows: GroupRow[]): ReportTable {
  return {
    title,
    columns: [
      { key: "label", label, kind: "text" },
      { key: "currency", label: t.colCurrency, kind: "text" },
      { key: "revenue", label: t.colRevenue, kind: "money" },
      { key: "count", label: t.colDeals, kind: "int" },
      { key: "avgCheck", label: t.colAvgCheck, kind: "money" },
      { key: "area", label: t.colArea, kind: "area" },
      { key: "profit", label: t.colProfit, kind: "money", purchase: true },
    ],
    rows: rows.flatMap((g) =>
      CURRENCIES.flatMap((c) => {
        const a = g.byCurrency[c];
        return a && a.count > 0 ? [{ label: g.label, ...aggCells(a) }] : [];
      }),
    ),
  };
}

export function segmentLabeler(locale: Locale): (k: SegmentKey) => string {
  const t = otchety[locale];
  return (k) => t.segment[k] ?? k;
}

export function buildSalesDoc(r: SalesReport, locale: Locale, now: Date = new Date()): ReportDoc {
  const t = otchety[locale];
  const tables: ReportTable[] = [
    {
      title: t.revenue,
      note: r.withProfit ? t.profitHint(r.costCurrency) : undefined,
      columns: [
        { key: "currency", label: t.colCurrency, kind: "text" },
        { key: "revenue", label: t.colRevenue, kind: "money" },
        { key: "prevRevenue", label: `${t.colRevenue} (${ruDate(r.prev.fromISO)} — ${ruDate(r.prev.toISO)})`, kind: "money" },
        { key: "delta", label: "Δ %", kind: "number" },
        { key: "count", label: t.colDeals, kind: "int" },
        { key: "avgCheck", label: t.colAvgCheck, kind: "money" },
        { key: "profit", label: t.colProfit, kind: "money", purchase: true },
        { key: "prevProfit", label: `${t.colProfit} (${t.prevShort})`, kind: "money", purchase: true },
      ],
      rows: CURRENCIES.flatMap((c) => {
        const a = r.totals[c];
        const p = r.prevTotals[c];
        if (a.count === 0 && p.count === 0) return [];
        return [
          {
            currency: c,
            revenue: money(a.revenue),
            prevRevenue: money(p.revenue),
            delta: deltaPercent(a.revenue, p.revenue),
            count: a.count,
            avgCheck: money(averageCheck(a)),
            profit: money(grossProfit(a)),
            prevProfit: money(grossProfit(p)),
          },
        ];
      }),
    },
    {
      title: t.trendTitle,
      columns: [
        { key: "bucket", label: t.colBucket, kind: "text" },
        { key: "currency", label: t.colCurrency, kind: "text" },
        { key: "revenue", label: t.colRevenue, kind: "money" },
        { key: "count", label: t.colDeals, kind: "int" },
        { key: "avgCheck", label: t.colAvgCheck, kind: "money" },
        { key: "profit", label: t.colProfit, kind: "money", purchase: true },
      ],
      rows: r.trend.flatMap((pt) =>
        CURRENCIES.flatMap((c) => {
          const a = pt.byCurrency[c];
          return a.count > 0 ? [{ bucket: ruDate(pt.key), ...aggCells(a) }] : [];
        }),
      ),
    },
    groupTable(t, t.topStones, t.colStone, r.stones),
    groupTable(t, t.segmentsTitle, t.colSegment, r.segments),
    groupTable(t, t.managersTitle, t.colManager, r.managers),
  ];
  return {
    name: "prodazhi",
    title: t.salesTitle,
    range: { fromISO: r.period.fromISO, toISO: r.period.toISO },
    filters: [
      { label: t.filterPeriod, value: `${ruDate(r.period.fromISO)} — ${ruDate(r.period.toISO)}` },
      { label: t.filterGran, value: t.gran[r.period.gran] },
      { label: t.filterCostCurrency, value: r.costCurrency },
    ],
    tables,
    generatedAt: now,
  };
}

// ───────────────────────── Загрузка ─────────────────────────

export async function loadReportDoc(
  db: PrismaClient,
  name: ReportName,
  sp: ReportParams,
  caps: Capabilities,
  locale: Locale,
  now: Date = new Date(),
): Promise<ReportDoc> {
  if (name === "sklad") {
    const period = warehousePeriod(sp, now);
    const r = await loadWarehouseReport(db, { period, canSeePurchasePrice: caps.canSeePurchasePrice, now });
    return buildWarehouseDoc(r, period, locale, now);
  }
  const period = salesPeriod(sp, now);
  const r = await loadSalesReport(db, {
    period,
    prev: previousPeriod(period),
    canSeePurchasePrice: caps.canSeePurchasePrice,
    segmentLabel: segmentLabeler(locale),
    unknownLabel: otchety[locale].unknown,
  });
  return buildSalesDoc(r, locale, now);
}
