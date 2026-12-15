// O'z omboridagi zaxira (src/lib/backup-storage.ts).
//
// Shartnoma:
//   • Blob'ga FAQAT private (access:"private") va alohida token bilan yoziladi;
//   • URL private store'niki bo'lmasa — fayl o'chiriladi va xato qaytadi;
//   • retention: eng yangi 14 tasi qoladi, o'chirish faqat backups/daily/ ostida;
//   • ombor sozlanmagan → not_configured, hech narsa yozilmaydi;
//   • saveBackupToStorage hech qachon throw qilmaydi.
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const B = vi.hoisted(() => ({
  put: vi.fn(),
  list: vi.fn(),
  del: vi.fn(),
  get: vi.fn(),
}));

vi.mock("@vercel/blob", () => ({
  put: (...a: unknown[]) => B.put(...a),
  list: (...a: unknown[]) => B.list(...a),
  del: (...a: unknown[]) => B.del(...a),
  get: (...a: unknown[]) => B.get(...a),
}));

import {
  BACKUP_PREFIX,
  BACKUP_RETENTION,
  isBackupName,
  listBackups,
  readBackup,
  resolveBackupDriver,
  saveBackupToStorage,
} from "@/lib/backup-storage";

const TOKEN = "vercel_blob_rw_priv123_secret";
const BLOB_ENV = { BACKUP_BLOB_READ_WRITE_TOKEN: TOKEN, BLOB_READ_WRITE_TOKEN: "public-photos" };

function dayName(i: number): string {
  const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  return `onyx-backup-${d}.json.gz`;
}

function blobEntry(pathname: string) {
  return { pathname, size: 10, uploadedAt: new Date("2026-12-15T21:00:00Z"), url: `https://priv123.private.blob.vercel-storage.com/${pathname}` };
}

