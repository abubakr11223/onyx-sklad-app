// Импорт из Excel — только владелец: право canImportData, server actions
// (проверка и запись) и скачивание шаблона отказывают остальным на сервере.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const M = vi.hoisted(() => ({
  getCapabilities: vi.fn(),
  currentActorId: vi.fn(),
  getLocale: vi.fn(),
  checkImport: vi.fn(),
  commitImport: vi.fn(),
  checkMinStockSafe: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { __db: true } }));
vi.mock("@/lib/session", () => ({
  getCapabilities: M.getCapabilities,
  currentActorId: M.currentActorId,
}));
vi.mock("@/lib/i18n/server", () => ({ getLocale: M.getLocale }));
vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: M.checkMinStockSafe }));
vi.mock("@/lib/import/run", () => ({ checkImport: M.checkImport, commitImport: M.commitImport }));

import importDict from "@/i18n/import";
import { capabilitiesFor, type Role } from "@/lib/permissions";
import { canAccessNav } from "@/lib/nav-access";
import { MAX_IMPORT_BYTES } from "@/lib/import/columns";
import { checkImportAction, commitImportAction } from "@/app/import/actions";
import { GET as templateGET } from "@/app/import/template/route";

const ROLES: Role[] = ["OWNER", "MANAGER", "WAREHOUSE", "WAREHOUSE_LEAD", "PARTNER"];
const caps = (role: Role) => capabilitiesFor(role, { canSeePurchasePrice: true });

function form(kind: string, file?: File): FormData {
  const f = new FormData();
  f.set("kind", kind);
  if (file) f.set("file", file);
  return f;
}
const xlsxFile = (size = 10) => new File([new Uint8Array(size)], "k.xlsx");

const okReport = {
  kind: "stock",
  fileName: "k.xlsx",
  fileHash: "h",
  fileError: null,
  summary: { total: 1, add: 1, exists: 0, error: 0 },
  rows: [],
  written: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  M.getLocale.mockResolvedValue("ru");
  M.currentActorId.mockResolvedValue("owner-1");
  M.checkImport.mockResolvedValue(okReport);
  M.commitImport.mockResolvedValue({ ...okReport, stoneTypeIds: ["st1"] });
});

describe("право canImportData", () => {
  it("только у владельца; пункт меню /import — только ему", () => {
    for (const role of ROLES) {
      const c = caps(role);
      expect(c.canImportData, role).toBe(role === "OWNER");
      expect(canAccessNav("/import", c), role).toBe(role === "OWNER");
    }
    expect(capabilitiesFor("MANAGER", { canSeePurchasePrice: true }).canImportData).toBe(false);
  });
});

describe("server actions", () => {
  it.each(ROLES.filter((r) => r !== "OWNER"))("%s: проверка и запись отказаны, БД не трогается", async (role) => {
    M.getCapabilities.mockResolvedValue(caps(role));
    const a = await checkImportAction(form("clients", xlsxFile()));
    const b = await commitImportAction(form("clients", xlsxFile()));
    expect(a.fileError).toBe(importDict.ru.fileErr.denied);
    expect(b.fileError).toBe(importDict.ru.fileErr.denied);
    expect(M.checkImport).not.toHaveBeenCalled();
    expect(M.commitImport).not.toHaveBeenCalled();
  });

  it("отказ — на языке интерфейса", async () => {
    M.getCapabilities.mockResolvedValue(caps("MANAGER"));
    M.getLocale.mockResolvedValue("uz");
    const r = await checkImportAction(form("clients", xlsxFile()));
    expect(r.fileError).toBe(importDict.uz.fileErr.denied);
  });

  it("владелец: проверка вызывает checkImport с байтами файла и языком", async () => {
    M.getCapabilities.mockResolvedValue(caps("OWNER"));
    await checkImportAction(form("stock", xlsxFile(7)));
    expect(M.checkImport).toHaveBeenCalledWith(
      { __db: true },
      expect.objectContaining({ kind: "stock", fileName: "k.xlsx", locale: "ru", bytes: expect.any(Uint8Array) }),
    );
    expect(M.checkImport.mock.calls[0][1].bytes.byteLength).toBe(7);
  });

  it("владелец: запись — с текущим пользователем; после остатков снимается «мало»", async () => {
    M.getCapabilities.mockResolvedValue(caps("OWNER"));
    const r = await commitImportAction(form("stock", xlsxFile()));
    expect(M.commitImport).toHaveBeenCalledWith(
      { __db: true },
      expect.objectContaining({ kind: "stock", actorId: "owner-1" }),
    );
    expect(M.checkMinStockSafe).toHaveBeenCalledWith({ stoneTypeIds: ["st1"] });
    expect(r).not.toHaveProperty("stoneTypeIds");
  });

  it("неверный вид, нет файла, файл больше 5 МБ — отказ до разбора", async () => {
    M.getCapabilities.mockResolvedValue(caps("OWNER"));
    const e = importDict.ru.fileErr;
    expect((await checkImportAction(form("orders", xlsxFile()))).fileError).toBe(e.badKind);
    expect((await checkImportAction(form("clients"))).fileError).toBe(e.noFile);
    expect((await checkImportAction(form("clients", xlsxFile(MAX_IMPORT_BYTES + 1)))).fileError).toBe(e.tooBig);
    expect(M.checkImport).not.toHaveBeenCalled();
  });
});

describe("шаблон /import/template", () => {
  const req = (type: string) => new NextRequest(`https://onyx.test/import/template?type=${type}`);

  it.each(ROLES.filter((r) => r !== "OWNER"))("%s → 403", async (role) => {
    M.getCapabilities.mockResolvedValue(caps(role));
    const res = await templateGET(req("clients"));
    expect(res.status).toBe(403);
  });

  it("владелец → .xlsx вложением; неизвестный вид → 400", async () => {
    M.getCapabilities.mockResolvedValue(caps("OWNER"));
    const res = await templateGET(req("clients"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="onyx-klienty.xlsx"');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // zip («PK»)
    expect((await templateGET(req("orders"))).status).toBe(400);
  });
});
