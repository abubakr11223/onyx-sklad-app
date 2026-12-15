// /api/cron/telegram-photos — eski bot rasmlarini ko'chirish endpoint'i.
// Shartnoma: CRON_SECRET'siz / noto'g'ri kalit → 401 va DB'ga tegilmaydi;
// to'g'ri kalit → bitta porsiya, `limit` va `after` uzatiladi.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  backfill: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: { photo: {} } }));
vi.mock("@/lib/telegram", () => ({ getFile: vi.fn(), downloadFile: vi.fn() }));
vi.mock("@/lib/photo-blob", () => ({ putPhotoBlob: vi.fn() }));
vi.mock("@/lib/telegram-photo-copy", () => ({
  BACKFILL_DEFAULT_LIMIT: 50,
  backfillTelegramPhotos: M.backfill,
}));

import { GET } from "@/app/api/cron/telegram-photos/route";

const ORIG = process.env.CRON_SECRET;
beforeEach(() => {
  M.backfill.mockReset();
  M.backfill.mockResolvedValue({ scanned: 2, copied: 2, failed: 0, nextCursor: null });
  process.env.CRON_SECRET = "cron-s3cret";
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  if (ORIG === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = ORIG;
});

const req = (qs = "", auth: string | null = "Bearer cron-s3cret") =>
  new Request(`https://onyx.test/api/cron/telegram-photos${qs}`, {
    headers: auth ? { authorization: auth } : {},
  });

describe("GET /api/cron/telegram-photos", () => {
  it("kalitsiz / noto'g'ri kalit → 401, backfill chaqirilmaydi", async () => {
    expect((await GET(req("", null))).status).toBe(401);
    expect((await GET(req("", "Bearer wrong"))).status).toBe(401);
    expect(M.backfill).not.toHaveBeenCalled();
  });

  it("CRON_SECRET o'rnatilmagan → 401 (fail-closed)", async () => {
    delete process.env.CRON_SECRET;
    expect((await GET(req())).status).toBe(401);
    expect(M.backfill).not.toHaveBeenCalled();
  });

  it("to'g'ri kalit → standart limit 50, natija javobda", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      scanned: 2,
      copied: 2,
      failed: 0,
      nextCursor: null,
    });
    expect(M.backfill.mock.calls[0][2]).toEqual({ limit: 50, after: null });
  });

  it("limit va after query'dan uzatiladi", async () => {
    await GET(req("?limit=20&after=ph_123"));
    expect(M.backfill.mock.calls[0][2]).toEqual({ limit: 20, after: "ph_123" });
  });
});
