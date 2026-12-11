// Тендер ТЗ §4.3.1 (T-21) — поставщики, документы поставки, подсказка места:
//   • валидация карточки поставщика и выбора в приёмке;
//   • resolveSupplierChoice (существующий / новый / архив) на фейковой tx;
//   • правила файлов BatchDocument;
//   • suggestLocations + loadPlaceHints (мок Prisma);
//   • права: справочник — владелец и зав. складом;
//   • server actions: гейты ролей, AuditLog SUPPLIER_EDIT / BATCH_DOCUMENT.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => {
  const supFindFirst = vi.fn();
  const supFindUnique = vi.fn();
  const supCreate = vi.fn();
  const supUpdate = vi.fn();
  const batchFindUnique = vi.fn();
  const batchUpdate = vi.fn();
  const docCreate = vi.fn();
  const docFindUnique = vi.fn();
  const docDelete = vi.fn();
  const auditCreate = vi.fn();
  const getRealSessionUser = vi.fn();
  const getCapabilities = vi.fn();
  const currentActorId = vi.fn();
  const putStorageFile = vi.fn();
  const dbMock: Record<string, unknown> = {
    supplier: { findFirst: supFindFirst, findUnique: supFindUnique, create: supCreate, update: supUpdate },
    batch: { findUnique: batchFindUnique, update: batchUpdate },
    batchDocument: { create: docCreate, findUnique: docFindUnique, delete: docDelete },
    auditLog: { create: auditCreate },
  };
  dbMock.$transaction = (cb: (tx: unknown) => Promise<unknown>) => cb(dbMock);
  return {
    supFindFirst, supFindUnique, supCreate, supUpdate, batchFindUnique, batchUpdate, docCreate,
    docFindUnique, docDelete, auditCreate, getRealSessionUser, getCapabilities, currentActorId,
    putStorageFile, dbMock,
  };
});

