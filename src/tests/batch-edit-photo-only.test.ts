// QA 2026-12 — правка партии: поменяли ТОЛЬКО «Фото партии» → «Нет изменений для
// сохранения», фото не сохранялось. Домен (applyBatchEdit) бросал NO_CHANGES
// раньше, чем экшен доходил до сохранения фото партии.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({ applyBatchEdit: vi.fn(), storePhotoBlob: vi.fn() }));

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({ canManageWarehouse: true, canEditBatchQuantity: true }),
  currentActorId: async () => "u-wh",
}));
vi.mock("@/lib/batch-edit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/batch-edit")>();
  return { ...actual, applyBatchEdit: M.applyBatchEdit };
});
vi.mock("@/lib/warehouse-grid", () => ({ findUnknownLocations: async () => [] }));
vi.mock("@/lib/photo-blob", () => ({
  putPhotoBlob: vi.fn(),
  storePhotoBlob: M.storePhotoBlob,
}));
vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: async () => {} }));
vi.mock("@/lib/traits-hook", () => ({ scheduleTraitsRefresh: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

import { submitBatchEdit } from "@/app/priemka/edit-actions";
import { BatchEditError } from "@/lib/batch-edit";
import priemka from "@/i18n/priemka";

const base: Record<string, string> = {
  batchId: "b1",
  expectedSlabsTotal: "10",
  expectedAreaTotalM2: "40",
  expectedSlabsSoldDirect: "0",
  expectedAreaSoldDirectM2: "0",
  expectedLengthMm: "",
  expectedWidthMm: "",
  expectedThicknessMm: "2",
  expectedSupplierNote: "",
  expectedArrivedAt: "2026-12-01",
  slabsTotal: "10",
  areaTotalM2: "40",
  lengthMm: "",
  widthMm: "",
  thicknessMm: "2",
  arrivedAt: "2026-12-01",
  supplierNote: "",
  locBlock: "A",
  locLandmark: "",
  locSlabs: "",
  locArea: "",
  locId: "",
  locPattern: "",
};

function form(photos: File[] = []): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(base)) fd.append(k, v);
  for (const p of photos) fd.append("batchPhoto", p);
  return fd;
}

const jpg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], "a.jpg", { type: "image/jpeg" });

async function submit(fd: FormData): Promise<{ url?: string; errors?: Record<string, string> }> {
  try {
    const r = await submitBatchEdit({ errors: {} }, fd);
    return { errors: r.errors };
  } catch (e) {
    const url = (e as { url?: string }).url;
    if (url) return { url };
    throw e;
  }
}

beforeEach(() => {
  M.applyBatchEdit.mockReset();
  M.storePhotoBlob.mockReset();
  // Поля формы совпадают с текущими — домен говорит «нет изменений».
  M.applyBatchEdit.mockRejectedValue(
    new BatchEditError("NO_CHANGES", priemka.ru.be.noChanges),
  );
  M.storePhotoBlob.mockResolvedValue({ id: "ph1", url: "/api/photo/ph1" });
});

describe("Правка партии — изменено только фото партии", () => {
  it("фото сохраняется, переход в список с успехом", async () => {
    const r = await submit(form([jpg()]));
    expect(M.storePhotoBlob).toHaveBeenCalledTimes(1);
    expect(M.storePhotoBlob.mock.calls[0][0]).toMatchObject({ kind: "BATCH", batchId: "b1" });
    expect(r.url).toContain("/priemka?edited=1");
    expect(r.url).toContain("n=1");
  });

  it("ничего не изменено и фото нет → по-прежнему «Нет изменений»", async () => {
    const r = await submit(form());
    expect(r.errors?.form).toBe(priemka.ru.be.noChanges);
    expect(M.storePhotoBlob).not.toHaveBeenCalled();
  });

  it("файл не изображение → это не изменение, «Нет изменений»", async () => {
    const r = await submit(form([new File(["x"], "a.txt", { type: "text/plain" })]));
    expect(r.errors?.form).toBe(priemka.ru.be.noChanges);
    expect(M.storePhotoBlob).not.toHaveBeenCalled();
  });

  it("только фото, но загрузка упала → ошибка, а не ложный успех", async () => {
    M.storePhotoBlob.mockRejectedValue(new Error("blob down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await submit(form([jpg()]));
    spy.mockRestore();
    expect(r.url).toBeUndefined();
    expect(r.errors?.form).toBe(priemka.ru.ea.batchPhotoUpload);
  });

  it("поля изменены + фото → фото тоже сохраняется (как раньше)", async () => {
    M.applyBatchEdit.mockResolvedValue({
      batchId: "b1",
      changes: [{ field: "supplierNote", old: null, new: "X" }],
    });
    const r = await submit(form([jpg()]));
    expect(M.storePhotoBlob).toHaveBeenCalledTimes(1);
    expect(r.url).toContain("n=2");
  });
});
