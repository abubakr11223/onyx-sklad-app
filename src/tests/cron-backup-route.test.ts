// W2-T2 — kunlik zaxira cron'i endi JIM yiqilmaydi.
//
// Shartnoma (testlar shu bilan qotiriladi):
//   • sendDocument yiqilsa → HTTP 500 + ok:false (Vercel cron logi qizil)
//     va egalarga sendMessage bilan ogohlantirish ketadi;
//   • fayl 50 MB dan katta → sendDocument UMUMAN chaqirilmaydi, egaga
//     /api/export/snapshot yo'li aytiladi, javob ok:false/500;
//   • ogohlantirish best-effort: sendMessage yiqilsa route yiqilmaydi,
//     natija javob tanasida (notifyFailed) ko'rinadi;
//   • baxtli yo'l o'zgarmagan: ok:true, delivered soni, failed bo'sh.
//
// Audit 2026-09-02 qo'shgan shartnoma:
//   • snapshot BITTA tranzaksiyada o'qiladi (yarim kesim — tiklashni yiqitadi);
//   • fayl gzip qilinadi va kalit bo'lsa shifrlanadi (backup-file.ts);
//   • muvaffaqiyatdan keyin AppConfig'ga lastBackupOkAt yoziladi — ikkinchi
//     cron shu sanaga qarab «zaxira kelmayapti» deb ogohlantiradi;
//   • muvaffaqiyatdan keyin AuditLog'ga BACKUP yozuvi tushadi.
//   Oxirgi ikkisi BEST-EFFORT: ular yiqilsa ham tayyor zaxira bekor bo'lmaydi.
//
// DB YO'Q: @/lib/db soxta — buildSnapshot topilmagan jadvalni bo'sh deb oladi.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  userFindMany: vi.fn(),
  appConfigFindMany: vi.fn(),
  sendDocument: vi.fn(),
  sendMessage: vi.fn(),
  /** Oversize testlari uchun: null bo'lmasa snapshotToJson shu satrni qaytaradi. */
  jsonOverride: null as string | null,
  /**
   * Hajm darvozasi testlari uchun. Fayl endi gzip qilinadi, shuning uchun
   * «50 MB matn» siqilib chegaradan o'tib ketardi — qadoqlangan natijani
   * to'g'ridan-to'g'ri belgilaymiz.
   */
  packOverride: null as { bytes: Buffer; filename: string; encrypted: boolean; redacted: string[] } | null,
  auditCreate: vi.fn(),
  appConfigUpsert: vi.fn(),
  saveStorage: vi.fn(),
}));

vi.mock("@/lib/db", () => {
  const db = {
    // Ham snapshot'dagi "user" jadvali (argumentsiz findMany), ham OWNER
    // so'rovi (where bilan) shu delegate orqali o'tadi.
    user: { findMany: (...a: unknown[]) => M.userFindMany(...a) },
    // SNAPSHOT_TABLES ro'yxatidagi birinchi jadval — snapshot yiqilishini
    // shu orqali simulyatsiya qilamiz.
    appConfig: {
      findMany: (...a: unknown[]) => M.appConfigFindMany(...a),
      upsert: (...a: unknown[]) => M.appConfigUpsert(...a),
    },
    auditLog: { create: (...a: unknown[]) => M.auditCreate(...a) },
    // Snapshot bitta kesimda o'qiladi; testda tranzaksiya shunchaki
    // callback'ni o'sha soxta client bilan chaqiradi.
    $transaction: (cb: (tx: unknown) => unknown) => cb(db),
  };
  return { db };
});

vi.mock("@/lib/telegram", () => ({
  sendDocument: (...a: unknown[]) => M.sendDocument(...a),
  sendMessage: (...a: unknown[]) => M.sendMessage(...a),
}));

// O'z ombori — soxta: haqiqiy Blob/diskka hech narsa yozilmaydi.
vi.mock("@/lib/backup-storage", () => ({
  saveBackupToStorage: (...a: unknown[]) => M.saveStorage(...a),
}));