vi.mock("@/lib/db", () => ({ db: M.dbMock }));
vi.mock("@/lib/session", () => ({
  getRealSessionUser: M.getRealSessionUser,
  getCapabilities: M.getCapabilities,
  currentActorId: M.currentActorId,
}));
vi.mock("@/lib/storage/photo-storage", () => ({ putStorageFile: M.putStorageFile }));
class NextRedirectError extends Error {
  constructor(public location: string) {
    super("NEXT_REDIRECT");
    this.name = "NEXT_REDIRECT";
  }
}
vi.mock("next/navigation", () => ({
  redirect: (loc: string) => {
    throw new NextRedirectError(loc);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import {
  NEW_SUPPLIER_VALUE,
  normalizeSupplierName,
  parseSupplierChoice,
  resolveSupplierChoice,
  supplierListWhere,
  type SupplierTx,
  validateSupplier,
} from "@/lib/suppliers";
import {
  BATCH_DOC_MAX_BYTES,
  batchDocMime,
  batchDocStoragePath,
  checkDocFiles,
  contentDisposition,
  formatDocSize,
  safeDocFileName,
  validateBatchDocument,
} from "@/lib/batch-documents";
import {
  loadPlaceHints,
  similarSize,
  suggestLocations,
  type PlaceHints,
  type PlaceHintsDb,
} from "@/lib/location-suggest";
import { capabilitiesFor, type Role } from "@/lib/permissions";
import { SNAPSHOT_TABLES } from "@/lib/db-snapshot";
import { RESTORE_ORDER } from "@/lib/restore";
import { EMPTY_FORM_STATE } from "@/lib/action-form-state";

const S0 = EMPTY_FORM_STATE;
import { canAccessNav } from "@/lib/nav-access";
import { createSupplier, setSupplierArchived, updateSupplier } from "@/app/postavshchiki/actions";
import {
  deleteBatchDocument,
  setBatchSupplier,
  uploadBatchDocuments,
} from "@/app/priemka/batch-extra-actions";

const ROLES: Role[] = ["OWNER", "MANAGER", "WAREHOUSE", "WAREHOUSE_LEAD", "PARTNER"];

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof NextRedirectError) return e.location;
    throw e;
  }
  throw new Error("expected redirect");
}

function fd(entries: Array<[string, string | File]>): FormData {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
}

const emptySup = { name: "", country: "", phone: "", contact: "", comment: "" };

describe("validateSupplier / parseSupplierChoice", () => {
  it("имя обязательно; необязательные поля — null", () => {
    expect(validateSupplier(emptySup)).toEqual({ ok: false, error: "name" });
    expect(validateSupplier({ ...emptySup, name: "  Stone   Co " })).toEqual({
      ok: true,
      value: { name: "Stone Co", country: null, phone: null, contact: null, comment: null },
    });
  });

  it("телефон: цифры с разделителями, можно два номера", () => {
    for (const phone of ["+998 (90) 123-45-67", "+90 212 000.00.00, +90 532 111 22 33", "998901234567"]) {
      expect(validateSupplier({ ...emptySup, name: "A", phone })).toMatchObject({ ok: true, value: { phone } });
    }
  });

  it.each([
    [{ country: "x".repeat(81) }, "country"],
    [{ phone: "1".repeat(41) }, "phone"],
    [{ phone: "позвонить вечером" }, "phone"],
    [{ phone: "12" }, "phone"],
    [{ phone: "+998 90 123-45-67 доб. 2" }, "phone"],
    [{ phone: "abc12345" }, "phone"],
    [{ contact: "x".repeat(121) }, "contact"],
    [{ comment: "x".repeat(501) }, "comment"],
    [{ name: "x".repeat(121) }, "name"],
  ])("неверное поле %o → %s", (patch, error) => {
    expect(validateSupplier({ ...emptySup, name: "A", ...patch })).toEqual({ ok: false, error });
  });

  it("normalizeSupplierName", () => {
    expect(normalizeSupplierName("   ")).toBeNull();
    expect(normalizeSupplierName(" A  B ")).toBe("A B");
  });

  it("выбор в приёмке: пусто / существующий / новый", () => {
    expect(parseSupplierChoice("", "")).toEqual({ ok: true, value: { kind: "none" } });
    expect(parseSupplierChoice("s1", "ignored")).toEqual({ ok: true, value: { kind: "existing", id: "s1" } });
    expect(parseSupplierChoice(NEW_SUPPLIER_VALUE, "  Новый  ")).toEqual({
      ok: true,
      value: { kind: "new", name: "Новый" },
    });
    expect(parseSupplierChoice(NEW_SUPPLIER_VALUE, "  ")).toEqual({ ok: false });
  });
});

describe("resolveSupplierChoice", () => {
  function fakeTx() {
    const supplier = { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() };
    return { tx: { supplier } as unknown as SupplierTx, supplier };
  }

  it("none → undefined, БД не трогается", async () => {
    const { tx, supplier } = fakeTx();
    expect(await resolveSupplierChoice(tx, { kind: "none" })).toBeUndefined();
    expect(supplier.findUnique).not.toHaveBeenCalled();
  });

  it("existing: есть → id; нет или в архиве → null", async () => {
    const { tx, supplier } = fakeTx();
    supplier.findUnique.mockResolvedValueOnce({ id: "s1", isArchived: false });
    expect(await resolveSupplierChoice(tx, { kind: "existing", id: "s1" })).toEqual({ id: "s1", created: false });
    supplier.findUnique.mockResolvedValueOnce({ id: "s1", isArchived: true });
    expect(await resolveSupplierChoice(tx, { kind: "existing", id: "s1" })).toBeNull();
    supplier.findUnique.mockResolvedValueOnce(null);
    expect(await resolveSupplierChoice(tx, { kind: "existing", id: "zz" })).toBeNull();
  });

  it("new: то же имя без регистра — берём (и возвращаем из архива); иначе создаём", async () => {
    const { tx, supplier } = fakeTx();
    supplier.findFirst.mockResolvedValueOnce({ id: "s2", isArchived: true });
    expect(await resolveSupplierChoice(tx, { kind: "new", name: "stone co" })).toEqual({ id: "s2", created: false });
    expect(supplier.findFirst.mock.calls[0][0].where).toEqual({ name: { equals: "stone co", mode: "insensitive" } });
    expect(supplier.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "s2" }, data: { isArchived: false } }));
    expect(supplier.create).not.toHaveBeenCalled();

    supplier.findFirst.mockResolvedValueOnce(null);
    supplier.create.mockResolvedValueOnce({ id: "s3" });
    expect(await resolveSupplierChoice(tx, { kind: "new", name: "Новый" })).toEqual({ id: "s3", created: true });
    expect(supplier.create).toHaveBeenCalledWith({ data: { name: "Новый" }, select: { id: true } });
  });
});

