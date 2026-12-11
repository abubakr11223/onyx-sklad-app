// Тендер ТЗ T-09 — экспорт отчётов: доступ по ролям, закупочные колонки не
// уходят в файл пользователю без canSeePurchasePrice, кириллица в .xlsx,
// запись REPORT_EXPORT в журнал, PDF — через печатную страницу.
import { formatMoneyNumber } from "@/lib/money";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import ExcelJS from "exceljs";

const M = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getLocale: vi.fn(),
  loadWarehouseReport: vi.fn(),
  loadSalesReport: vi.fn(),
  auditCreate: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { auditLog: { create: M.auditCreate } } }));
vi.mock("@/lib/session", () => ({ getCurrentUser: M.getCurrentUser }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: M.getLocale }));
vi.mock("@/lib/reports/warehouse", async (orig) => ({
  ...(await orig<typeof import("@/lib/reports/warehouse")>()),
  loadWarehouseReport: M.loadWarehouseReport,
}));
vi.mock("@/lib/reports/sales", async (orig) => ({
  ...(await orig<typeof import("@/lib/reports/sales")>()),
  loadSalesReport: M.loadSalesReport,
}));

import { capabilitiesFor, type Role } from "@/lib/permissions";
import { canAccessNav } from "@/lib/nav-access";
import {
  buildSalesDoc,
  buildWarehouseDoc,
  canSeeReport,
  defaultSalesCurrency,
  parseCurrency,
  parseTab,
  reportPeriod,
} from "@/lib/report-export/registry";
import {
  applySort,
  formatCell,
  gateReport,
  selectTables,
  sortRows,
  totalsRow,
  type ReportDoc,
  type ReportTable,
} from "@/lib/report-export/types";
import { emptyAgg, type MoneyAgg, type SalesReport } from "@/lib/reports/sales";
import { resolvePeriod } from "@/lib/reports/period";
import { reportToXlsx, sheetName } from "@/lib/report-export/xlsx";
import { emptySlice, type WarehouseReport } from "@/lib/reports/warehouse";
import { GET } from "@/app/api/report/[name]/route";

const NOW = new Date("2026-12-11T10:00:00Z");
const caps = (role: Role, purchase = false) => capabilitiesFor(role, { canSeePurchasePrice: purchase });

/** Отчёт склада «как из загрузчика, забывшего вычистить закупку» — гейт обязан вырезать сам. */
function warehouseFixture(): WarehouseReport {
  const slice = { ...emptySlice(), areaM2: 12.5, slabs: 3, purchase: 750, base: 1250, hintUsd: 1500 };
  return {
    stock: {
      total: slice,
      byStone: [{ key: "t1", label: "Оникс Медовый", slice }],
      byBlock: [{ key: "A1", label: "A1", slice }],
      byStatus: [{ key: "AVAILABLE", label: "AVAILABLE", slice }],
      batches: [],
    },
    deadDays: 180,
    dead: [{ batchId: "b1", code: "ONX-11111", stoneTypeId: "t1", stoneName: "Оникс Медовый", arrivedAt: new Date("2025-01-01T00:00:00Z"), slice, days: 700 }],
    turnover: [],
    broken: [],
    withPurchase: true,
    catalogCurrency: "USD",
  };
}

async function readXlsx(buf: ArrayBuffer | Buffer): Promise<string[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as ArrayBuffer);
  const cells: string[] = [];
  wb.eachSheet((ws) => {
    cells.push(`#sheet:${ws.name}`);
    ws.eachRow((r) => r.eachCell((c) => cells.push(String(c.value))));
  });
  return cells;
}

