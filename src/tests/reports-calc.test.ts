// Тендер ТЗ T-08 / T-10 — чистые расчёты отчётов: периоды и корзины,
// выручка/прибыль/средний чек (сум и $ раздельно), склад (масса партии = та
// же формула §3), неликвид, оборачиваемость, критические события, график.
import { describe, expect, it } from "vitest";
import {
  bucketStart,
  bucketsInRange,
  parseReportPeriod,
  previousPeriod,
} from "@/lib/reports/period";
import {
  averageCheck,
  buildGroups,
  deltaPercent,
  foldTrend,
  grossProfit,
  parseCostCurrency,
  segmentKey,
  stripCosts,
  totalsInRange,
  type SaleGroupRow,
  type SalesReport,
} from "@/lib/reports/sales";
import {
  StockAccumulator,
  addToSlice,
  batchMass,
  brokenTotals,
  buildTurnover,
  deadStock,
  emptySlice,
  parseDeadStockDays,
  splitByLocations,
  stripPurchase,
  type BatchStockRow,
  type WarehouseReport,
} from "@/lib/reports/warehouse";
import { computeFreeRemainder } from "@/lib/inventory";
import { aggregateFromRows } from "@/lib/batch-remainders";
import { debtLeft, debtTotals } from "@/lib/reports/critical";
import { labelIndexes, linePath, niceMax } from "@/lib/reports/chart";

const dec = (s: string) => ({ toString: () => s });
const NOW = new Date("2026-12-11T10:00:00Z"); // 15:00 Ташкент

describe("период отчёта", () => {
  it("корзины: неделя с понедельника, квартал, год", () => {
    expect(bucketStart("2026-12-11", "week")).toBe("2026-12-07"); // пятница → пн
    expect(bucketStart("2026-12-07", "week")).toBe("2026-12-07");
    expect(bucketStart("2026-12-13", "week")).toBe("2026-12-07"); // воскресенье
    expect(bucketStart("2026-11-30", "quarter")).toBe("2026-10-01");
    expect(bucketStart("2026-05-02", "year")).toBe("2026-01-01");
  });

  it("корзины периода покрывают его без дыр", () => {
    expect(bucketsInRange("2026-01-15", "2026-04-01", "month")).toEqual([
      "2026-01-01",
      "2026-02-01",
      "2026-03-01",
    ]);
    expect(bucketsInRange("2026-12-01", "2026-12-04", "day")).toHaveLength(3);
  });

  it("по умолчанию — 12 месяцев до сегодня (Ташкент); to включительно", () => {
    const p = parseReportPeriod({}, NOW);
    expect(p.gran).toBe("month");
    expect(p.fromISO).toBe("2026-01-01");
    expect(p.toISO).toBe("2026-12-11");
    expect(p.from.toISOString()).toBe("2025-12-31T19:00:00.000Z");
  });

  it("неверные даты и from > to — диапазон по умолчанию", () => {
    expect(parseReportPeriod({ from: "2026-13-01", to: "2026-12-01" }, NOW).fromISO).toBe("2026-01-01");
    expect(parseReportPeriod({ from: "2026-12-05", to: "2026-12-01" }, NOW).fromISO).toBe("2026-01-01");
    const ok = parseReportPeriod({ from: "2026-12-01", to: "2026-12-05", g: "day" }, NOW);
    expect([ok.fromISO, ok.toExclISO, ok.gran]).toEqual(["2026-12-01", "2026-12-06", "day"]);
  });

  it("прошлый период: произвольный диапазон — той же длины, вплотную", () => {
    const p = parseReportPeriod({ from: "2026-12-03", to: "2026-12-10" }, NOW);
    const q = previousPeriod(p);
    expect([q.fromISO, q.toISO]).toEqual(["2026-11-25", "2026-12-02"]);
  });

  it("прошлый период: с начала месяца / квартала / года — те же даты месяц / квартал / год назад", () => {
    const prev = (from: string, to: string) => {
      const q = previousPeriod(parseReportPeriod({ from, to }, NOW));
      return [q.fromISO, q.toISO];
    };
    expect(prev("2026-12-01", "2026-12-10")).toEqual(["2026-11-01", "2026-11-10"]);
    expect(prev("2026-03-01", "2026-03-31")).toEqual(["2026-02-01", "2026-02-28"]);
    expect(prev("2026-10-01", "2026-12-11")).toEqual(["2026-07-01", "2026-09-11"]);
    expect(prev("2026-01-01", "2026-12-11")).toEqual(["2025-01-01", "2025-12-11"]);
    expect(prev("2026-01-01", "2026-01-20")).toEqual(["2025-12-01", "2025-12-20"]);
    expect(prev("2026-01-01", "2026-02-15")).toEqual(["2025-10-01", "2025-11-15"]);
  });
});