describe("BatchDocument — правила файлов", () => {
  it("PDF и фото принимаются; MIME по расширению, если браузер его не дал", () => {
    expect(validateBatchDocument({ name: "inv.pdf", type: "application/pdf", size: 1000 })).toEqual({
      ok: true,
      mimeType: "application/pdf",
      ext: "pdf",
    });
    expect(batchDocMime("scan.PDF", "")).toBe("application/pdf");
    expect(batchDocMime("scan.jpeg", "application/octet-stream")).toBe("image/jpeg");
    expect(batchDocMime("x.jpg", "image/jpg")).toBe("image/jpeg");
  });

  it("пустой, чужой тип, больше предела — ошибки", () => {
    expect(validateBatchDocument({ name: "a.pdf", type: "application/pdf", size: 0 })).toEqual({ ok: false, error: "empty" });
    expect(validateBatchDocument({ name: "a.exe", type: "application/x-msdownload", size: 10 })).toEqual({ ok: false, error: "type" });
    expect(validateBatchDocument({ name: "a.docx", type: "", size: 10 })).toEqual({ ok: false, error: "type" });
    expect(validateBatchDocument({ name: "a.pdf", type: "application/pdf", size: BATCH_DOC_MAX_BYTES + 1 })).toEqual({
      ok: false,
      error: "tooBig",
    });
    expect(validateBatchDocument({ name: "a.pdf", type: "application/pdf", size: BATCH_DOC_MAX_BYTES }).ok).toBe(true);
  });

  it("безопасное имя, путь в хранилище, размер, Content-Disposition", () => {
    expect(safeDocFileName("C:\\tmp\\Накладная \"1\".pdf", "pdf")).toBe("Накладная 1.pdf");
    expect(safeDocFileName("../../", "pdf")).toBe("document.pdf");
    expect(batchDocStoragePath("b/../1", "pdf", 1700, "ab-cd!")).toBe("batch-docs/b1/1700-abcd.pdf");
    expect(formatDocSize(2048, { kb: "КБ", mb: "МБ" })).toBe("2 КБ");
    expect(formatDocSize(1.25 * 1024 * 1024, { kb: "КБ", mb: "МБ" })).toBe("1,3 МБ");
    expect(formatDocSize(null, { kb: "КБ", mb: "МБ" })).toBe("");
    const cd = contentDisposition("Счёт.pdf", true);
    expect(cd.startsWith('inline; filename="')).toBe(true);
    expect(cd).toContain(`filename*=UTF-8''${encodeURIComponent("Счёт.pdf")}`);
    expect(contentDisposition("a.pdf", false).startsWith("attachment;")).toBe(true);
  });
});

describe("checkDocFiles / supplierListWhere", () => {
  const pdf = { name: "a.pdf", type: "application/pdf", size: 10 };
  it("проверка набора файлов до отправки (та же, что на сервере)", () => {
    expect(checkDocFiles([])).toBe("empty");
    expect(checkDocFiles([{ ...pdf, size: 0 }])).toBe("empty");
    expect(checkDocFiles(Array(6).fill(pdf))).toBe("tooMany");
    expect(checkDocFiles([pdf, { name: "x.exe", type: "application/x-msdownload", size: 5 }])).toBe("type");
    expect(checkDocFiles([{ ...pdf, size: BATCH_DOC_MAX_BYTES + 1 }])).toBe("tooBig");
    expect(checkDocFiles([pdf, pdf])).toBeNull();
  });

  it("поиск справочника: без запроса — только активные; с запросом — по 4 полям", () => {
    expect(supplierListWhere("", false)).toEqual({ isArchived: false });
    expect(supplierListWhere("", true)).toEqual({});
    const w = supplierListWhere("тур", true);
    expect(w.OR).toHaveLength(4);
    expect(JSON.stringify(w)).toContain('"mode":"insensitive"');
  });
});