vi.mock("@/lib/backup-file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/backup-file")>();
  return {
    ...actual,
    packBackup: (...a: Parameters<typeof actual.packBackup>) =>
      M.packOverride ?? actual.packBackup(...a),
  };
});

vi.mock("@/lib/db-snapshot", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db-snapshot")>();
  return {
    ...actual,
    snapshotToJson: (s: Parameters<typeof actual.snapshotToJson>[0]) =>
      M.jsonOverride ?? actual.snapshotToJson(s),
  };
});

import {
  EXPORT_SNAPSHOT_PATH,
  GET,
  TELEGRAM_DOCUMENT_LIMIT_BYTES,
} from "@/app/api/cron/backup/route";

const SECRET = "s3cr3t-backup";
const OWNER_CHAT = "111222333";

function req(auth = true): Request {
  return new Request("https://onyx.test/api/cron/backup", {
    headers: auth ? { authorization: `Bearer ${SECRET}` } : {},
  });
}

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  M.jsonOverride = null;
  M.packOverride = null;
  M.auditCreate.mockReset();
  M.appConfigUpsert.mockReset();
  M.auditCreate.mockResolvedValue({});
  M.appConfigUpsert.mockResolvedValue({});
  M.userFindMany.mockReset();
  M.appConfigFindMany.mockReset();
  M.sendDocument.mockReset();
  M.sendMessage.mockReset();
  M.saveStorage.mockReset();
  M.saveStorage.mockImplementation((name: string) =>
    Promise.resolve({ ok: true, driver: "vercel-blob", name, pruned: [] }),
  );
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});

  // Standart: bitta OWNER (where bilan so'ralganda), snapshot jadvali bo'sh.
  M.userFindMany.mockImplementation((args?: unknown) =>
    args ? Promise.resolve([{ id: "u1", telegramId: OWNER_CHAT }]) : Promise.resolve([]),
  );
  M.appConfigFindMany.mockResolvedValue([]);
  M.sendDocument.mockResolvedValue({ ok: true, messageId: 42 });
  M.sendMessage.mockResolvedValue({ ok: true, messageId: 43 });
});

describe("auth darvozasi", () => {
  it("secret'siz → 401, hech narsa yuborilmaydi", async () => {
    const res = await GET(req(false));
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(M.sendDocument).not.toHaveBeenCalled();
    expect(M.sendMessage).not.toHaveBeenCalled();
  });
});

describe("baxtli yo'l (o'zgarmagan)", () => {
  it("hujjat yetkazildi → 200, ok:true, delivered=1, ogohlantirish yo'q", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, delivered: 1, failed: [] });
    expect(M.sendDocument).toHaveBeenCalledTimes(1);
    expect(M.sendDocument.mock.calls[0][0]).toBe(OWNER_CHAT);
    expect(M.sendMessage).not.toHaveBeenCalled();
  });
});

describe("sendDocument yiqilishi", () => {
  it("→ 500, ok:false, reason=send_failed, ega sendMessage bilan ogohlantiriladi", async () => {
    M.sendDocument.mockResolvedValue({ ok: false, error: "http_400: file too fat" });
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.reason).toBe("send_failed");
    expect(body.failed).toEqual([
      { chatId: OWNER_CHAT, error: "http_400: file too fat" },
    ]);
    // Ogohlantirish o'sha OWNER chatiga ketdi va matnida eksport yo'li bor.
    expect(M.sendMessage).toHaveBeenCalledTimes(1);
    expect(M.sendMessage.mock.calls[0][0]).toBe(OWNER_CHAT);
    expect(String(M.sendMessage.mock.calls[0][1])).toContain(EXPORT_SNAPSHOT_PATH);
    expect(body.notified).toEqual([OWNER_CHAT]);
    expect(body.notifyFailed).toEqual([]);
  });

  it("ogohlantirish ham yiqilsa — route baribir javob qaytaradi, notifyFailed'da ko'rinadi", async () => {
    M.sendDocument.mockResolvedValue({ ok: false, error: "network: down" });
    M.sendMessage.mockResolvedValue({ ok: false, error: "network: down" });
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.notified).toEqual([]);
    expect(body.notifyFailed).toEqual([
      { chatId: OWNER_CHAT, error: "network: down" },
    ]);
  });
});