function row(key: string, currency: string, revenue: string, extra: Partial<SaleGroupRow> = {}): SaleGroupRow {
  return {
    key,
    currency,
    revenue: dec(revenue),
    cost: null,
    costedRevenue: null,
    area: null,
    cnt: 1n,
    costed: 0n,
    ...extra,
  };
}

describe("продажи: выручка, прибыль, средний чек", () => {
  const period = parseReportPeriod({ from: "2026-11-01", to: "2026-12-31", g: "month" }, NOW);

  it("дни сворачиваются в месяцы; валюты не складываются", () => {
    const rows = [
      row("2026-11-03", "UZS", "1000000.00"),
      row("2026-11-20", "USD", "500.00", { cost: dec("300.00"), costedRevenue: dec("500.00"), costed: 1n }),
      row("2026-12-01", "UZS", "250000.50", { cnt: 2n }),
      row("2026-10-31", "UZS", "999.00"), // вне периода
    ];
    const tr = foldTrend(rows, period);
    expect(tr.map((p) => p.key)).toEqual(["2026-11-01", "2026-12-01"]);
    expect(tr[0].byCurrency.UZS.revenue).toBe(100000000n);
    expect(tr[0].byCurrency.USD.revenue).toBe(50000n);
    expect(grossProfit(tr[0].byCurrency.USD)).toBe(20000n);
    expect(grossProfit(tr[0].byCurrency.UZS)).toBeNull(); // себестоимость неизвестна
    expect(tr[1].byCurrency.UZS.count).toBe(2);
    expect(averageCheck(tr[1].byCurrency.UZS)).toBe(12500025n);
  });

  it("прибыль — только по продажам с известной себестоимостью", () => {
    const t = totalsInRange(
      [
        row("2026-11-03", "USD", "1000.00", { cost: dec("600.00"), costedRevenue: dec("800.00"), cnt: 3n, costed: 2n }),
      ],
      "2026-11-01",
      "2026-12-01",
    );
    expect(t.USD.revenue).toBe(100000n);
    expect(grossProfit(t.USD)).toBe(20000n); // 800 − 600, а не 1000 − 600
    expect(t.USD.costedCount).toBe(2);
  });

  it("изменение к прошлому периоду", () => {
    expect(deltaPercent(150n, 100n)).toBe(50);
    expect(deltaPercent(50n, 100n)).toBe(-50);
    expect(deltaPercent(100n, 0n)).toBeNull();
  });

  it("группы сортируются по сумам, затем по долларам", () => {
    const g = buildGroups(
      [row("a", "USD", "900.00"), row("b", "UZS", "10.00"), row("c", "UZS", "20.00"), row("b", "USD", "1.00")],
      (k) => k.toUpperCase(),
    );
    expect(g.map((x) => x.key)).toEqual(["c", "b", "a"]);
    expect(g[1].byCurrency.USD?.revenue).toBe(100n);
    expect(g[1].label).toBe("B");
  });

  it("сегмент: Client.kind, иначе B2C/B2B, иначе без карточки", () => {
    expect(segmentKey("DESIGN_STUDIO", "B2B")).toBe("DESIGN_STUDIO");
    expect(segmentKey(null, "B2B")).toBe("B2B");
    expect(segmentKey("B2C", "B2C")).toBe("B2C");
    expect(segmentKey("NONE", "NONE")).toBe("NONE");
  });

  it("валюта закупки: USD по умолчанию", () => {
    expect(parseCostCurrency(undefined)).toBe("USD");
    expect(parseCostCurrency("uzs")).toBe("UZS");
    expect(parseCostCurrency("EUR")).toBe("USD");
  });

  it("без права на закупку себестоимость и прибыль вычищены", () => {
    const tr = foldTrend(
      [row("2026-11-03", "USD", "1000.00", { cost: dec("600.00"), costedRevenue: dec("1000.00"), costed: 1n })],
      period,
    );
    const totals = totalsInRange([], "2026-11-01", "2026-12-01");
    const r: SalesReport = {
      period,
      prev: previousPeriod(period),
      costCurrency: "USD",
      withProfit: true,
      trend: tr,
      totals,
      prevTotals: totals,
      stones: buildGroups([row("s", "USD", "1.00", { cost: dec("1.00"), costed: 1n })], (k) => k),
      segments: [],
      managers: [],
    };
    const s = stripCosts(r);
    expect(s.withProfit).toBe(false);
    expect(grossProfit(s.trend[0].byCurrency.USD)).toBeNull();
    expect(s.trend[0].byCurrency.USD.cost).toBe(0n);
    expect(s.stones[0].byCurrency.USD?.cost).toBe(0n);
    expect(s.trend[0].byCurrency.USD.revenue).toBe(100000n); // выручка остаётся
  });
});

