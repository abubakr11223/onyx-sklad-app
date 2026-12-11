// Тендер ТЗ T-09 — реестр отчётов: имя → доступ, разделы (вкладки), разбор
// фильтров из URL, загрузка (те же загрузчики, что у страниц /otchety —
// цифры экрана и файла совпадают) и сборка ReportDoc в ОДНОЙ валюте.
// Сборка — чистые функции (тестируются без БД).

import type { PrismaClient } from "@prisma/client";
import type { Capabilities } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/locale";
import type { MoneyCurrency } from "@/lib/clients";
import otchety, { type OtchetyT } from "@/i18n/otchety";
import { formatTashkentDate } from "@/lib/datetime";
import { previousPeriod, resolvePeriod, type PeriodPreset, type ReportPeriod } from "@/lib/reports/period";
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
import { loadWarehouseReport, type SliceRow, type StockSlice, type WarehouseReport } from "@/lib/reports/warehouse";
import { applySort, selectTables, type CellValue, type ReportColumn, type ReportDoc, type ReportTable } from "./types";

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

// ───────────────────────── Разделы (вкладки) ─────────────────────────

/** Вкладка → таблицы, которые уходят в Excel/PDF из этой вкладки ([] — все). */
export const REPORT_TABS: Record<ReportName, { key: string; tables: string[] }[]> = {
  sklad: [
    { key: "obzor", tables: [] },
    { key: "vidy", tables: ["vidy"] },
    { key: "bloki", tables: ["bloki"] },
    { key: "nelikvid", tables: ["nelikvid"] },
    { key: "oborot", tables: ["oborot"] },
    { key: "boy", tables: ["boy"] },
  ],
  prodazhi: [
    { key: "obzor", tables: ["itogi", "periody"] },
    { key: "vidy", tables: ["vidy"] },
    { key: "klienty", tables: ["klienty"] },
    { key: "menedzhery", tables: ["menedzhery"] },
    { key: "periody", tables: ["periody"] },
  ],
};

export function parseTab(name: ReportName, raw: string | null | undefined): string {
  const v = (raw ?? "").trim();
  return REPORT_TABS[name].some((t) => t.key === v) ? v : "obzor";
}

/** Вкладки склада, где нужен период (остальное — «на сегодня»). */
export const PERIOD_TABS: Record<ReportName, readonly string[]> = {
  sklad: ["oborot", "boy"],
  prodazhi: ["obzor", "vidy", "klienty", "menedzhery", "periody"],
};

export function parseCurrency(raw: string | null | undefined): MoneyCurrency | null {
  const v = (raw ?? "").trim().toUpperCase();
  return v === "UZS" || v === "USD" ? v : null;
}

/** Валюта по умолчанию для продаж — та, в которой больше продаж за период. */
export function defaultSalesCurrency(r: Pick<SalesReport, "totals">): MoneyCurrency {
  return r.totals.USD.count > r.totals.UZS.count ? "USD" : "UZS";
}

export type ReportParams = {
  p?: string | null;
  from?: string | null;
  to?: string | null;
  g?: string | null;
  cur?: string | null;
  tab?: string | null;
  sort?: string | null;
  dir?: string | null;
};

export function reportPeriod(name: ReportName, sp: ReportParams, now: Date = new Date()): { preset: PeriodPreset; period: ReportPeriod } {
  return resolvePeriod(sp, now, name === "sklad" ? "quarter" : "year");
}

const ruDate = (iso: string) => iso.split("-").reverse().join(".");
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const money = (c: bigint | null): CellValue => (c === null ? null : Number(centsToStr(c)));
const curLabel = (t: OtchetyT, c: MoneyCurrency) => t.curShort[c] ?? c;

// ───────────────────────── Склад ─────────────────────────