describe("suggestLocations", () => {
  const hints: PlaceHints = {
    blocks: [
      { letter: "A", isFull: false, landmarks: ["1", "2"] },
      { letter: "B", isFull: true, landmarks: ["1"] },
      { letter: "C", isFull: false, landmarks: [] },
      { letter: "D", isFull: false, landmarks: ["5"] },
      { letter: "E", isFull: false, landmarks: [] },
    ],
    byStone: {
      st1: [
        // Много записей в A, но другой размер.
        { block: "A", landmark: "2", lengthCm: 300, widthCm: 200, count: 5, lastAt: 10 },
        // B заполнен — не предлагать.
        { block: "B", landmark: "1", lengthCm: 280, widthCm: 160, count: 9, lastAt: 50 },
        // D — тот же размер с поворотом.
        { block: "D", landmark: "5", lengthCm: 165, widthCm: 275, count: 1, lastAt: 5 },
        // Z нет на карте склада.
        { block: "Z", landmark: "1", lengthCm: 280, widthCm: 160, count: 3, lastAt: 99 },
        // Ориентира «9» нет на карте блока A — не подставлять.
        { block: "A", landmark: "9", lengthCm: 300, widthCm: 200, count: 7, lastAt: 1 },
      ],
    },
  };

  it("без вида камня — пусто", () => {
    expect(suggestLocations(hints, { stoneTypeId: "" })).toEqual([]);
  });

  it("сначала тот же размер, потом тот же камень, потом свободные блоки", () => {
    expect(suggestLocations(hints, { stoneTypeId: "st1", lengthCm: "280", widthCm: "160" })).toEqual([
      { block: "D", landmark: "5", reason: "sameSize" },
      { block: "A", landmark: "2", reason: "sameStone" },
      { block: "C", landmark: null, reason: "free" },
      { block: "E", landmark: null, reason: "free" },
    ]);
  });

  it("без размера — порядок по числу партий; новый вид — только свободные", () => {
    const r = suggestLocations(hints, { stoneTypeId: "st1" });
    expect(r[0]).toEqual({ block: "A", landmark: "2", reason: "sameStone" });
    expect(r.map((s) => s.block)).toEqual(["A", "D", "C", "E"]);
    expect(suggestLocations(hints, { stoneTypeId: "__new__" })).toEqual([
      { block: "A", landmark: null, reason: "free" },
      { block: "C", landmark: null, reason: "free" },
    ]);
  });

  it("similarSize: допуск 10 см и поворот", () => {
    expect(similarSize({ lengthCm: 280, widthCm: 160 }, { lengthCm: 290, widthCm: 150 })).toBe(true);
    expect(similarSize({ lengthCm: 280, widthCm: 160 }, { lengthCm: 160, widthCm: 280 })).toBe(true);
    expect(similarSize({ lengthCm: 280, widthCm: 160 }, { lengthCm: 291, widthCm: 160 })).toBe(false);
    expect(similarSize({ lengthCm: null, widthCm: 160 }, { lengthCm: 280, widthCm: 160 })).toBe(false);
  });
});

describe("loadPlaceHints", () => {
  it("собирает блоки и места по видам камня; сбой → пусто", async () => {
    const t = (n: number) => new Date(n);
    const db = {
      warehouseBlock: {
        findMany: vi.fn().mockResolvedValue([
          { letter: "A", isFull: false, landmarks: [{ number: "1" }] },
          { letter: "B", isFull: true, landmarks: [] },
        ]),
      },
      batchLocation: {
        findMany: vi.fn().mockResolvedValue([
          { block: "A", landmark: "1", createdAt: t(30), batch: { stoneTypeId: "st1", lengthMm: 280, widthMm: 160 } },
          { block: "A", landmark: "1", createdAt: t(10), batch: { stoneTypeId: "st1", lengthMm: 280, widthMm: 160 } },
          { block: "B", landmark: "", createdAt: t(20), batch: { stoneTypeId: "st2", lengthMm: null, widthMm: null } },
        ]),
      },
    } as unknown as PlaceHintsDb;
    const h = await loadPlaceHints(db);
    expect(h.blocks).toEqual([
      { letter: "A", isFull: false, landmarks: ["1"] },
      { letter: "B", isFull: true, landmarks: [] },
    ]);
    expect(h.byStone.st1).toEqual([{ block: "A", landmark: "1", lengthCm: 280, widthCm: 160, count: 2, lastAt: 30 }]);
    expect(h.byStone.st2).toHaveLength(1);

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      warehouseBlock: { findMany: vi.fn().mockRejectedValue(new Error("db down")) },
      batchLocation: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PlaceHintsDb;
    expect(await loadPlaceHints(broken)).toEqual({ byStone: {}, blocks: [] });
    spy.mockRestore();
  });
});

describe("права T-21", () => {
  it("canManageSuppliers и пункт «Поставщики» — владелец и зав. складом", () => {
    for (const role of ROLES) {
      const c = capabilitiesFor(role, { canSeePurchasePrice: true });
      const want = role === "OWNER" || role === "WAREHOUSE_LEAD";
      expect(c.canManageSuppliers, role).toBe(want);
      expect(canAccessNav("/postavshchiki", c), role).toBe(want);
    }
  });
});