beforeEach(() => {
  Object.values(B).forEach((f) => f.mockReset());
  B.put.mockImplementation((pathname: string) =>
    Promise.resolve({ url: `https://priv123.private.blob.vercel-storage.com/${pathname}` }),
  );
  B.list.mockResolvedValue({ blobs: [], hasMore: false });
  B.del.mockResolvedValue(undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("drayver tanlash", () => {
  it("rasmlar tokeni (public) yetarli EMAS — zaxira uchun alohida token kerak", () => {
    expect(resolveBackupDriver({ BLOB_READ_WRITE_TOKEN: "x" })).toBe("none");
    expect(resolveBackupDriver({ BACKUP_BLOB_READ_WRITE_TOKEN: "y" })).toBe("vercel-blob");
    expect(resolveBackupDriver({ BACKUP_STORAGE_DIR: "/data/backups" })).toBe("local");
    expect(resolveBackupDriver({})).toBe("none");
  });

  it("nom qolipi — faqat backup-file.ts nomlari", () => {
    expect(isBackupName("onyx-backup-2026-12-15.json.gz")).toBe(true);
    expect(isBackupName("onyx-backup-2026-12-15.json.gz.enc")).toBe(true);
    expect(isBackupName("../onyx-backup-2026-12-15.json.gz")).toBe(false);
    expect(isBackupName("photos/x.jpg")).toBe(false);
  });
});

describe("sozlanmagan", () => {
  it("not_configured, Blob chaqirilmaydi", async () => {
    const r = await saveBackupToStorage(dayName(0), Buffer.from("x"), {});
    expect(r).toEqual({ ok: false, driver: "none", reason: "not_configured" });
    expect(B.put).not.toHaveBeenCalled();
    expect(await listBackups({})).toEqual([]);
    expect(await readBackup(dayName(0), {})).toBeNull();
  });
});

describe("Vercel Blob (private)", () => {
  it("private access, alohida token, prefiks ostida, qayta yozish mumkin", async () => {
    const r = await saveBackupToStorage(dayName(0), Buffer.from("data"), BLOB_ENV);
    expect(r).toMatchObject({ ok: true, driver: "vercel-blob", name: dayName(0), pruned: [] });
    expect(B.put).toHaveBeenCalledTimes(1);
    const [path, , opts] = B.put.mock.calls[0] as [string, Buffer, Record<string, unknown>];
    expect(path).toBe(BACKUP_PREFIX + dayName(0));
    expect(opts).toMatchObject({
      access: "private",
      token: TOKEN,
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  });

  it("public store'ga tushib qolsa — darhol o'chiriladi va xato", async () => {
    B.put.mockResolvedValue({ url: `https://pub1.public.blob.vercel-storage.com/${BACKUP_PREFIX}${dayName(0)}` });
    const r = await saveBackupToStorage(dayName(0), Buffer.from("data"), BLOB_ENV);
    expect(r).toMatchObject({ ok: false, reason: "failed", error: "backup store is not private" });
    expect(B.del).toHaveBeenCalledWith(
      `https://pub1.public.blob.vercel-storage.com/${BACKUP_PREFIX}${dayName(0)}`,
      { token: TOKEN },
    );
  });

  it("put xatosi → failed (throw emas)", async () => {
    B.put.mockRejectedValue(new Error("store access denied"));
    const r = await saveBackupToStorage(dayName(0), Buffer.from("data"), BLOB_ENV);
    expect(r).toMatchObject({ ok: false, reason: "failed", error: "store access denied" });
  });

  it("retention: eng yangi 14 tasi qoladi, begona fayllarga tegilmaydi", async () => {
    const names = Array.from({ length: BACKUP_RETENTION + 3 }, (_, i) => dayName(i));
    B.list.mockResolvedValue({
      blobs: [
        ...names.map((n) => blobEntry(BACKUP_PREFIX + n)),
        blobEntry(BACKUP_PREFIX + "notes.txt"),
      ],
      hasMore: false,
    });
    const r = await saveBackupToStorage(names[names.length - 1], Buffer.from("x"), BLOB_ENV);
    expect(r.ok).toBe(true);
    expect(B.list.mock.calls[0][0]).toMatchObject({ prefix: BACKUP_PREFIX, token: TOKEN });
    expect(B.del).toHaveBeenCalledTimes(1);
    const [deleted, opts] = B.del.mock.calls[0] as [string[], { token: string }];
    expect(opts.token).toBe(TOKEN);
    expect(deleted).toEqual([2, 1, 0].map((i) => BACKUP_PREFIX + dayName(i)));
    expect(r.ok && r.pruned).toEqual([2, 1, 0].map(dayName));
  });

  it("retention yiqilsa ham saqlash muvaffaqiyatli", async () => {
    B.list.mockRejectedValue(new Error("list down"));
    const r = await saveBackupToStorage(dayName(0), Buffer.from("x"), BLOB_ENV);
    expect(r).toMatchObject({ ok: true, pruned: [] });
  });

  it("ro'yxat sahifalab o'qiladi, yangidan eskiga", async () => {
    B.list
      .mockResolvedValueOnce({ blobs: [blobEntry(BACKUP_PREFIX + dayName(0))], hasMore: true, cursor: "c1" })
      .mockResolvedValueOnce({ blobs: [blobEntry(BACKUP_PREFIX + dayName(5))], hasMore: false });
    const items = await listBackups(BLOB_ENV);
    expect(items.map((b) => b.name)).toEqual([dayName(5), dayName(0)]);
    expect(B.list.mock.calls[1][0]).toMatchObject({ cursor: "c1" });
  });

  it("o'qish — private get, keshsiz; yaroqsiz nom → null", async () => {
    const stream = new ReadableStream<Uint8Array>();
    B.get.mockResolvedValue({ statusCode: 200, stream, blob: { size: 7 } });
    const r = await readBackup(dayName(1), BLOB_ENV);
    expect(r).toEqual({ body: stream, size: 7 });
    expect(B.get).toHaveBeenCalledWith(BACKUP_PREFIX + dayName(1), {
      access: "private",
      token: TOKEN,
      useCache: false,
    });
    expect(await readBackup("../../etc/passwd", BLOB_ENV)).toBeNull();
    B.get.mockResolvedValue(null);
    expect(await readBackup(dayName(2), BLOB_ENV)).toBeNull();
  });
});

describe("local disk (o'z serveri)", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "onyx-backups-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("yozadi, o'qiydi va 14 tadan eskisini o'chiradi", async () => {
    const env = { BACKUP_STORAGE_DIR: dir };
    await writeFile(join(dir, "other.txt"), "keep me");
    for (let i = 0; i < BACKUP_RETENTION + 2; i++) {
      const r = await saveBackupToStorage(dayName(i), Buffer.from(`d${i}`), env);
      expect(r.ok).toBe(true);
    }
    const files = (await readdir(dir)).sort();
    expect(files).toContain("other.txt");
    expect(files.filter(isBackupName)).toHaveLength(BACKUP_RETENTION);
    expect(files).not.toContain(dayName(0));
    expect(files).not.toContain(dayName(1));
    const got = await readBackup(dayName(BACKUP_RETENTION + 1), env);
    expect(Buffer.from(got!.body as Uint8Array).toString()).toBe(`d${BACKUP_RETENTION + 1}`);
    expect(B.put).not.toHaveBeenCalled();
  });
});