function sliceColumns(t: OtchetyT, first: ReportColumn, cur: MoneyCurrency, catalog: MoneyCurrency, withHint: boolean): ReportColumn[] {
  const cl = curLabel(t, cur);
  return [
    first,
    { key: "area", label: t.colArea, kind: "area", total: true },
    { key: "slabs", label: t.colSlabs, kind: "int", total: true },
    { key: "pieces", label: t.colPieces, kind: "int", total: true },
    ...(cur === catalog
      ? ([
          { key: "purchase", label: `${t.colPurchase}, ${cl}`, kind: "money", currency: cur, purchase: true, total: true },
          { key: "base", label: `${t.colBase}, ${cl}`, kind: "money", currency: cur, total: true },
        ] as ReportColumn[])
      : []),
    ...(withHint ? ([{ key: "hint", label: `${t.colHint}, ${cl}`, kind: "money", currency: cur, total: true }] as ReportColumn[]) : []),
  ];
}

function sliceCells(s: StockSlice, cur: MoneyCurrency): Record<string, CellValue> {
  return {
    area: round(s.areaM2, 3),
    slabs: Math.round(s.slabs),
    pieces: s.pieces,
    purchase: round(s.purchase, 2),
    base: round(s.base, 2),
    hint: round(cur === "UZS" ? s.hintUzs : s.hintUsd, 2),
  };
}

function sliceTable(
  t: OtchetyT,
  key: string,
  r: WarehouseReport,
  cur: MoneyCurrency,
  title: string,
  label: string,
  rows: SliceRow[],
  labelOf: (r: SliceRow) => string,
): ReportTable {
  const hint = (s: StockSlice) => (cur === "UZS" ? s.hintUzs : s.hintUsd);
  return {
    key,
    title,
    columns: sliceColumns(t, { key: "label", label, kind: "text" }, cur, r.catalogCurrency, hint(r.stock.total) > 0),
    rows: rows.map((x) => ({ label: labelOf(x), ...sliceCells(x.slice, cur) })),
  };
}