function req(name: string, qs = "format=xlsx") {
  return GET(new NextRequest(`http://localhost/api/report/${name}?${qs}`), { params: Promise.resolve({ name }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  M.getLocale.mockResolvedValue("ru");
  M.auditCreate.mockResolvedValue({});
  M.loadWarehouseReport.mockResolvedValue(warehouseFixture());
});

describe("доступ к отчётам", () => {
  it("склад — владелец и менеджер; продажи — только владелец", () => {
    expect(canSeeReport("sklad", caps("OWNER"))).toBe(true);
    expect(canSeeReport("sklad", caps("MANAGER"))).toBe(true);
    expect(canSeeReport("prodazhi", caps("OWNER"))).toBe(true);
    expect(canSeeReport("prodazhi", caps("MANAGER", true))).toBe(false);
    for (const r of ["WAREHOUSE", "WAREHOUSE_LEAD", "PARTNER"] as Role[]) {
      expect(canSeeReport("sklad", caps(r))).toBe(false);
      expect(canSeeReport("prodazhi", caps(r))).toBe(false);
    }
  });

  it("пункт меню «Отчёты» — владельцу и менеджеру", () => {
    expect(canAccessNav("/otchety", caps("OWNER"))).toBe(true);
    expect(canAccessNav("/otchety", caps("MANAGER"))).toBe(true);
    expect(canAccessNav("/otchety", caps("WAREHOUSE"))).toBe(false);
    expect(canAccessNav("/otchety", caps("PARTNER"))).toBe(false);
  });
});

describe("гейт закупочных колонок", () => {
  const doc = (): ReportDoc =>
    buildWarehouseDoc(warehouseFixture(), reportPeriod("sklad", {}, NOW).period, "ru", "USD", NOW);

  it("без права — колонок «По закупке» нет ни в шапке, ни в строках, ни в итогах", () => {
    const g = gateReport(doc(), { canSeePurchasePrice: false });
    for (const t of g.tables) {
      expect(t.columns.some((c) => c.purchase)).toBe(false);
      for (const r of t.rows) expect(r).not.toHaveProperty("purchase");
      const foot = totalsRow(t, t.rows, "Итого");
      if (foot) expect(foot).not.toHaveProperty("purchase");
    }
    // Остальное на месте.
    expect(g.tables[0].rows[0].base).toBe(1250);
  });

  it("с правом — закупка остаётся", () => {
    const g = gateReport(doc(), { canSeePurchasePrice: true });
    expect(g.tables[0].columns.some((c) => c.key === "purchase")).toBe(true);
    expect(g.tables[0].rows[0].purchase).toBe(750);
  });

  it("закупочная таблица целиком убирается", () => {
    const d: ReportDoc = {
      name: "x",
      title: "x",
      filters: [],
      generatedAt: NOW,
      tables: [
        { key: "a", title: "a", columns: [{ key: "v", label: "v", kind: "int" }], rows: [] },
        { key: "b", title: "b", purchase: true, columns: [{ key: "v", label: "v", kind: "int" }], rows: [] },
      ],
    };
    expect(gateReport(d, { canSeePurchasePrice: false }).tables.map((t) => t.title)).toEqual(["a"]);
  });

  it("xlsx: кириллица и числа на месте", async () => {
    const buf = await reportToXlsx(gateReport(doc(), { canSeePurchasePrice: true }), { filters: "Фильтры", total: "Итого" });
    const cells = await readXlsx(buf);
    expect(cells).toContain("Оникс Медовый");
    expect(cells).toContain("Отчёт по складу");
    expect(cells).toContain("750");
    expect(cells).toContain("#sheet:Фильтры");
  });

  it("имя листа: ≤31 символ, без запрещённых знаков, уникально", () => {
    const used = new Set<string>();
    const a = sheetName("Неликвид — лежит больше 180 дн. [тест]: очень длинное", used);
    const b = sheetName("Неликвид — лежит больше 180 дн. [тест]: очень длинное", used);
    expect(a.length).toBeLessThanOrEqual(31);
    expect(a).not.toMatch(/[[\]:*?/\\]/);
    expect(b).not.toBe(a);
  });
});

describe("GET /api/report/[name]", () => {
  it("без входа — 401, неизвестный отчёт — 404", async () => {
    M.getCurrentUser.mockResolvedValue(null);
    expect((await req("sklad")).status).toBe(401);
    expect((await req("nope")).status).toBe(404);
  });

  it("складчик — 403, менеджеру продажи — 403; журнал не пишется", async () => {
    M.getCurrentUser.mockResolvedValue({ id: "w1", name: "W", role: "WAREHOUSE", canSeePurchasePrice: false });
    expect((await req("sklad")).status).toBe(403);
    M.getCurrentUser.mockResolvedValue({ id: "m1", name: "M", role: "MANAGER", canSeePurchasePrice: true });
    expect((await req("prodazhi")).status).toBe(403);
    expect(M.auditCreate).not.toHaveBeenCalled();
  });

  it("менеджер без права на закупку: в файле нет закупки; журнал REPORT_EXPORT", async () => {
    M.getCurrentUser.mockResolvedValue({ id: "m1", name: "M", role: "MANAGER", canSeePurchasePrice: false });
    const res = await req("sklad", "format=xlsx&p=custom&from=2026-09-01&to=2026-12-11");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("onyx-sklad_2026-09-01_2026-12-11.xlsx");
    const cells = await readXlsx(await res.arrayBuffer());
    expect(cells.some((c) => c.startsWith("По закупке"))).toBe(false);
    expect(cells.some((c) => c.startsWith("По базовой"))).toBe(true);
    expect(cells).not.toContain("750");
    expect(cells).toContain("1250");
    // Загрузчику передано «без закупки».
    expect(M.loadWarehouseReport.mock.calls[0][1].canSeePurchasePrice).toBe(false);
    expect(M.auditCreate).toHaveBeenCalledTimes(1);
    const data = M.auditCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({ userId: "m1", action: "REPORT_EXPORT", entityType: "Report", entityId: "sklad" });
    expect(data.payload).toMatchObject({ format: "xlsx", withPurchase: false });
  });

  it("владелец: закупка в файле", async () => {
    M.getCurrentUser.mockResolvedValue({ id: "o1", name: "O", role: "OWNER", canSeePurchasePrice: false });
    const cells = await readXlsx(await (await req("sklad")).arrayBuffer());
    expect(cells.some((c) => c.startsWith("По закупке"))).toBe(true);
    expect(cells).toContain("750");
  });

  it("PDF — журнал и переход на печатную страницу с теми же фильтрами", async () => {
    M.getCurrentUser.mockResolvedValue({ id: "o1", name: "O", role: "OWNER", canSeePurchasePrice: true });
    const res = await req("prodazhi", "format=pdf&p=custom&from=2026-01-01&to=2026-12-11&g=quarter&cur=USD&tab=vidy&sort=count&dir=asc");
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(
      "http://localhost/otchety/pechat/prodazhi?p=custom&from=2026-01-01&to=2026-12-11&g=quarter&cur=USD&tab=vidy&sort=count&dir=asc",
    );
    expect(M.auditCreate.mock.calls[0][0].data).toMatchObject({ action: "REPORT_EXPORT", entityId: "prodazhi" });
    expect(M.auditCreate.mock.calls[0][0].data.payload.format).toBe("pdf");
    expect(M.loadSalesReport).not.toHaveBeenCalled();
  });
});

// ───────────────────────── Редизайн: разделы, валюта, период, сортировка ─────────────────────────

const agg = (currency: "UZS" | "USD", o: Partial<MoneyAgg> = {}): MoneyAgg => ({ ...emptyAgg(currency), ...o });

function salesFixture(): SalesReport {
  const { period } = resolvePeriod({ p: "month" }, NOW);
  const { period: prev } = resolvePeriod({ p: "custom", from: "2026-11-01", to: "2026-11-11" }, NOW);
  const usd = agg("USD", { revenue: 1_000_00n, cost: 400_00n, costedRevenue: 1_000_00n, count: 2, costedCount: 2, areaMilli: 5_000n });
  const uzs = agg("UZS", { revenue: 8_301_619_874_00n, count: 5 });
  return {
    period,
    prev,
    costCurrency: "USD",
    withProfit: true,
    trend: [{ key: "2026-12-01", byCurrency: { UZS: uzs, USD: usd } }],
    totals: { UZS: uzs, USD: usd },
    prevTotals: { UZS: agg("UZS", { revenue: 4_000_000_000_00n, count: 4 }), USD: agg("USD", { revenue: 500_00n, count: 1 }) },
    stones: [
      { key: "s1", label: "Оникс", byCurrency: { UZS: uzs, USD: usd } },
      { key: "s2", label: "Мрамор", byCurrency: { USD: agg("USD", { revenue: 10_00n, count: 1 }) } },
    ],
    segments: [],
    managers: [],
  };
}

describe("период: пресеты", () => {
  it("месяц/квартал/год — с начала периода по сегодня; 7 дней; сегодня", () => {
    expect(resolvePeriod({ p: "month" }, NOW).period).toMatchObject({ fromISO: "2026-12-01", toISO: "2026-12-11", gran: "day" });
    expect(resolvePeriod({ p: "quarter" }, NOW).period).toMatchObject({ fromISO: "2026-10-01", gran: "week" });
    expect(resolvePeriod({ p: "year" }, NOW).period).toMatchObject({ fromISO: "2026-01-01", gran: "month" });
    expect(resolvePeriod({ p: "7d" }, NOW).period).toMatchObject({ fromISO: "2026-12-05", toISO: "2026-12-11" });
    expect(resolvePeriod({ p: "today" }, NOW).period).toMatchObject({ fromISO: "2026-12-11", toISO: "2026-12-11" });
  });

  it("свой период — только с верными датами, иначе пресет по умолчанию; g переопределяет разбивку", () => {
    expect(resolvePeriod({ p: "custom", from: "2026-03-01", to: "2026-03-31" }, NOW)).toMatchObject({
      preset: "custom",
      period: { fromISO: "2026-03-01", toISO: "2026-03-31" },
    });
    expect(resolvePeriod({ p: "custom", from: "2026-04-01", to: "2026-03-01" }, NOW, "quarter").preset).toBe("quarter");
    expect(resolvePeriod({ p: "junk" }, NOW).preset).toBe("year");
    expect(resolvePeriod({ p: "year", g: "quarter" }, NOW).period.gran).toBe("quarter");
    expect(reportPeriod("sklad", {}, NOW).preset).toBe("quarter");
    expect(reportPeriod("prodazhi", {}, NOW).preset).toBe("year");
  });
});

describe("таблицы: сортировка, итог, разделы, формат", () => {
  const table: ReportTable = {
    key: "vidy",
    title: "t",
    columns: [
      { key: "label", label: "Вид", kind: "text" },
      { key: "area", label: "м²", kind: "area", total: true },
      { key: "share", label: "Доля", kind: "number" },
    ],
    rows: [
      { label: "Б", area: 2.5, share: 10 },
      { label: "а", area: null, share: 5 },
      { label: "В", area: 10, share: 85 },
    ],
  };

  it("sortRows: числа числами, пустые — в конце в обе стороны, текст по-русски", () => {
    expect(sortRows(table.rows, "area", "desc").map((r) => r.label)).toEqual(["В", "Б", "а"]);
    expect(sortRows(table.rows, "area", "asc").map((r) => r.label)).toEqual(["Б", "В", "а"]);
    expect(sortRows(table.rows, "label", "asc").map((r) => r.label)).toEqual(["а", "Б", "В"]);
  });

  it("totalsRow: только колонки с total, подпись в первой", () => {
    expect(totalsRow(table, table.rows, "Итого")).toEqual({ label: "Итого", area: 12.5, share: null });
    expect(totalsRow(table, [], "Итого")).toBeNull();
  });

  it("selectTables + applySort: раздел и порядок как на экране", () => {
    const doc: ReportDoc = { name: "x", title: "x", filters: [], generatedAt: NOW, tables: [table, { ...table, key: "bloki" }] };
    const one = applySort(selectTables(doc, ["bloki"]), "share", "asc");
    expect(one.tables.map((t) => t.key)).toEqual(["bloki"]);
    expect(one.tables[0].rows.map((r) => r.share)).toEqual([5, 10, 85]);
    expect(selectTables(doc, []).tables).toHaveLength(2);
    expect(applySort(doc, "nope", "asc").tables[0].rows).toBe(table.rows);
  });

  it("formatCell: деньги — по единому правилу (money.ts), пусто — тире", () => {
    const nb = (s: string) => s.replace(/\s/g, " ");
    // сум — без копеек
    expect(nb(formatCell(8301619874.37, { kind: "money", currency: "UZS" }))).toBe("8 301 619 874");
    // $ — центы показываются, когда они есть (ровно 2 знака), и не округляются прочь
    expect(nb(formatCell(1234.56, { kind: "money", currency: "USD" }))).toBe("1 234,56");
    expect(nb(formatCell(1234, { kind: "money", currency: "USD" }))).toBe("1 234");
    expect(formatCell(12.5, { kind: "money", currency: "USD" })).toBe("12,50");
    // текст ячейки совпадает с числом на экране (formatMoney без знака валюты)
    for (const [v, cur] of [[1234.5, "USD"], [205, "USD"], [1250000.4, "UZS"], [0.004, "USD"]] as const) {
      expect(formatCell(v, { kind: "money", currency: cur })).toBe(formatMoneyNumber(v, cur));
    }
    // минус — U+2212, «−0» не бывает
    expect(nb(formatCell(-1384, { kind: "money", currency: "USD" }))).toBe("−1 384");
    expect(nb(formatCell(-0.4, { kind: "money", currency: "UZS" }))).toBe("0");
    expect(formatCell(null, { kind: "area" })).toBe("—");
    expect(formatCell(12.34, { kind: "area" })).toBe("12,3");
  });

  it("parseTab / parseCurrency", () => {
    expect(parseTab("sklad", "oborot")).toBe("oborot");
    expect(parseTab("sklad", "klienty")).toBe("obzor");
    expect(parseTab("prodazhi", undefined)).toBe("obzor");
    expect(parseCurrency("usd")).toBe("USD");
    expect(parseCurrency("EUR")).toBeNull();
  });
});

describe("валюта: экран и файл в одной валюте", () => {
  it("склад: закупка/база — только в валюте каталога; ориентир — в выбранной", () => {
    const period = reportPeriod("sklad", {}, NOW).period;
    const usd = buildWarehouseDoc(warehouseFixture(), period, "ru", "USD", NOW);
    const keys = usd.tables[0].columns.map((c) => c.key);
    expect(keys).toEqual(expect.arrayContaining(["purchase", "base", "hint"]));
    expect(usd.tables[0].columns.find((c) => c.key === "base")?.label).toBe("По базовой, $");
    const uzs = buildWarehouseDoc(warehouseFixture(), period, "ru", "UZS", NOW);
    const k2 = uzs.tables[0].columns.map((c) => c.key);
    expect(k2).not.toContain("purchase");
    expect(k2).not.toContain("base");
    expect(k2).not.toContain("hint"); // ориентира в сумах нет — колонки нет
  });

  it("продажи: строки только той валюты, прибыль — только в валюте закупки", () => {
    const r = salesFixture();
    expect(defaultSalesCurrency(r)).toBe("UZS");
    const usd = buildSalesDoc(r, "ru", "USD", NOW);
    const vidy = usd.tables.find((t) => t.key === "vidy")!;
    expect(vidy.rows.map((x) => x.label)).toEqual(["Оникс", "Мрамор"]);
    expect(vidy.rows[0]).toMatchObject({ revenue: 1000, profit: 600, count: 2 });
    expect(vidy.columns.some((c) => c.key === "profit")).toBe(true);
    const uzs = buildSalesDoc(r, "ru", "UZS", NOW);
    const v2 = uzs.tables.find((t) => t.key === "vidy")!;
    expect(v2.rows.map((x) => x.label)).toEqual(["Оникс"]);
    expect(v2.columns.some((c) => c.key === "profit")).toBe(false);
    expect(v2.rows[0].revenue).toBe(8301619874);
    const itogi = uzs.tables.find((t) => t.key === "itogi")!;
    expect(itogi.rows[0].delta).toBeCloseTo(107.5, 1);
  });

  it("xlsx раздела: только таблица вкладки, в выбранной валюте и порядке", async () => {
    M.getCurrentUser.mockResolvedValue({ id: "o1", name: "O", role: "OWNER", canSeePurchasePrice: true });
    M.loadSalesReport.mockResolvedValue(salesFixture());
    const res = await req("prodazhi", "format=xlsx&tab=vidy&cur=USD&sort=revenue&dir=asc");
    expect(res.status).toBe(200);
    const cells = await readXlsx(await res.arrayBuffer());
    const sheets = cells.filter((c) => c.startsWith("#sheet:"));
    expect(sheets).toEqual(["#sheet:Виды камня", "#sheet:Фильтры"]);
    expect(cells.indexOf("Мрамор")).toBeLessThan(cells.indexOf("Оникс"));
    expect(cells).toContain("Выручка, $");
    expect(cells).not.toContain("Выручка, сум");
  });
});