describe("50 MB chegarasi", () => {
  it("katta fayl → sendDocument CHAQIRILMAYDI, ega ogohlantiriladi, ok:false/500", async () => {
    M.packOverride = {
      bytes: Buffer.alloc(TELEGRAM_DOCUMENT_LIMIT_BYTES + 1),
      filename: "onyx-backup-test.json.gz",
      encrypted: false,
      redacted: [],
    };
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.reason).toBe("oversize");
    expect(body.bytes).toBe(TELEGRAM_DOCUMENT_LIMIT_BYTES + 1);
    expect(body.limit).toBe(TELEGRAM_DOCUMENT_LIMIT_BYTES);
    expect(M.sendDocument).not.toHaveBeenCalled();
    expect(M.sendMessage).toHaveBeenCalledTimes(1);
    expect(String(M.sendMessage.mock.calls[0][1])).toContain(EXPORT_SNAPSHOT_PATH);
    expect(body.notified).toEqual([OWNER_CHAT]);
  });

  it("roppa-rosa chegara → yuboriladi (chegara qat'iy `>` bilan)", async () => {
    M.packOverride = {
      bytes: Buffer.alloc(TELEGRAM_DOCUMENT_LIMIT_BYTES),
      filename: "onyx-backup-test.json.gz",
      encrypted: false,
      redacted: [],
    };
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
    expect(M.sendDocument).toHaveBeenCalledTimes(1);
  });
});

describe("zaxira izlari (audit 2026-09-02)", () => {
  it("muvaffaqiyatdan keyin lastBackupOkAt yoziladi va BACKUP jurnalga tushadi", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.heartbeat).toBe(true);

    expect(M.appConfigUpsert).toHaveBeenCalledTimes(1);
    const up = M.appConfigUpsert.mock.calls[0][0] as {
      where: { key: string };
      update: { value: string };
    };
    expect(up.where.key).toBe("lastBackupOkAt");
    expect(up.update.value).toBe(body.takenAt);

    expect(M.auditCreate).toHaveBeenCalledTimes(1);
    const audit = M.auditCreate.mock.calls[0][0] as { data: { action: string; entityType: string } };
    expect(audit.data.action).toBe("BACKUP");
    expect(audit.data.entityType).toBe("Backup");
  });

  it("iz yozilmasa ham tayyor zaxira bekor bo'lmaydi", async () => {
    // Muhim: dorining o'zi kasallikdan yomon bo'lmasin. Jurnal yoki
    // heartbeat yiqilsa — zaxira baribir yetkazilgan, javob 200 qolishi kerak.
    M.appConfigUpsert.mockRejectedValue(new Error("appConfig yo'q"));
    M.auditCreate.mockRejectedValue(new Error("auditLog yo'q"));
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.heartbeat).toBe(false);
    expect(M.sendDocument).toHaveBeenCalledTimes(1);
  });

  it("fayl siqilgan va shifrsiz rejimda parol xeshi tushib qoladi", async () => {
    // Kalitsiz rejim: user jadvalidagi passwordHash faylga tushmasligi kerak.
    M.userFindMany.mockImplementation((args?: unknown) =>
      args
        ? Promise.resolve([{ id: "u1", telegramId: OWNER_CHAT }])
        : Promise.resolve([{ id: "u1", email: "o@x", passwordHash: "SIR" }]),
    );
    delete process.env.BACKUP_ENCRYPTION_KEY;
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.encrypted).toBe(false);
    expect(body.redacted).toContain("user.passwordHash");

    const sent = M.sendDocument.mock.calls[0];
    // Egaga oddiy nom; ichi baribir gzip (pastda baytlar tekshiriladi).
    expect(String(sent[1])).toMatch(/\.onyx$/);
    expect(String(sent[1])).not.toMatch(/backup|json|gz/i);
    // Izohda texnik ogohlantirish (shifr, parol xeshi) yo'q.
    expect(String(sent[3])).not.toMatch(/passwordHash|шифр|shifr|⚠️/i);
    const bytes = sent[2] as Buffer;
    expect(bytes[0]).toBe(0x1f); // gzip
    expect(bytes[1]).toBe(0x8b);
    expect(bytes.toString("latin1")).not.toContain("SIR");
  });
});