describe("склад: стоимость и структура", () => {
  const batch = {
    slabsTotal: 10,
    areaTotalM2: 50,
    slabsAdjusted: 0,
    areaAdjustedM2: 0,
    slabsSoldDirect: 2,
    areaSoldDirectM2: 10,
  };

  it("масса партии = формула §3 (inventory.ts), брони объёма — в «бронь»", () => {
    const slabs = [{ areaM2: 5 }, { areaM2: null }];
    const pieces = [{ areaM2: 1.5 }];
    const ref = computeFreeRemainder(batch, slabs, pieces);
    const m = batchMass(batch, aggregateFromRows(slabs, pieces), { reservedSlabs: 1, reservedAreaM2: 5 });
    expect(m.free.areaM2 + m.held.areaM2).toBeCloseTo(ref.areaFreeM2!, 6);
    expect(m.free.slabs + m.held.slabs).toBe(ref.slabsFree);
    expect(m.held).toEqual({ areaM2: 5, slabs: 1 });
    expect(m.avgSlabAreaM2).toBe(5);
  });

  it("отрицательный остаток не уходит в минус, бронь не больше остатка", () => {
    const m = batchMass({ ...batch, areaSoldDirectM2: 60, slabsSoldDirect: 12 }, aggregateFromRows([], []), {
      reservedSlabs: 3,
      reservedAreaM2: 7,
    });
    expect(m.free).toEqual({ areaM2: 0, slabs: 0 });
    expect(m.held).toEqual({ areaM2: 0, slabs: 0 });
  });

  it("стоимость: м² × цена; без цены — отдельно", () => {
    const s = addToSlice(emptySlice(), { areaM2: 10, slabs: 2 }, { purchase: 60, base: null, hintUzs: 1000, hintUsd: 95 });
    expect(s).toMatchObject({ areaM2: 10, slabs: 2, purchase: 600, base: 0, areaNoBase: 10, hintUzs: 10000, hintUsd: 950 });
  });

  it("масса партии по местам — пропорционально м², иначе плитам, иначе поровну", () => {
    expect(
      splitByLocations([
        { block: "A1", slabsHere: 5, areaHereM2: 30 },
        { block: "B2", slabsHere: 5, areaHereM2: 10 },
      ]),
    ).toEqual([
      { block: "A1", share: 0.75 },
      { block: "B2", share: 0.25 },
    ]);
    expect(splitByLocations([{ block: "A1", slabsHere: 3, areaHereM2: null }, { block: "A1", slabsHere: 1, areaHereM2: null }])).toEqual([
      { block: "A1", share: 1 },
    ]);
    expect(splitByLocations([])).toEqual([{ block: "", share: 1 }]);
  });

  it("аккумулятор: итог = сумма по видам = сумма по статусам", () => {
    const acc = new StockAccumulator();
    const p = { purchase: 10, base: 20, hintUzs: null, hintUsd: null };
    acc.add({ stoneTypeId: "t1", stoneName: "Оникс", block: "A1", status: "AVAILABLE" }, { areaM2: 3 }, p);
    acc.add({ stoneTypeId: "t1", stoneName: "Оникс", block: "", status: "RESERVED" }, { areaM2: 1 }, p);
    acc.add({ stoneTypeId: "t2", stoneName: "Травертин", block: "A1", status: "AVAILABLE" }, { areaM2: 5, pieces: 2 }, p);
    const r = acc.result([]);
    expect(r.total.areaM2).toBe(9);
    expect(r.total.base).toBe(180);
    expect(r.byStone.map((x) => x.label)).toEqual(["Травертин", "Оникс"]);
    expect(r.byStatus.map((x) => [x.key, x.slice.areaM2])).toEqual([
      ["AVAILABLE", 8],
      ["RESERVED", 1],
    ]);
    expect(r.byBlock.map((x) => x.key)).toEqual(["A1", ""]); // «без места» — в конце
  });

  it("неликвид: дольше N дней, старые сверху", () => {
    const mk = (id: string, iso: string): BatchStockRow => ({
      batchId: id,
      code: id,
      stoneTypeId: "t",
      stoneName: "Оникс",
      arrivedAt: new Date(iso),
      slice: { ...emptySlice(), areaM2: 1 },
    });
    const rows = deadStock([mk("new", "2026-11-01T00:00:00Z"), mk("old", "2025-01-01T00:00:00Z"), mk("mid", "2026-05-01T00:00:00Z")], NOW, 180);
    expect(rows.map((r) => r.batchId)).toEqual(["old", "mid"]);
    expect(rows[0].days).toBeGreaterThan(700);
  });

  it("срок неликвида из настройки, по умолчанию 180", () => {
    expect(parseDeadStockDays(undefined)).toBe(180);
    expect(parseDeadStockDays("90")).toBe(90);
    expect(parseDeadStockDays("-1")).toBe(180);
    expect(parseDeadStockDays("abc")).toBe(180);
  });

  it("оборачиваемость: средний остаток и запас в днях", () => {
    const rows = buildTurnover({
      sold: [{ stoneTypeId: "t1", area: dec("30.000"), cnt: 3n, avgDays: dec("45.5") }],
      intake: new Map([["t1", 20]]),
      stock: [{ key: "t1", label: "Оникс", slice: { ...emptySlice(), areaM2: 60 } }],
      periodDays: 90,
      nameOf: () => "Оникс",
    });
    expect(rows).toHaveLength(1);
    const r = rows[0];
    // начало = 60 + 30 − 20 = 70; средний = 65; оборот = 30/65; запас = 60 / (30/90) = 180 дней
    expect(r.avgStockAreaM2).toBe(65);
    expect(r.turnover).toBeCloseTo(30 / 65, 6);
    expect(r.daysOfStock).toBeCloseTo(180, 6);
    expect(r.avgDays).toBe(45.5);
    expect(r.saleCount).toBe(3);
  });

  it("без права на закупку стоимость по закупке обнулена", () => {
    const slice = { ...emptySlice(), areaM2: 1, purchase: 100, base: 200 };
    const r: WarehouseReport = {
      stock: {
        total: slice,
        byStone: [{ key: "t", label: "t", slice }],
        byBlock: [],
        byStatus: [],
        batches: [],
      },
      deadDays: 180,
      dead: [{ batchId: "b", code: "b", stoneTypeId: "t", stoneName: "t", arrivedAt: NOW, slice, days: 200 }],
      turnover: [],
      broken: [],
      withPurchase: true,
      catalogCurrency: "USD",
    };
    const s = stripPurchase(r);
    expect(s.withPurchase).toBe(false);
    expect(s.stock.total.purchase).toBe(0);
    expect(s.stock.byStone[0].slice.purchase).toBe(0);
    expect(s.dead[0].slice.purchase).toBe(0);
    expect(s.stock.total.base).toBe(200);
  });

  it("бой и остатки: итоги по типу", () => {
    expect(
      brokenTotals([
        { stoneTypeId: "t", stoneName: "t", kind: "BROKEN", count: 2, areaM2: 1.5, noAreaCount: 0 },
        { stoneTypeId: "u", stoneName: "u", kind: "BROKEN", count: 1, areaM2: 0.5, noAreaCount: 1 },
        { stoneTypeId: "t", stoneName: "t", kind: "OFFCUT", count: 4, areaM2: 2, noAreaCount: 0 },
      ]),
    ).toEqual({ BROKEN: { count: 3, areaM2: 2 }, OFFCUT: { count: 4, areaM2: 2 } });
  });
});