export function buildWarehouseDoc(
  r: WarehouseReport,
  period: ReportPeriod,
  locale: Locale,
  cur: MoneyCurrency,
  now: Date = new Date(),
): ReportDoc {
  const t = otchety[locale];
  const cl = curLabel(t, cur);
  const sameCur = cur === r.catalogCurrency;
  const tables: ReportTable[] = [
    sliceTable(t, "vidy", r, cur, t.byStone, t.colStone, r.stock.byStone, (x) => x.label),
    sliceTable(t, "bloki", r, cur, t.byBlock, t.colBlock, r.stock.byBlock, (x) => x.key || t.noBlock),
    sliceTable(t, "status", r, cur, t.byStatus, t.colStatus, r.stock.byStatus, (x) => t.status[x.key] ?? x.key),
    {
      key: "nelikvid",
      title: t.deadTitle(r.deadDays),
      columns: [
        { key: "stone", label: t.colStone, kind: "text" },
        { key: "batch", label: t.colBatch, kind: "text" },
        { key: "arrived", label: t.colArrived, kind: "date" },
        { key: "days", label: t.colDays, kind: "int" },
        { key: "area", label: t.colArea, kind: "area", total: true },
        { key: "slabs", label: t.colSlabs, kind: "int", total: true },
        { key: "pieces", label: t.colPieces, kind: "int", total: true },
        ...(sameCur
          ? ([
              { key: "purchase", label: `${t.colPurchase}, ${cl}`, kind: "money", currency: cur, purchase: true, total: true },
              { key: "base", label: `${t.colBase}, ${cl}`, kind: "money", currency: cur, total: true },
            ] as ReportColumn[])
          : []),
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
      key: "oborot",
      title: t.turnoverTitle,
      columns: [
        { key: "stone", label: t.colStone, kind: "text" },
        { key: "sold", label: t.colSold, kind: "area", total: true },
        { key: "sales", label: t.colSales, kind: "int", total: true },
        { key: "avgDays", label: t.colAvgDays, kind: "int" },
        { key: "intake", label: t.colIntake, kind: "area", total: true },
        { key: "stock", label: t.colStock, kind: "area", total: true },
        { key: "turnover", label: t.colTurnover, kind: "number" },
        { key: "daysOfStock", label: t.colDaysOfStock, kind: "int" },
      ],
      rows: r.turnover.map((x) => ({
        stone: x.stoneName,
        sold: round(x.soldAreaM2, 3),
        sales: x.saleCount,
        avgDays: x.avgDays === null ? null : Math.round(x.avgDays),
        intake: round(x.intakeAreaM2, 3),
        stock: round(x.endStockAreaM2, 3),
        turnover: x.turnover === null ? null : round(x.turnover, 2),
        daysOfStock: x.daysOfStock === null ? null : Math.round(x.daysOfStock),
      })),
    },
    {
      key: "boy",
      title: t.brokenTitle,
      columns: [
        { key: "stone", label: t.colStone, kind: "text" },
        { key: "kind", label: t.colKind, kind: "text" },
        { key: "count", label: t.colCount, kind: "int", total: true },
        { key: "area", label: t.colArea, kind: "area", total: true },
        { key: "noArea", label: t.colNoArea, kind: "int", total: true },
      ],
      rows: r.broken.map((b) => ({
        stone: b.stoneName,
        kind: t.kind[b.kind],
        count: b.count,
        area: round(b.areaM2, 3),
        noArea: b.noAreaCount,
      })),
    },
  ];
  return {
    name: "sklad",
    title: t.warehouseTitle,
    range: { fromISO: period.fromISO, toISO: period.toISO },
    filters: [
      { label: t.filterPeriod, value: `${ruDate(period.fromISO)} — ${ruDate(period.toISO)}` },
      { label: t.currencyLabel, value: cl },
      { label: t.filterDeadDays, value: String(r.deadDays) },
    ],
    tables,
    generatedAt: now,
  };
}

// ───────────────────────── Продажи ─────────────────────────

function moneyCols(t: OtchetyT, cur: MoneyCurrency, withProfit: boolean): ReportColumn[] {
  const cl = curLabel(t, cur);
  return [
    { key: "revenue", label: `${t.colRevenue}, ${cl}`, kind: "money", currency: cur, total: true },
    { key: "count", label: t.colDeals, kind: "int", total: true },
    { key: "avgCheck", label: `${t.colAvgCheck}, ${cl}`, kind: "money", currency: cur },
    ...(withProfit
      ? ([{ key: "profit", label: `${t.colProfit}, ${cl}`, kind: "money", currency: cur, purchase: true, total: true }] as ReportColumn[])
      : []),
  ];
}

function aggCells(a: MoneyAgg, total: bigint): Record<string, CellValue> {
  return {
    revenue: money(a.revenue),
    count: a.count,
    avgCheck: money(averageCheck(a)),
    area: Number(milliToStr(a.areaMilli)),
    profit: money(grossProfit(a)),
    share: total > 0n ? Number((a.revenue * 1000n) / total) / 10 : null,
  };
}

function groupTable(t: OtchetyT, key: string, title: string, label: string, rows: GroupRow[], cur: MoneyCurrency, withProfit: boolean): ReportTable {
  const list = rows.filter((g) => (g.byCurrency[cur]?.count ?? 0) > 0);
  const total = list.reduce((n, g) => n + (g.byCurrency[cur]?.revenue ?? 0n), 0n);
  return {
    key,
    title,
    columns: [
      { key: "label", label, kind: "text" },
      ...moneyCols(t, cur, withProfit),
      { key: "share", label: `${t.colShare}, %`, kind: "number" },
      ...(key === "vidy" ? ([{ key: "area", label: t.colArea, kind: "area", total: true }] as ReportColumn[]) : []),
    ],
    rows: list.map((g) => ({ label: g.label, ...aggCells(g.byCurrency[cur]!, total) })),
  };
}

export function segmentLabeler(locale: Locale): (k: SegmentKey) => string {
  const t = otchety[locale];
  return (k) => t.segment[k] ?? k;
}

export function buildSalesDoc(r: SalesReport, locale: Locale, cur: MoneyCurrency, now: Date = new Date()): ReportDoc {
  const t = otchety[locale];
  const cl = curLabel(t, cur);
  const withProfit = r.withProfit && cur === r.costCurrency;
  const a = r.totals[cur];
  const p = r.prevTotals[cur];
  const tables: ReportTable[] = [
    {
      key: "itogi",
      title: t.revenue,
      columns: [
        { key: "revenue", label: `${t.colRevenue}, ${cl}`, kind: "money", currency: cur },
        { key: "prevRevenue", label: `${t.colRevenue} (${t.prevShort}), ${cl}`, kind: "money", currency: cur },
        { key: "delta", label: "Δ %", kind: "number" },
        { key: "count", label: t.colDeals, kind: "int" },
        { key: "avgCheck", label: `${t.colAvgCheck}, ${cl}`, kind: "money", currency: cur },
        ...(withProfit
          ? ([
              { key: "profit", label: `${t.colProfit}, ${cl}`, kind: "money", currency: cur, purchase: true },
              { key: "prevProfit", label: `${t.colProfit} (${t.prevShort}), ${cl}`, kind: "money", currency: cur, purchase: true },
            ] as ReportColumn[])
          : []),
      ],
      rows: [
        {
          revenue: money(a.revenue),
          prevRevenue: money(p.revenue),
          delta: deltaPercent(a.revenue, p.revenue),
          count: a.count,
          avgCheck: money(averageCheck(a)),
          profit: money(grossProfit(a)),
          prevProfit: money(grossProfit(p)),
        },
      ],
    },
    groupTable(t, "vidy", t.topStones, t.colStone, r.stones, cur, withProfit),
    groupTable(t, "klienty", t.segmentsTitle, t.colSegment, r.segments, cur, withProfit),
    groupTable(t, "menedzhery", t.managersTitle, t.colManager, r.managers, cur, withProfit),
    {
      key: "periody",
      title: t.trendTitle,
      columns: [{ key: "bucket", label: t.colBucket, kind: "text" }, ...moneyCols(t, cur, withProfit)],
      rows: r.trend.map((pt) => {
        const x = pt.byCurrency[cur];
        return { bucket: ruDate(pt.key), ...aggCells(x, 0n) };
      }),
    },
  ];
  return {
    name: "prodazhi",
    title: t.salesTitle,
    range: { fromISO: r.period.fromISO, toISO: r.period.toISO },
    filters: [
      { label: t.filterPeriod, value: `${ruDate(r.period.fromISO)} — ${ruDate(r.period.toISO)}` },
      { label: t.filterGran, value: t.gran[r.period.gran] },
      { label: t.currencyLabel, value: cl },
    ],
    tables,
    generatedAt: now,
  };
}

// ───────────────────────── Загрузка ─────────────────────────

/** Экспорт/печать: раздел (вкладка), валюта, период и сортировка — как на экране. */
export async function loadReportDoc(
  db: PrismaClient,
  name: ReportName,
  sp: ReportParams,
  caps: Capabilities,
  locale: Locale,
  now: Date = new Date(),
): Promise<ReportDoc> {
  const tab = parseTab(name, sp.tab);
  const keys = REPORT_TABS[name].find((x) => x.key === tab)?.tables ?? [];
  const { period } = reportPeriod(name, sp, now);
  let doc: ReportDoc;
  if (name === "sklad") {
    const r = await loadWarehouseReport(db, { period, canSeePurchasePrice: caps.canSeePurchasePrice, now });
    doc = buildWarehouseDoc(r, period, locale, parseCurrency(sp.cur) ?? r.catalogCurrency, now);
    // Разделы «на сегодня» (по видам, блокам, неликвид) от периода не зависят.
    if (tab !== "obzor" && !PERIOD_TABS.sklad.includes(tab)) {
      const label = otchety[locale].filterPeriod;
      doc = { ...doc, filters: doc.filters.filter((f) => f.label !== label) };
    }
  } else {
    const r = await loadSalesReport(db, {
      period,
      prev: previousPeriod(period),
      canSeePurchasePrice: caps.canSeePurchasePrice,
      segmentLabel: segmentLabeler(locale),
      unknownLabel: otchety[locale].unknown,
    });
    doc = buildSalesDoc(r, locale, parseCurrency(sp.cur) ?? defaultSalesCurrency(r), now);
  }
  return applySort(selectTables(doc, keys), sp.sort, sp.dir);
}