describe("snapshot yiqilishi", () => {
  it("buildSnapshot throw → 500, ok:false, reason=snapshot_failed, ega ogohlantiriladi", async () => {
    M.appConfigFindMany.mockRejectedValue(new Error("db down"));
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.reason).toBe("snapshot_failed");
    expect(body.error).toContain("db down");
    expect(M.sendDocument).not.toHaveBeenCalled();
    expect(M.sendMessage).toHaveBeenCalledTimes(1);
    expect(body.notified).toEqual([OWNER_CHAT]);
  });
});

describe("OWNER yo'q", () => {
  it("Telegram'i ulangan ega yo'q → ok:false/500 (zaxira hech kimga ketmadi — jim emas)", async () => {
    M.userFindMany.mockImplementation(() => Promise.resolve([]));
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.reason).toBe("no_owners");
    expect(M.sendDocument).not.toHaveBeenCalled();
    expect(M.sendMessage).not.toHaveBeenCalled();
  });
});

describe("har bir egaga o'z tilida (User.locale)", () => {
  it("uz egasi — izoh va ogohlantirish o'zbekcha, ru egasi — ruscha", async () => {
    M.userFindMany.mockImplementation((args?: unknown) =>
      args
        ? Promise.resolve([
            { id: "u1", telegramId: "100", locale: "uz" },
            { id: "u2", telegramId: "200", locale: "ru" },
          ])
        : Promise.resolve([]),
    );
    M.sendDocument.mockImplementation((chatId: string) =>
      Promise.resolve(chatId === "100" ? { ok: false, error: "x" } : { ok: true, messageId: 1 }),
    );
    const res = await GET(req());
    expect(res.status).toBe(500);
    const call = (mock: { mock: { calls: unknown[][] } }, chat: string, i: number) =>
      String(mock.mock.calls.find((c) => c[0] === chat)![i]);
    const captionUz = call(M.sendDocument, "100", 3);
    const captionRu = call(M.sendDocument, "200", 3);
    expect(captionUz).toContain("Onyx ma’lumotlari");
    expect(/[А-Яа-яЁё]/.test(captionUz)).toBe(false);
    expect(captionRu).toContain("Данные Onyx за");
    const nameUz = call(M.sendDocument, "100", 1);
    const nameRu = call(M.sendDocument, "200", 1);
    expect(nameUz).toMatch(/^Onyx ma’lumotlari \d{2}\.\d{2}\.\d{4}\.onyx$/);
    expect(nameRu).toMatch(/^Данные Onyx за \d{2}\.\d{2}\.\d{4}\.onyx$/);
    const msgUz = call(M.sendMessage, "100", 1);
    const msgRu = call(M.sendMessage, "200", 1);
    expect(msgUz).toContain("yetkazilmadi");
    expect(/[А-Яа-яЁё]/.test(msgUz)).toBe(false);
    expect(msgRu).toContain("не доставлена (1 из 2 чатов");
  });
});

