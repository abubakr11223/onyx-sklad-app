// Тендер ТЗ T-09 — экспорт отчётов: доступ по ролям, закупочные колонки не
// уходят в файл пользователю без canSeePurchasePrice, кириллица в .xlsx,
// запись REPORT_EXPORT в журнал, PDF — через печатную страницу.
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
import { buildWarehouseDoc, canSeeReport, warehousePeriod } from "@/lib/report-export/registry";
import { gateReport, type ReportDoc } from "@/lib/report-export/types";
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
    buildWarehouseDoc(warehouseFixture(), warehousePeriod({}, NOW), "ru", NOW);

  it("без права — колонок «По закупке» нет ни в шапке, ни в строках, ни в итогах", () => {
    const g = gateReport(doc(), { canSeePurchasePrice: false });
    for (const t of g.tables) {
      expect(t.columns.some((c) => c.purchase)).toBe(false);
      for (const r of t.rows) expect(r).not.toHaveProperty("purchase");
      if (t.footer) expect(t.footer).not.toHaveProperty("purchase");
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
        { title: "a", columns: [{ key: "v", label: "v", kind: "int" }], rows: [] },
        { title: "b", purchase: true, columns: [{ key: "v", label: "v", kind: "int" }], rows: [] },
      ],
    };
    expect(gateReport(d, { canSeePurchasePrice: false }).tables.map((t) => t.title)).toEqual(["a"]);
  });

  it("xlsx: кириллица и числа на месте", async () => {
    const buf = await reportToXlsx(gateReport(doc(), { canSeePurchasePrice: true }), "Фильтры");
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
    const res = await req("sklad", "format=xlsx&from=2026-09-01&to=2026-12-11");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("onyx-sklad_2026-09-01_2026-12-11.xlsx");
    const cells = await readXlsx(await res.arrayBuffer());
    expect(cells.some((c) => c.startsWith("По закупке"))).toBe(false);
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
    const res = await req("prodazhi", "format=pdf&from=2026-01-01&to=2026-12-11&g=quarter");
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(
      "http://localhost/otchety/pechat/prodazhi?from=2026-01-01&to=2026-12-11&g=quarter",
    );
    expect(M.auditCreate.mock.calls[0][0].data).toMatchObject({ action: "REPORT_EXPORT", entityId: "prodazhi" });
    expect(M.auditCreate.mock.calls[0][0].data.payload.format).toBe("pdf");
    expect(M.loadSalesReport).not.toHaveBeenCalled();
  });
});
