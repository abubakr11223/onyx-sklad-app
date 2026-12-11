// Фото партии на карточке камня: добавить и убрать (видео зав. склада, 2026-12).
// Главное: права (весь персонал, не партнёр), удаление только с подтверждением,
// только BATCH-фото этой партии, файл не трогаем, в журнале — всё для возврата.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  batch: { id: "b1" } as null | { id: string },
  photoCount: 0,
  photo: null as null | {
    id: string;
    storageKey: string;
    takenAt: Date;
    takenById: string | null;
    createdAt: Date;
  },
  putPhotoBlob: vi.fn(),
  createPhotoRecord: vi.fn(),
  deleteMany: vi.fn(),
  audit: vi.fn(),
  traits: vi.fn(),
}));

vi.mock("@/lib/db", () => {
  const tx = {
    photo: {
      findFirst: async () => M.photo,
      deleteMany: (args: unknown) => M.deleteMany(args),
    },
    auditLog: { create: (args: unknown) => M.audit(args) },
  };
  return {
    db: {
      batch: { findFirst: async () => M.batch },
      photo: { count: async () => M.photoCount },
      $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  };
});
vi.mock("@/lib/session", () => ({ getCurrentUser: async () => M.user }));
vi.mock("@/lib/photo-blob", () => ({
  putPhotoBlob: M.putPhotoBlob,
  createPhotoRecord: M.createPhotoRecord,
}));
vi.mock("@/lib/traits-hook", () => ({ scheduleTraitsRefresh: M.traits }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

import { deleteBatchPhoto, uploadBatchPhotos } from "@/app/kamen/batch-photo-actions";

const jpg = (name = "a.jpg") =>
  new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], name, { type: "image/jpeg" });

async function run(fn: (fd: FormData) => Promise<void>, fd: FormData): Promise<string> {
  try {
    await fn(fd);
  } catch (e) {
    const url = (e as { url?: string }).url;
    if (url) return url;
    throw e;
  }
  throw new Error("no redirect");
}

function uploadForm(files: File[]): FormData {
  const fd = new FormData();
  fd.append("stoneTypeId", "st1");
  fd.append("batchId", "b1");
  // Камера пустая, галерея с файлами — как шлёт браузер.
  fd.append("photo", new File([], ""));
  for (const f of files) fd.append("photo", f);
  return fd;
}

function deleteForm(confirm = true): FormData {
  const fd = new FormData();
  fd.append("stoneTypeId", "st1");
  fd.append("batchId", "b1");
  fd.append("photoId", "ph1");
  if (confirm) fd.append("confirm", "yes");
  return fd;
}

beforeEach(() => {
  M.user = { id: "u-wh", role: "WAREHOUSE" };
  M.batch = { id: "b1" };
  M.photoCount = 0;
  M.photo = {
    id: "ph1",
    storageKey: "https://blob/batches/b1/1.jpg",
    takenAt: new Date("2026-12-01T10:00:00Z"),
    takenById: "u-old",
    createdAt: new Date("2026-12-01T10:00:01Z"),
  };
  for (const f of [M.putPhotoBlob, M.createPhotoRecord, M.deleteMany, M.audit, M.traits]) f.mockReset();
  M.putPhotoBlob.mockResolvedValue({ storageKey: "https://blob/new.jpg", mediaType: "image/jpeg" });
  M.createPhotoRecord.mockResolvedValue({ id: "new1", url: "https://blob/new.jpg" });
  M.deleteMany.mockResolvedValue({ count: 1 });
});

describe("uploadBatchPhotos", () => {
  it("складчик добавляет 2 фото: файл, строка Photo BATCH и журнал на каждое", async () => {
    const url = await run(uploadBatchPhotos, uploadForm([jpg(), jpg("b.jpg")]));
    expect(url).toContain("/kamen/st1?bph=ok&n=2&b=b1#batch-b1");
    expect(M.putPhotoBlob).toHaveBeenCalledTimes(2);
    expect(M.createPhotoRecord.mock.calls[0][1]).toMatchObject({
      kind: "BATCH",
      batchId: "b1",
      takenById: "u-wh",
    });
    expect(M.audit).toHaveBeenCalledTimes(2);
    expect(M.audit.mock.calls[0][0].data).toMatchObject({
      action: "PHOTO_UPLOAD",
      entityType: "Batch",
      entityId: "b1",
    });
    expect(M.traits).toHaveBeenCalledWith(["b1"]);
  });

  it.each(["OWNER", "MANAGER", "WAREHOUSE_LEAD"])("%s тоже может", async (role) => {
    M.user = { id: "u", role };
    expect(await run(uploadBatchPhotos, uploadForm([jpg()]))).toContain("bph=ok");
  });

  it("партнёр и гость — нет, ничего не пишем", async () => {
    M.user = { id: "p", role: "PARTNER" };
    expect(await run(uploadBatchPhotos, uploadForm([jpg()]))).toContain("bphErr=denied");
    M.user = null;
    expect(await run(uploadBatchPhotos, uploadForm([jpg()]))).toContain("bphErr=denied");
    expect(M.putPhotoBlob).not.toHaveBeenCalled();
  });

  it("чужая партия (не этого вида камня) — отказ", async () => {
    M.batch = null;
    expect(await run(uploadBatchPhotos, uploadForm([jpg()]))).toContain("bphErr=failed");
    expect(M.putPhotoBlob).not.toHaveBeenCalled();
  });

  it("нет файла / не картинка / слишком много — понятная ошибка", async () => {
    expect(await run(uploadBatchPhotos, uploadForm([]))).toContain("bphErr=nofile");
    const txt = new File(["x"], "a.txt", { type: "text/plain" });
    expect(await run(uploadBatchPhotos, uploadForm([txt]))).toContain("bphErr=badfile");
    expect(await run(uploadBatchPhotos, uploadForm([jpg(), jpg(), jpg(), jpg(), jpg()]))).toContain(
      "bphErr=limit",
    );
    M.photoCount = 11;
    expect(await run(uploadBatchPhotos, uploadForm([jpg(), jpg()]))).toContain("bphErr=limit");
    expect(M.putPhotoBlob).not.toHaveBeenCalled();
  });

  it("хранилище упало — ошибка, а не ложный успех", async () => {
    M.putPhotoBlob.mockRejectedValue(new Error("blob down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const url = await run(uploadBatchPhotos, uploadForm([jpg()]));
    spy.mockRestore();
    expect(url).toContain("bphErr=failed");
    expect(M.audit).not.toHaveBeenCalled();
  });
});

describe("deleteBatchPhoto", () => {
  it("убирает строку Photo только BATCH этой партии и пишет всё для возврата", async () => {
    const url = await run(deleteBatchPhoto, deleteForm());
    expect(url).toContain("bph=del&b=b1#batch-b1");
    expect(M.deleteMany).toHaveBeenCalledWith({ where: { id: "ph1", batchId: "b1", kind: "BATCH" } });
    expect(M.audit).toHaveBeenCalledTimes(1);
    expect(M.audit.mock.calls[0][0].data).toMatchObject({
      userId: "u-wh",
      action: "PHOTO_UPLOAD",
      entityType: "Batch",
      entityId: "b1",
      payload: {
        kind: "BATCH",
        photoId: "ph1",
        deleted: true,
        storageKey: "https://blob/batches/b1/1.jpg",
        takenAt: "2026-12-01T10:00:00.000Z",
        takenById: "u-old",
        batchId: "b1",
        stoneTypeId: "st1",
      },
    });
    // Файл в хранилище не трогаем (никаких del/put).
    expect(M.putPhotoBlob).not.toHaveBeenCalled();
  });

  it("без подтверждения — ничего не удаляем", async () => {
    expect(await run(deleteBatchPhoto, deleteForm(false))).toContain("bphErr=failed");
    expect(M.deleteMany).not.toHaveBeenCalled();
  });

  it("партнёр — отказ", async () => {
    M.user = { id: "p", role: "PARTNER" };
    expect(await run(deleteBatchPhoto, deleteForm())).toContain("bphErr=denied");
    expect(M.deleteMany).not.toHaveBeenCalled();
  });

  it("фото не этой партии / не BATCH — ничего не удаляем, журнал не пишем", async () => {
    M.photo = null;
    expect(await run(deleteBatchPhoto, deleteForm())).toContain("bphErr=failed");
    expect(M.deleteMany).not.toHaveBeenCalled();
    expect(M.audit).not.toHaveBeenCalled();
  });
});