describe("o'z ombori (Telegram'dan mustaqil)", () => {
  it("baxtli yo'l: fayl omborga ham yoziladi, javobda storage.ok", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.storage).toMatchObject({ ok: true, driver: "vercel-blob" });
    expect(M.saveStorage).toHaveBeenCalledTimes(1);
    const [name, bytes] = M.saveStorage.mock.calls[0] as [string, Buffer];
    expect(name).toMatch(/^onyx-backup-\d{4}-\d{2}-\d{2}\.json\.gz$/);
    // Telegram'ga ketgan baytlar bilan bir xil fayl.
    expect(Buffer.compare(bytes, M.sendDocument.mock.calls[0][2] as Buffer)).toBe(0);
    const audit = M.auditCreate.mock.calls[0][0] as { data: { payload: { storage: string } } };
    expect(audit.data.payload.storage).toBe("vercel-blob");
  });

  it("ombor yiqildi → Telegram baribir yuboriladi; 500 storage_failed, ega ogohlantiriladi", async () => {
    M.saveStorage.mockResolvedValue({ ok: false, driver: "vercel-blob", reason: "failed", error: "blob 503" });
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false, reason: "storage_failed", delivered: 1, heartbeat: true });
    expect(body.storage).toMatchObject({ ok: false, reason: "failed" });
    expect(M.sendDocument).toHaveBeenCalledTimes(1);
    expect(M.sendMessage).toHaveBeenCalledTimes(1);
    const msg = String(M.sendMessage.mock.calls[0][1]);
    expect(msg).toContain("НЕ сохранена в хранилище");
    expect(msg).toContain("blob 503");
  });

  it("ombor throw qilsa ham Telegram yo'li buzilmaydi", async () => {
    M.saveStorage.mockRejectedValue(new Error("boom"));
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.reason).toBe("storage_failed");
    expect(body.storage).toMatchObject({ ok: false, error: "boom" });
    expect(M.sendDocument).toHaveBeenCalledTimes(1);
  });

  it("Telegram yiqildi, ombor ishladi → send_failed, storage.ok javobda; xabarda ombor qatori yo'q", async () => {
    M.sendDocument.mockResolvedValue({ ok: false, error: "bot blocked" });
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.reason).toBe("send_failed");
    expect(body.storage).toMatchObject({ ok: true });
    expect(String(M.sendMessage.mock.calls[0][1])).not.toContain("хранилище");
  });

  it("ikkalasi ham yiqildi → bitta xabarda ikkala muammo", async () => {
    M.sendDocument.mockResolvedValue({ ok: false, error: "bot blocked" });
    M.saveStorage.mockResolvedValue({ ok: false, driver: "vercel-blob", reason: "failed", error: "blob 503" });
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(M.sendMessage).toHaveBeenCalledTimes(1);
    const msg = String(M.sendMessage.mock.calls[0][1]);
    expect(msg).toContain("не доставлена");
    expect(msg).toContain("НЕ сохранена в хранилище");
  });

  it("ombor sozlanmagan (not_configured) → 200, ogohlantirish yo'q, javobda ko'rinadi", async () => {
    M.saveStorage.mockResolvedValue({ ok: false, driver: "none", reason: "not_configured" });
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.storage).toEqual({ ok: false, driver: "none", reason: "not_configured" });
    expect(M.sendMessage).not.toHaveBeenCalled();
  });

  it("ega yo'q bo'lsa ham nusxa omborga yoziladi", async () => {
    M.userFindMany.mockImplementation(() => Promise.resolve([]));
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.reason).toBe("no_owners");
    expect(M.saveStorage).toHaveBeenCalledTimes(1);
    expect(body.storage).toMatchObject({ ok: true });
  });

  it("50 MB dan katta fayl ham omborga yoziladi", async () => {
    M.packOverride = {
      bytes: Buffer.alloc(TELEGRAM_DOCUMENT_LIMIT_BYTES + 1),
      filename: "onyx-backup-2026-12-15.json.gz",
      encrypted: false,
      redacted: [],
    };
    const res = await GET(req());
    const body = await res.json();
    expect(body.reason).toBe("oversize");
    expect(M.saveStorage).toHaveBeenCalledTimes(1);
    expect(body.storage).toMatchObject({ ok: true });
  });

  it("snapshot yiqilsa omborga hech narsa yozilmaydi", async () => {
    M.appConfigFindMany.mockRejectedValue(new Error("db down"));
    await GET(req());
    expect(M.saveStorage).not.toHaveBeenCalled();
  });
});
