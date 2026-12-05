// Импорт из Excel — проверка и запись (БД замокана): повтор файла остатков
// отклоняется по sha256, запись идёт через createIntakeWithReceipt (остатки) и
// поля формы клиента (клиенты), одна транзакция, одна запись AuditLog(IMPORT),
// превью не пишет ничего.
import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import type { PrismaClient } from "@prisma/client";

const M = vi.hoisted(() => ({
  createIntakeWithReceipt: vi.fn(),
  validateLocationsAgainstGrid: vi.fn(),
}));
vi.mock("@/lib/intake-receipt", () => ({ createIntakeWithReceipt: M.createIntakeWithReceipt }));
vi.mock("@/lib/warehouse-grid", () => ({ validateLocationsAgainstGrid: M.validateLocationsAgainstGrid }));

import importDict from "@/i18n/import";
import { formatTashkentDateTime } from "@/lib/datetime";
import {
  IMPORT_ENTITY_TYPE,
  checkImport,
  commitImport,
  fileSha256,
  stockRowMutationId,
} from "@/lib/import/run";

async function xlsx(rows: (string | number)[][]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Лист1");
  for (const r of rows) ws.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const STOCK_HEADERS = ["Вид камня *", "Толщина, см *", "Плит, шт", "Площадь, м²", "Длина плиты, см *", "Ширина плиты, см *", "Блок *", "Ориентир", "Примечание"];
const CLIENT_HEADERS = ["Имя или компания *", "Телефон *", "Тип", "Язык документов", "Примечание"];
const STONE_HEADERS = ["Название *", "Порода *", "Цвет", "Описание", "Цена, $/м²"];

function mockDb() {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    auditLog: { findMany: vi.fn().mockResolvedValue([]), create: vi.fn().mockResolvedValue({}) },
    stoneType: {
      findMany: vi.fn().mockResolvedValue([]),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
    },
    client: {
      findMany: vi.fn().mockResolvedValue([]),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
    },
  };
  const db = {
    ...tx,
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  return { db, tx, asPrisma: db as unknown as PrismaClient };
}

beforeEach(() => {
  vi.clearAllMocks();
  M.validateLocationsAgainstGrid.mockResolvedValue({});
  M.createIntakeWithReceipt.mockResolvedValue({ replay: false, receipt: {} });
});

describe("остатки", () => {
  const STONES = [{ id: "st1", name: "Оникс медовый", isArchived: false }];

  async function stockFile() {
    return xlsx([
      STOCK_HEADERS,
      ["Оникс медовый", 2, 10, "", 280, 160, "A", "", "партия 1"],
      ["Оникс медовый", "2", "", "12,5", "280", "160", "A", "3", ""],
      ["Нет такого", 2, 10, "", 280, 160, "A", "", ""],
      ["Оникс медовый", 2, 5, "", 280, 160, "Z9", "", ""],
    ]);
  }

  it("проверка ничего не пишет, ошибки сетки — по строке", async () => {
    const { db } = mockDb();
    db.stoneType.findMany.mockResolvedValue(STONES);
    M.validateLocationsAgainstGrid.mockResolvedValue({ "loc-3-block": "Блока Z9 нет" });
    const bytes = await stockFile();
    const r = await checkImport(db as never, { kind: "stock", fileName: "stock.xlsx", bytes });

    expect(r.fileError).toBeNull();
    expect(r.summary).toEqual({ total: 4, add: 2, exists: 0, error: 2 });
    expect(r.rows.map((x) => [x.row, x.status])).toEqual([[2, "add"], [3, "add"], [4, "error"], [5, "error"]]);
    expect(r.rows[3].reason).toBe("Блока Z9 нет");
    expect(M.validateLocationsAgainstGrid).toHaveBeenCalledWith(
      [
        { block: "A", landmark: "" },
        { block: "A", landmark: "3" },
        { block: "A", landmark: "" },
        { block: "Z9", landmark: "" },
      ],
      "ru",
    );
    expect(M.createIntakeWithReceipt).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("запись: каждая годная строка — через createIntakeWithReceipt, одна транзакция, один AuditLog(IMPORT) с sha256", async () => {
    const { db, tx, asPrisma } = mockDb();
    tx.stoneType.findMany.mockResolvedValue(STONES);
    M.validateLocationsAgainstGrid.mockResolvedValue({ "loc-3-block": "Блока Z9 нет" });
    const bytes = await stockFile();
    const hash = fileSha256(bytes);

    const r = await commitImport(asPrisma, { kind: "stock", fileName: "stock.xlsx", bytes, actorId: "owner-1" });

    expect(r.fileError).toBeNull();
    expect(r.written).toBe(2);
    expect(r.stoneTypeIds).toEqual(["st1"]);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1); // advisory lock
    expect(M.createIntakeWithReceipt).toHaveBeenCalledTimes(2);
    const [txArg, first] = M.createIntakeWithReceipt.mock.calls[0];
    expect(txArg).toBe(tx);
    expect(first).toMatchObject({
      mutationId: stockRowMutationId(hash, 2),
      actorId: "owner-1",
      canSeePrices: true,
      locale: "ru",
      data: {
        stoneType: { kind: "existing", id: "st1" },
        slabsTotal: 10,
        supplierNote: "партия 1",
        locations: [expect.objectContaining({ block: "A" })],
      },
    });
    expect(M.createIntakeWithReceipt.mock.calls[1][1].mutationId).toBe(stockRowMutationId(hash, 3));
    expect(M.createIntakeWithReceipt.mock.calls[1][1].data.areaTotalM2).toBe(12.5);

    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: "owner-1",
        action: "IMPORT",
        entityType: IMPORT_ENTITY_TYPE,
        entityId: hash,
        payload: { kind: "stock", fileName: "stock.xlsx", fileHash: hash, rows: 4, added: 2, exists: 0, errors: 2 },
      },
    });
  });

  it("mutationId строки детерминирован (UUID-вид): тот же файл и строка — тот же ключ", () => {
    const a = stockRowMutationId("abc", 2);
    expect(a).toBe(stockRowMutationId("abc", 2));
    expect(a).not.toBe(stockRowMutationId("abc", 3));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("тот же файл второй раз — отказ и в проверке, и в записи; ничего не создаётся", async () => {
    const at = new Date("2026-12-05T10:15:00Z");
    const bytes = await stockFile();
    const hash = fileSha256(bytes);
    const { db, tx, asPrisma } = mockDb();
    const prior = [{ createdAt: at, payload: { kind: "stock", fileHash: hash } }];
    db.auditLog.findMany.mockResolvedValue(prior);
    tx.auditLog.findMany.mockResolvedValue(prior);
    const msg = importDict.ru.fileErr.sameFile(formatTashkentDateTime(at));

    const checked = await checkImport(db as never, { kind: "stock", fileName: "copy.xlsx", bytes });
    expect(checked.fileError).toBe(msg);
    expect(checked.rows).toEqual([]);
    expect(db.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { action: "IMPORT", entityType: IMPORT_ENTITY_TYPE, entityId: hash } }),
    );

    const committed = await commitImport(asPrisma, { kind: "stock", fileName: "copy.xlsx", bytes, actorId: "owner-1" });
    expect(committed.fileError).toBe(msg);
    expect(committed.written).toBe(0);
    expect(M.createIntakeWithReceipt).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("импорт клиентов с тем же sha256 не мешает файлу остатков", async () => {
    const { db } = mockDb();
    db.stoneType.findMany.mockResolvedValue(STONES);
    db.auditLog.findMany.mockResolvedValue([{ createdAt: new Date(), payload: { kind: "clients" } }]);
    const r = await checkImport(db as never, { kind: "stock", fileName: "s.xlsx", bytes: await stockFile() });
    expect(r.fileError).toBeNull();
  });

  it("сбой записи — откат и понятная ошибка, без частичного результата", async () => {
    const { tx, asPrisma } = mockDb();
    tx.stoneType.findMany.mockResolvedValue(STONES);
    M.createIntakeWithReceipt.mockResolvedValueOnce({ replay: false }).mockRejectedValueOnce(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await commitImport(asPrisma, {
      kind: "stock",
      fileName: "s.xlsx",
      bytes: await stockFile(),
      actorId: "owner-1",
    });
    spy.mockRestore();
    expect(r.fileError).toBe(importDict.ru.fileErr.saveFailed);
    expect(r.written).toBe(0);
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("«Дата прихода»: Excel-дата и текст доходят до приёмки, пусто — сегодня, будущее не пишется", async () => {
    const { tx, asPrisma } = mockDb();
    tx.stoneType.findMany.mockResolvedValue(STONES);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Лист1");
    ws.addRow([...STOCK_HEADERS, "Дата прихода"]);
    ws.addRow(["Оникс медовый", 2, 10, "", 280, 160, "A", "", "", new Date(Date.UTC(2025, 2, 1))]);
    ws.addRow(["Оникс медовый", 2, 10, "", 280, 160, "A", "", "", "05.11.2025"]);
    ws.addRow(["Оникс медовый", 2, 10, "", 280, 160, "A", "", "", ""]);
    ws.addRow(["Оникс медовый", 2, 10, "", 280, 160, "A", "", "", "01.01.2999"]);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());

    const before = Date.now();
    const r = await commitImport(asPrisma, { kind: "stock", fileName: "d.xlsx", bytes, actorId: "owner-1" });

    expect(r.rows.map((x) => x.status)).toEqual(["add", "add", "add", "error"]);
    expect(r.rows[0].label).toBe("Оникс медовый · A · 01.03.2025");
    expect(r.rows[3].reason).toBe(importDict.ru.row.arrivedFuture);
    expect(r.written).toBe(3);
    const dates = M.createIntakeWithReceipt.mock.calls.map((c) => (c[1].data.arrivedAt as Date));
    expect(dates[0]).toEqual(new Date("2025-03-01T00:00:00"));
    expect(dates[1]).toEqual(new Date("2025-11-05T00:00:00"));
    expect(dates[2].getTime()).toBeGreaterThanOrEqual(before);
  });
});

describe("клиенты", () => {
  async function clientsFile() {
    return xlsx([
      CLIENT_HEADERS,
      ["Каримов Азиз", "+998 90 100-00-01", "Частный", "RU", ""],
      ["ООО «Мрамор»", "+998 90 100-00-02", "Компания", "UZ", "объект"],
      ["Ривьера", "+998 90 111-22-33", "", "", ""],
      ["Без телефона", "", "", "", ""],
    ]);
  }

  it("запись: createMany с полями формы клиента, менеджер — импортирующий, существующие пропущены", async () => {
    const { tx, asPrisma } = mockDb();
    // Сверка — заново внутри транзакции (превью не доверяем).
    tx.client.findMany.mockResolvedValue([{ name: "ООО «Ривьера Строй»", phone: "+998901112233" }]);
    const bytes = await clientsFile();
    const r = await commitImport(asPrisma, { kind: "clients", fileName: "k.xlsx", bytes, actorId: "owner-1" });

    expect(r.summary).toEqual({ total: 4, add: 2, exists: 1, error: 1 });
    expect(r.written).toBe(2);
    expect(tx.client.createMany).toHaveBeenCalledTimes(1);
    expect(tx.client.createMany).toHaveBeenCalledWith({
      data: [
        { name: "Каримов Азиз", type: "B2C", phone: expect.any(String), comment: null, locale: "ru", managerId: "owner-1" },
        { name: "ООО «Мрамор»", type: "B2B", phone: expect.any(String), comment: "объект", locale: "uz", managerId: "owner-1" },
      ],
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "IMPORT",
        entityId: fileSha256(bytes),
        payload: expect.objectContaining({ kind: "clients", rows: 4, added: 2, exists: 1, errors: 1 }),
      }),
    });
    expect(M.createIntakeWithReceipt).not.toHaveBeenCalled();
  });

  it("повтор файла клиентов не отклоняется целиком — дубли отсеиваются по телефону", async () => {
    const { db } = mockDb();
    db.auditLog.findMany.mockResolvedValue([{ createdAt: new Date(), payload: { kind: "clients" } }]);
    db.client.findMany.mockResolvedValue([
      { name: "Каримов Азиз", phone: "+998901000001" },
      { name: "ООО «Мрамор»", phone: "+998901000002" },
    ]);
    const r = await checkImport(db as never, { kind: "clients", fileName: "k.xlsx", bytes: await clientsFile() });
    expect(r.fileError).toBeNull();
    expect(r.summary).toEqual({ total: 4, add: 1, exists: 2, error: 1 });
    expect(db.auditLog.findMany).not.toHaveBeenCalled();
  });

  it("нечего записывать — ни строк, ни записи в Истории", async () => {
    const { tx, asPrisma } = mockDb();
    const bytes = await xlsx([CLIENT_HEADERS, ["Без телефона", "", "", "", ""]]);
    const r = await commitImport(asPrisma, { kind: "clients", fileName: "k.xlsx", bytes, actorId: "owner-1" });
    expect(r.written).toBe(0);
    expect(tx.client.createMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("без пользователя запись не идёт", async () => {
    const { db, asPrisma } = mockDb();
    const r = await commitImport(asPrisma, {
      kind: "clients",
      fileName: "k.xlsx",
      bytes: await clientsFile(),
      actorId: null,
    });
    expect(r.fileError).toBe(importDict.ru.fileErr.noActor);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("камни", () => {
  it("запись: createMany, существующие (без регистра) не перезаписываются, цена — 2 знака, qrSlug", async () => {
    const { tx, asPrisma } = mockDb();
    tx.stoneType.findMany.mockResolvedValue([{ name: "мрамор БЕЛЫЙ" }]);
    const bytes = await xlsx([
      STONE_HEADERS,
      ["Оникс медовый", "Оникс", "медовый", "", "120,5"],
      ["Мрамор белый", "Мрамор", "", "", ""],
    ]);
    const r = await commitImport(asPrisma, { kind: "stones", fileName: "s.xlsx", bytes, actorId: "owner-1" });

    expect(r.summary).toEqual({ total: 2, add: 1, exists: 1, error: 0 });
    expect(r.written).toBe(1);
    const data = tx.stoneType.createMany.mock.calls[0][0].data;
    expect(data).toEqual([
      {
        name: "Оникс медовый",
        rockType: "Оникс",
        color: "медовый",
        description: null,
        basePrice: "120.50",
        qrSlug: expect.stringMatching(/^oniks-medovyj-[a-z0-9]+$/),
      },
    ]);
    // Существующий вид не обновляется.
    expect(tx).not.toHaveProperty("stoneType.update");
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });
});