describe("критические события", () => {
  it("остаток долга не уходит в минус", () => {
    expect(debtLeft(dec("100.00"), dec("30.50"))).toBe(6950n);
    expect(debtLeft(dec("100.00"), dec("150.00"))).toBe(0n);
    expect(debtLeft(dec("100.00"), null)).toBe(10000n);
  });

  it("суммы долгов — по валютам отдельно", () => {
    expect(
      debtTotals([
        { currency: "USD", _sum: { amount: dec("500.00"), repaidAmount: dec("100.00") }, _count: { _all: 2 } },
        { currency: "UZS", _sum: { amount: dec("1000000.00"), repaidAmount: null }, _count: { _all: 1 } },
      ]),
    ).toEqual([
      { currency: "UZS", amount: "1000000.00", count: 1 },
      { currency: "USD", amount: "400.00", count: 2 },
    ]);
  });
});

describe("график", () => {
  it("круглый верх оси", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(7)).toBe(10);
    expect(niceMax(1_800_000)).toBe(2_000_000);
    expect(niceMax(230)).toBe(250);
  });

  it("null разрывает линию", () => {
    expect(linePath([1, null, 3], (i) => i * 10, (v) => v)).toBe("M0.0 1.0M20.0 3.0");
  });

  it("подписи оси: первая и последняя всегда", () => {
    expect(labelIndexes(3, 4)).toEqual([0, 1, 2]);
    const idx = labelIndexes(12, 4);
    expect(idx[0]).toBe(0);
    expect(idx.at(-1)).toBe(11);
    expect(idx.length).toBeLessThanOrEqual(4);
  });
});
