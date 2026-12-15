// Bot rasmlari o'z omborimizga: qabul paytida nusxa, yiqilsa file_id (fallback),
// eski yozuvlar uchun backfill (porsiya, idempotent, kursor). Telegram va ombor —
// mock; real tarmoq / DB YO'Q.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TgUpdate } from "@/lib/telegram";
import { handleUpdate, type WebhookDeps } from "@/lib/telegram-webhook";
import {
  backfillTelegramPhotos,
  copyTelegramPhoto,
  isTelegramFileKey,
  persistBotPhoto,
  type BackfillDb,
  type TelegramPhotoCopyIo,
} from "@/lib/telegram-photo-copy";

function makeIo(overrides: Partial<TelegramPhotoCopyIo> = {}) {
  const getFile = vi.fn(async (fileId: string) => ({ file_path: `photos/${fileId}.jpg` }));
  const downloadFile = vi.fn(async (p: string): Promise<Uint8Array | null> =>
    p ? new Uint8Array([1, 2, 3]) : null,
  );
  const putPhotoBlob = vi.fn(async (p: { pathPrefix: string; bytes: Buffer; mediaType: string }) => ({
    storageKey: `https://store.public.blob.vercel-storage.com/${p.pathPrefix}.jpg`,
  }));
  const io: TelegramPhotoCopyIo = { getFile, downloadFile, putPhotoBlob, ...overrides };
  return { io, getFile, downloadFile, putPhotoBlob };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("isTelegramFileKey", () => {
  it("file_id → true; https / local: / bo'sh → false", () => {
    expect(isTelegramFileKey("AgACAgIAAxkBAAIB")).toBe(true);
    expect(isTelegramFileKey("https://x.public.blob.vercel-storage.com/a.jpg")).toBe(false);
    expect(isTelegramFileKey("http://x/a.jpg")).toBe(false);
    expect(isTelegramFileKey("local:photo-requests/r1/1.jpg")).toBe(false);
    expect(isTelegramFileKey("  ")).toBe(false);
  });
});

describe("copyTelegramPhoto", () => {
  it("getFile → downloadFile → putPhotoBlob; MIME file_path'dan", async () => {
    const { io, putPhotoBlob, downloadFile } = makeIo({
      getFile: vi.fn(async () => ({ file_path: "documents/file_7.png" })),
    });
    const key = await copyTelegramPhoto("fid", "photo-requests/r1/tg-1", io);
    expect(downloadFile).toHaveBeenCalledWith("documents/file_7.png");
    expect(putPhotoBlob).toHaveBeenCalledTimes(1);
    const arg = putPhotoBlob.mock.calls[0][0];
    expect(arg.pathPrefix).toBe("photo-requests/r1/tg-1");
    expect(arg.mediaType).toBe("image/png");
    expect(Buffer.isBuffer(arg.bytes)).toBe(true);
    expect([...arg.bytes]).toEqual([1, 2, 3]);
    expect(key).toBe("https://store.public.blob.vercel-storage.com/photo-requests/r1/tg-1.jpg");
  });

  it("getFile null / file_path yo'q → null, ombor chaqirilmaydi", async () => {
    const { io, putPhotoBlob } = makeIo({ getFile: vi.fn(async () => null) });
    expect(await copyTelegramPhoto("fid", "p", io)).toBeNull();
    const b = makeIo({ getFile: vi.fn(async () => ({})) });
    expect(await copyTelegramPhoto("fid", "p", b.io)).toBeNull();
    expect(putPhotoBlob).not.toHaveBeenCalled();
    expect(b.putPhotoBlob).not.toHaveBeenCalled();
  });

  it("downloadFile null / bo'sh → null", async () => {
    const a = makeIo({ downloadFile: vi.fn(async () => null) });
    expect(await copyTelegramPhoto("fid", "p", a.io)).toBeNull();
    const b = makeIo({ downloadFile: vi.fn(async () => new Uint8Array()) });
    expect(await copyTelegramPhoto("fid", "p", b.io)).toBeNull();
    expect(a.putPhotoBlob).not.toHaveBeenCalled();
    expect(b.putPhotoBlob).not.toHaveBeenCalled();
  });

  it("ombor throw → null (throw tashqariga chiqmaydi)", async () => {
    const { io } = makeIo({
      putPhotoBlob: vi.fn(async () => {
        throw new Error("blob down");
      }),
    });
    await expect(copyTelegramPhoto("fid", "p", io)).resolves.toBeNull();
  });
});

describe("persistBotPhoto", () => {
  it("nusxa bo'lsa — ombor kaliti", async () => {
    const { io } = makeIo();
    expect(await persistBotPhoto("fid", "x/1", io)).toBe(
      "https://store.public.blob.vercel-storage.com/x/1.jpg",
    );
  });

  it("nusxa yiqilsa — file_id (fallback)", async () => {
    const { io } = makeIo({
      getFile: vi.fn(async () => {
        throw new Error("network");
      }),
    });
    expect(await persistBotPhoto("fid", "x/1", io)).toBe("fid");
  });

  it("Telegram osilib qolsa — timeout'dan keyin file_id", async () => {
    const { io } = makeIo({ getFile: vi.fn(() => new Promise<never>(() => {})) });
    expect(await persistBotPhoto("fid", "x/1", io, 20)).toBe("fid");
  });
});

// ───────────────────────── Webhook: qabul paytida nusxa ─────────────────────────

/** Mock chaqiruvi argumenti (argumentsiz vi.fn tiplari uchun). */
function arg(fn: { mock: { calls: unknown[] } }, call: number, idx: number): unknown {
  return (fn.mock.calls[call] as unknown[])[idx];
}

const PENDING_REQUEST = {
  id: "req1",
  status: "PENDING",
  managerId: "mgr1",
  batchId: "b1",
  slabId: null as string | null,
  batch: { stoneTypeId: "st1", stoneType: { name: "Оникс" } },
  batchLocation: { block: "А", landmark: "2" },
};

function photoUpdate(): TgUpdate {
  return {
    update_id: 5,
    message: {
      message_id: 20,
      from: { id: 999 },
      chat: { id: 999 },
      photo: [
        { file_id: "small_id", file_unique_id: "u1", width: 100, height: 100 },
        { file_id: "large_id", file_unique_id: "u2", width: 200, height: 200 },
      ],
    },
  } as TgUpdate;
}

function makeWebhookDeps(
  request: typeof PENDING_REQUEST & { batchPatternId?: string | null },
  persistPhoto?: WebhookDeps["persistPhoto"],
) {
  const photoCreate = vi.fn(async () => ({}));
  const separate = vi.fn(async () => "slab1");
  const sendMessage = vi.fn(async () => undefined);
  const deps = {
    db: {
      user: {
        findMany: vi.fn(async () => []),
        update: vi.fn(async () => ({})),
        findFirst: vi.fn(async () => ({ id: "w1", role: "WAREHOUSE" })),
        findUnique: vi.fn(async () => null),
      },
      telegramAccessRequest: { upsert: vi.fn(async () => ({})) },
      photoRequest: {
        findFirst: vi.fn(async () => null),
        findMany: vi.fn(async () => [request]),
        update: vi.fn(async () => ({})),
      },
      photoDispatch: { findFirst: vi.fn(async () => null) },
      photo: { create: photoCreate },
    },
    sendMessage,
    signMagicLinkToken: vi.fn(async () => "t"),
    appBaseUrl: "https://onyx.test",
    separateSlabWithPhoto: separate,
    claimTelegramUpdate: vi.fn(async () => "claimed" as const),
    releaseTelegramUpdate: vi.fn(async () => true),
    ...(persistPhoto ? { persistPhoto } : {}),
  } as unknown as WebhookDeps;
  return { deps, photoCreate, separate, sendMessage };
}

describe("webhook — bot rasmi o'z omborimizga", () => {
  it("yangi plita: separateSlabWithPhoto O'Z kalitimiz bilan; persistPhoto eng katta file_id + zapros yo'li", async () => {
    const persist = vi.fn(async (_fid: string, prefix: string) => `local:${prefix}.jpg`);
    const { deps, separate, sendMessage } = makeWebhookDeps(PENDING_REQUEST, persist);

    await handleUpdate(photoUpdate(), deps);

    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist.mock.calls[0][0]).toBe("large_id");
    expect(persist.mock.calls[0][1]).toMatch(/^photo-requests\/req1\/tg-\d+$/);
    expect(separate).toHaveBeenCalledTimes(1);
    const photoArg = arg(separate, 0, 1) as { storageKey: string };
    expect(photoArg.storageKey).toMatch(/^local:photo-requests\/req1\/tg-\d+\.jpg$/);
    expect(arg(sendMessage, 0, 1)).toContain("сохранено");
  });

  it("qayta surat (slabId bor) va узор: photo.create O'Z kaliti bilan", async () => {
    const persist = vi.fn(async () => "https://s.public.blob.vercel-storage.com/a.jpg");
    const a = makeWebhookDeps({ ...PENDING_REQUEST, slabId: "slab9" }, persist);
    await handleUpdate(photoUpdate(), a.deps);
    expect(arg(a.photoCreate, 0, 0)).toMatchObject({
      data: { storageKey: "https://s.public.blob.vercel-storage.com/a.jpg", slabId: "slab9" },
    });

    const b = makeWebhookDeps({ ...PENDING_REQUEST, batchPatternId: "pat1" }, persist);
    await handleUpdate(photoUpdate(), b.deps);
    expect(arg(b.photoCreate, 0, 0)).toMatchObject({
      data: { storageKey: "https://s.public.blob.vercel-storage.com/a.jpg", kind: "SAMPLE" },
    });
  });

  it("persistPhoto throw → file_id saqlanadi, skladchi baribir «сохранено» oladi", async () => {
    const persist = vi.fn(async () => {
      throw new Error("storage down");
    });
    const { deps, separate, sendMessage } = makeWebhookDeps(PENDING_REQUEST, persist);

    await handleUpdate(photoUpdate(), deps);

    const photoArg = arg(separate, 0, 1) as { storageKey: string };
    expect(photoArg.storageKey).toBe("large_id");
    expect(arg(sendMessage, 0, 1)).toContain("сохранено");
  });

  it("persistPhoto bo'sh satr qaytarsa → file_id", async () => {
    const { deps, separate } = makeWebhookDeps(PENDING_REQUEST, vi.fn(async () => ""));
    await handleUpdate(photoUpdate(), deps);
    expect((arg(separate, 0, 1) as { storageKey: string }).storageKey).toBe(
      "large_id",
    );
  });

  it("persistPhoto berilmagan (eski chaqiruvchi) → file_id", async () => {
    const { deps, separate } = makeWebhookDeps(PENDING_REQUEST);
    await handleUpdate(photoUpdate(), deps);
    expect((arg(separate, 0, 1) as { storageKey: string }).storageKey).toBe(
      "large_id",
    );
  });

  it("zapros yo'q → rasm omborga yuklanmaydi", async () => {
    const persist = vi.fn(async () => "local:x.jpg");
    const { deps } = makeWebhookDeps(PENDING_REQUEST, persist);
    (deps.db.photoRequest.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    await handleUpdate(photoUpdate(), deps);
    expect(persist).not.toHaveBeenCalled();
  });
});

// ───────────────────────── Backfill ─────────────────────────

/** In-memory Photo jadvali: findMany Prisma filtrini taqlid qiladi. */
function makeDb(rows: Array<{ id: string; storageKey: string }>) {
  const table = rows.map((r) => ({ ...r }));
  const findMany = vi.fn(async (args: Parameters<BackfillDb["photo"]["findMany"]>[0]) => {
    const prefixes = args.where.AND.map((c) => c.NOT.storageKey.startsWith);
    const after = args.where.id?.gt;
    return table
      .filter((r) => !prefixes.some((p) => r.storageKey.startsWith(p)))
      .filter((r) => (after ? r.id > after : true))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .slice(0, args.take)
      .map((r) => ({ ...r }));
  });
  const updateMany = vi.fn(async (args: Parameters<BackfillDb["photo"]["updateMany"]>[0]) => {
    const r = table.find((x) => x.id === args.where.id && x.storageKey === args.where.storageKey);
    if (!r) return { count: 0 };
    r.storageKey = args.data.storageKey;
    return { count: 1 };
  });
  const db: BackfillDb = { photo: { findMany, updateMany } };
  return { db, table, findMany, updateMany };
}

describe("backfillTelegramPhotos", () => {
  it("faqat file_id yozuvlar ko'chiriladi; https / local: tegilmaydi; so'rov filtri to'g'ri", async () => {
    const { db, table, findMany } = makeDb([
      { id: "a", storageKey: "fid_a" },
      { id: "b", storageKey: "https://s.public.blob.vercel-storage.com/b.jpg" },
      { id: "c", storageKey: "local:c.jpg" },
      { id: "d", storageKey: "fid_d" },
    ]);
    const { io, putPhotoBlob } = makeIo();

    const r = await backfillTelegramPhotos(db, io, { now: () => 1 });

    expect(findMany.mock.calls[0][0].where.AND).toEqual([
      { NOT: { storageKey: { startsWith: "http" } } },
      { NOT: { storageKey: { startsWith: "local:" } } },
    ]);
    expect(r).toEqual({ scanned: 2, copied: 2, failed: 0, nextCursor: null });
    expect(putPhotoBlob.mock.calls.map((c) => c[0].pathPrefix)).toEqual([
      "telegram/a-1",
      "telegram/d-1",
    ]);
    expect(table.find((x) => x.id === "a")!.storageKey).toBe(
      "https://store.public.blob.vercel-storage.com/telegram/a-1.jpg",
    );
    expect(table.find((x) => x.id === "b")!.storageKey).toContain("/b.jpg");
    expect(table.find((x) => x.id === "c")!.storageKey).toBe("local:c.jpg");
  });

  it("idempotent: ikkinchi ishga tushirish hech narsa qilmaydi", async () => {
    const { db } = makeDb([{ id: "a", storageKey: "fid_a" }]);
    const { io, putPhotoBlob } = makeIo();
    await backfillTelegramPhotos(db, io);
    const second = await backfillTelegramPhotos(db, io);
    expect(second).toEqual({ scanned: 0, copied: 0, failed: 0, nextCursor: null });
    expect(putPhotoBlob).toHaveBeenCalledTimes(1);
  });

  it("porsiya: limit ta, nextCursor bilan davom; ko'chmagan yozuv kalitini saqlaydi", async () => {
    const { db, table } = makeDb([
      { id: "a", storageKey: "fid_a" },
      { id: "b", storageKey: "fid_bad" },
      { id: "c", storageKey: "fid_c" },
    ]);
    const { io } = makeIo({
      getFile: vi.fn(async (fid: string) => (fid === "fid_bad" ? null : { file_path: `p/${fid}.jpg` })),
    });

    const first = await backfillTelegramPhotos(db, io, { limit: 2 });
    expect(first).toEqual({ scanned: 2, copied: 1, failed: 1, nextCursor: "b" });
    expect(table.find((x) => x.id === "b")!.storageKey).toBe("fid_bad");

    const second = await backfillTelegramPhotos(db, io, { limit: 2, after: first.nextCursor });
    expect(second).toEqual({ scanned: 1, copied: 1, failed: 0, nextCursor: null });
    expect(table.find((x) => x.id === "c")!.storageKey).toMatch(/^https:/);
  });

  it("limit chegaralanadi: 1..100", async () => {
    const { db, findMany } = makeDb([]);
    const { io } = makeIo();
    await backfillTelegramPhotos(db, io, { limit: 10_000 });
    await backfillTelegramPhotos(db, io, { limit: 0 });
    expect(findMany.mock.calls[0][0].take).toBe(100);
    expect(findMany.mock.calls[1][0].take).toBe(1);
  });

  it("yangilash shartli: kalit oraliqda o'zgargan bo'lsa ustidan yozilmaydi", async () => {
    const { db, table, updateMany } = makeDb([{ id: "a", storageKey: "fid_a" }]);
    const { io } = makeIo({
      downloadFile: vi.fn(async () => {
        table[0]!.storageKey = "local:someone-else.jpg";
        return new Uint8Array([9]);
      }),
    });
    const r = await backfillTelegramPhotos(db, io);
    expect(updateMany.mock.calls[0][0].where).toEqual({ id: "a", storageKey: "fid_a" });
    expect(r.copied).toBe(0);
    expect(table[0]!.storageKey).toBe("local:someone-else.jpg");
  });
});