describe("справочник поставщиков — actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    M.getRealSessionUser.mockResolvedValue({ id: "lead-1", role: "WAREHOUSE_LEAD" });
    M.supFindFirst.mockResolvedValue(null);
    M.supCreate.mockResolvedValue({ id: "s1" });
  });

  it.each(["MANAGER", "WAREHOUSE", "PARTNER"])("%s — отказ", async (role) => {
    M.getRealSessionUser.mockResolvedValue({ id: "u", role });
    expect((await createSupplier(S0, fd([["name", "A"]]))).error).toBe("denied");
    expect((await updateSupplier(S0, fd([["id", "s1"], ["name", "A"]]))).error).toBe("denied");
    expect(await redirectOf(setSupplierArchived(fd([["id", "s1"], ["archived", "1"]])))).toBe(
      "/postavshchiki?error=denied",
    );
    expect(M.supCreate).not.toHaveBeenCalled();
  });

  it("создать: без имени — ошибка; дубль — taken; иначе запись + SUPPLIER_EDIT", async () => {
    expect((await createSupplier(S0, fd([["name", " "]]))).error).toBe("name");
    expect((await createSupplier(S0, fd([["name", "A"], ["phone", "1".repeat(41)]]))).error).toBe("phone");
    M.supFindFirst.mockResolvedValueOnce({ id: "x" });
    expect((await createSupplier(S0, fd([["name", "stone co"]]))).error).toBe("taken");
    expect(M.supCreate).not.toHaveBeenCalled();
    expect(await createSupplier(S0, fd([["name", "Stone Co"], ["country", "Турция"]]))).toMatchObject({
      error: null,
      ok: "created",
    });
    expect(M.supCreate.mock.calls[0][0].data).toMatchObject({ name: "Stone Co", country: "Турция" });
    expect(M.auditCreate.mock.calls[0][0].data).toMatchObject({
      userId: "lead-1",
      action: "SUPPLIER_EDIT",
      entityType: "Supplier",
      entityId: "s1",
    });
  });

  it("править и в архив", async () => {
    M.supFindUnique.mockResolvedValue({ id: "s1", name: "A", country: null, phone: null, contact: null, comment: null, isArchived: false });
    expect((await updateSupplier(S0, fd([["id", "s1"], ["name", "B"]]))).ok).toBe("saved");
    expect(M.supUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "s1" } }));
    expect(await redirectOf(setSupplierArchived(fd([["id", "s1"], ["archived", "1"]])))).toBe(
      "/postavshchiki?ok=archived&archived=1#s-s1",
    );
    expect(M.supUpdate).toHaveBeenLastCalledWith({ where: { id: "s1" }, data: { isArchived: true } });
    expect(M.auditCreate.mock.calls.at(-1)?.[0].data.payload.kind).toBe("supplier.archive");
  });
});

