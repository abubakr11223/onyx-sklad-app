// /api/backups/[name] — omborda saqlangan zaxirani FAQAT ega yuklab oladi.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  getRealSessionUser: vi.fn(),
  readBackup: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock("@/lib/session", () => ({
  getRealSessionUser: (...a: unknown[]) => M.getRealSessionUser(...a),
}));
vi.mock("@/lib/db", () => ({
  db: { auditLog: { create: (...a: unknown[]) => M.auditCreate(...a) } },
}));
vi.mock("@/lib/backup-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/backup-storage")>();
  return { ...actual, readBackup: (...a: unknown[]) => M.readBackup(...a) };
});

import { GET } from "@/app/api/backups/[name]/route";

const NAME = "onyx-backup-2026-12-15.json.gz";

function call(name: string) {
  return GET(new Request(`https://onyx.test/api/backups/${name}`), {
    params: Promise.resolve({ name }),
  });
}

beforeEach(() => {
  Object.values(M).forEach((f) => f.mockReset());
  M.auditCreate.mockResolvedValue({});
  M.readBackup.mockResolvedValue({ body: new Uint8Array([1, 2, 3]), size: 3 });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("/api/backups/[name]", () => {
  it("sessiyasiz → 403, ombor o'qilmaydi", async () => {
    M.getRealSessionUser.mockResolvedValue(null);
    const res = await call(NAME);
    expect(res.status).toBe(403);
    expect(M.readBackup).not.toHaveBeenCalled();
  });

  it("menejer → 403", async () => {
    M.getRealSessionUser.mockResolvedValue({ id: "m1", name: "M", role: "MANAGER" });
    const res = await call(NAME);
    expect(res.status).toBe(403);
    expect(M.readBackup).not.toHaveBeenCalled();
  });

  it("ega, yaroqsiz nom → 404", async () => {
    M.getRealSessionUser.mockResolvedValue({ id: "o1", name: "O", role: "OWNER" });
    const res = await call("..%2F..%2Fetc%2Fpasswd");
    expect(res.status).toBe(404);
    expect(M.readBackup).not.toHaveBeenCalled();
  });

  it("ega, fayl yo'q → 404", async () => {
    M.getRealSessionUser.mockResolvedValue({ id: "o1", name: "O", role: "OWNER" });
    M.readBackup.mockResolvedValue(null);
    expect((await call(NAME)).status).toBe(404);
  });

  it("ega → fayl, attachment, keshsiz; jurnalga EXPORT", async () => {
    M.getRealSessionUser.mockResolvedValue({ id: "o1", name: "O", role: "OWNER" });
    const res = await call(NAME);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="${NAME}"`);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(M.readBackup).toHaveBeenCalledWith(NAME);
    const audit = M.auditCreate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(audit.data).toMatchObject({ userId: "o1", action: "EXPORT", entityType: "Backup", entityId: NAME });
  });

  it("ombor xatosi → 502", async () => {
    M.getRealSessionUser.mockResolvedValue({ id: "o1", name: "O", role: "OWNER" });
    M.readBackup.mockRejectedValue(new Error("blob down"));
    expect((await call(NAME)).status).toBe(502);
  });
});