describe("партия: поставщик и документы — actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    M.getCapabilities.mockResolvedValue({ canManageWarehouse: true });
    M.currentActorId.mockResolvedValue("wh-1");
    M.batchFindUnique.mockResolvedValue({ id: "b1", supplierId: null, supplier: null, stoneType: { name: "Оникс" } });
    M.putStorageFile.mockResolvedValue({ storageKey: "local:batch-docs/b1/x.pdf", downloadUrl: null });
  });

  it("без права склада — отказ во всех трёх действиях", async () => {
    M.getCapabilities.mockResolvedValue({ canManageWarehouse: false });
    expect((await setBatchSupplier(S0, fd([["batchId", "b1"], ["supplierId", "s1"]]))).error).toBe("denied");
    expect(await redirectOf(uploadBatchDocuments(fd([["batchId", "b1"]])))).toBe(
      "/priemka/edit/b1?docErr=denied#docs",
    );
    expect(await redirectOf(deleteBatchDocument(fd([["batchId", "b1"], ["documentId", "d1"]])))).toBe(
      "/priemka/edit/b1?docErr=denied#docs",
    );
    expect(M.batchUpdate).not.toHaveBeenCalled();
    expect(M.putStorageFile).not.toHaveBeenCalled();
  });

  it("новый поставщик со страницы партии — создаётся, партия связана, аудит", async () => {
    M.supCreate.mockResolvedValue({ id: "s9" });
    M.supFindFirst.mockResolvedValue(null);
    M.supFindUnique.mockResolvedValue({ name: "Новый" });
    expect((await setBatchSupplier(S0, fd([["batchId", "b1"], ["supplierId", NEW_SUPPLIER_VALUE]]))).error).toBe(
      "name",
    );
    const st = await setBatchSupplier(
      S0,
      fd([["batchId", "b1"], ["supplierId", NEW_SUPPLIER_VALUE], ["newSupplierName", "Новый"]]),
    );
    expect(st).toMatchObject({ error: null, ok: "saved" });
    expect(M.batchUpdate).toHaveBeenCalledWith({ where: { id: "b1" }, data: { supplierId: "s9" } });
    expect(M.auditCreate.mock.calls[0][0].data).toMatchObject({
      action: "SUPPLIER_EDIT",
      entityType: "Batch",
      payload: { kind: "batch.supplier", to: "Новый", created: true },
    });
  });

  it("архивный поставщик — gone, без записи", async () => {
    M.supFindUnique.mockResolvedValue({ id: "s1", isArchived: true });
    expect((await setBatchSupplier(S0, fd([["batchId", "b1"], ["supplierId", "s1"]]))).error).toBe("gone");
    expect(M.batchUpdate).not.toHaveBeenCalled();
  });

  it("загрузка: плохой файл — ничего не пишется; хороший — хранилище + строка + BATCH_DOCUMENT", async () => {
    const bad = new File([new Uint8Array([1, 2])], "virus.exe", { type: "application/x-msdownload" });
    const good = new File([new Uint8Array([37, 80, 68, 70])], "Накладная.pdf", { type: "application/pdf" });
    expect(await redirectOf(uploadBatchDocuments(fd([["batchId", "b1"], ["files", good], ["files", bad]])))).toBe(
      "/priemka/edit/b1?docErr=type#docs",
    );
    expect(M.putStorageFile).not.toHaveBeenCalled();

    M.docCreate.mockResolvedValue({ id: "d1" });
    expect(await redirectOf(uploadBatchDocuments(fd([["batchId", "b1"], ["files", good]])))).toBe(
      "/priemka/edit/b1?docOk=1#docs",
    );
    expect(M.putStorageFile.mock.calls[0][0].path).toMatch(/^batch-docs\/b1\/\d+-[a-f0-9]+\.pdf$/);
    expect(M.docCreate.mock.calls[0][0].data).toMatchObject({
      batchId: "b1",
      uploadedById: "wh-1",
      url: "local:batch-docs/b1/x.pdf",
      fileName: "Накладная.pdf",
      mimeType: "application/pdf",
      sizeBytes: 4,
    });
    expect(M.auditCreate.mock.calls[0][0].data).toMatchObject({
      action: "BATCH_DOCUMENT",
      payload: { kind: "batch.document.add", documentId: "d1" },
    });
  });

  it("удаление: чужая партия — notfound; своя — удаление + аудит", async () => {
    M.docFindUnique.mockResolvedValue({ id: "d1", batchId: "b2", fileName: "a.pdf", batch: { stoneType: { name: "Оникс" } } });
    expect(await redirectOf(deleteBatchDocument(fd([["batchId", "b1"], ["documentId", "d1"]])))).toBe(
      "/priemka/edit/b1?docErr=notfound#docs",
    );
    expect(M.docDelete).not.toHaveBeenCalled();
    M.docFindUnique.mockResolvedValue({ id: "d1", batchId: "b1", fileName: "a.pdf", batch: { stoneType: { name: "Оникс" } } });
    expect(await redirectOf(deleteBatchDocument(fd([["batchId", "b1"], ["documentId", "d1"]])))).toBe(
      "/priemka/edit/b1?docDel=1#docs",
    );
    expect(M.docDelete).toHaveBeenCalledWith({ where: { id: "d1" } });
    expect(M.auditCreate.mock.calls[0][0].data.payload.kind).toBe("batch.document.delete");
  });
});

describe("резервная копия: новые таблицы T-03 / T-21", () => {
  it("в снимке и в порядке восстановления (родитель раньше ребёнка)", () => {
    const pos = (t: string) => RESTORE_ORDER.indexOf(t as never);
    for (const t of ["tag", "stoneTypeTag", "supplier", "batchDocument"]) {
      expect(SNAPSHOT_TABLES as readonly string[]).toContain(t);
      expect(pos(t), t).toBeGreaterThanOrEqual(0);
    }
    expect(pos("stoneType")).toBeLessThan(pos("stoneTypeTag"));
    expect(pos("tag")).toBeLessThan(pos("stoneTypeTag"));
    expect(pos("supplier")).toBeLessThan(pos("batch"));
    expect(pos("batch")).toBeLessThan(pos("batchDocument"));
    expect(pos("user")).toBeLessThan(pos("batchDocument"));
  });
});
