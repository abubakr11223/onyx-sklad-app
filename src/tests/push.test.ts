// Push (FCM HTTP v1): ключи только из окружения, JWT подписан без библиотек,
// сообщение уходит на каждый телефон получателя на его языке, мёртвые токены
// удаляются, без ключей — тихий пропуск. Повтор уведомления push не шлёт.
import { createVerify, generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fcmAccessToken,
  fcmConfigFromEnv,
  isInvalidTokenError,
  isRawApnsToken,
  resetFcmTokenCache,
  sendFcmMessage,
  signServiceJwt,
  type FcmConfig,
} from "@/lib/fcm";
import { pushNotifications, resetPushLog, type PushDb, type PushTokenRow } from "@/lib/push";
import { notifyUsers, type NotificationWriter } from "@/lib/notifications";
import { pushHref, pushPlatform } from "@/lib/push-client";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const CFG: FcmConfig = { projectId: "onyx-test", clientEmail: "push@onyx-test.iam.gserviceaccount.com", privateKey: PEM };
const FCM_TOKEN = "fcm-token-AAAA:APA91bHabcdefghijklmnop";

beforeEach(() => {
  resetFcmTokenCache();
  resetPushLog();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function jsonRes(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** fetch: токен OAuth и ответ FCM по очереди. */
function fakeFetch(fcm: (body: { message: Record<string, unknown> }) => Response = () => jsonRes(200, { name: "m/1" })) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, init: init ?? {} });
    if (u.startsWith("https://oauth2.googleapis.com/token")) return jsonRes(200, { access_token: "ya29.test", expires_in: 3600 });
    return fcm(JSON.parse(String(init?.body)));
  });
  return { fetch: f as unknown as typeof fetch, calls };
}

describe("ключи FCM из окружения", () => {
  it("JSON сервисного аккаунта", () => {
    const env = {
      FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: "p", client_email: "e@x", private_key: "-----BEGIN\\nKEY\\n-----" }),
    };
    expect(fcmConfigFromEnv(env)).toEqual({ projectId: "p", clientEmail: "e@x", privateKey: "-----BEGIN\nKEY\n-----" });
  });
  it("три переменные FIREBASE_*, «\\n» в ключе разворачивается", () => {
    expect(
      fcmConfigFromEnv({ FIREBASE_PROJECT_ID: "p", FIREBASE_CLIENT_EMAIL: "e@x", FIREBASE_PRIVATE_KEY: "a\\nb" }),
    ).toEqual({ projectId: "p", clientEmail: "e@x", privateKey: "a\nb" });
  });
  it("нет или мусор — null", () => {
    expect(fcmConfigFromEnv({})).toBeNull();
    expect(fcmConfigFromEnv({ FCM_SERVICE_ACCOUNT_JSON: "{oops" })).toBeNull();
    expect(fcmConfigFromEnv({ FIREBASE_PROJECT_ID: "p", FIREBASE_CLIENT_EMAIL: "e@x" })).toBeNull();
  });
});

describe("JWT и токен доступа", () => {
  it("RS256: подпись проверяется открытым ключом, claims для FCM", () => {
    const jwt = signServiceJwt(CFG, 1_700_000_000);
    const [h, c, sig] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(JSON.parse(Buffer.from(c, "base64url").toString())).toEqual({
      iss: CFG.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    const v = createVerify("RSA-SHA256");
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
  });

  it("токен кешируется до истечения", async () => {
    const { fetch, calls } = fakeFetch();
    let now = 1_700_000_000_000;
    const deps = { fetch, now: () => now };
    expect(await fcmAccessToken(CFG, deps)).toBe("ya29.test");
    now += 30 * 60_000;
    await fcmAccessToken(CFG, deps);
    expect(calls).toHaveLength(1);
    now += 31 * 60_000;
    await fcmAccessToken(CFG, deps);
    expect(calls).toHaveLength(2);
    expect(String(calls[0].init.body)).toContain("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer");
  });
});

describe("отправка одного сообщения", () => {
  it("успех: v1 messages:send с токеном доступа, title/body и data", async () => {
    const { fetch, calls } = fakeFetch();
    const r = await sendFcmMessage(CFG, { token: FCM_TOKEN, title: "Onyx", body: "Привет", data: { href: "/x" } }, { fetch });
    expect(r).toEqual({ ok: true });
    const send = calls[1];
    expect(send.url).toBe("https://fcm.googleapis.com/v1/projects/onyx-test/messages:send");
    expect((send.init.headers as Record<string, string>).Authorization).toBe("Bearer ya29.test");
    expect(JSON.parse(String(send.init.body)).message).toMatchObject({
      token: FCM_TOKEN,
      notification: { title: "Onyx", body: "Привет" },
      data: { href: "/x" },
    });
  });

  it("UNREGISTERED / 404 — токен мёртв; 500 — нет; сеть — не бросает", async () => {
    const dead = fakeFetch(() =>
      jsonRes(404, { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }),
    );
    expect(await sendFcmMessage(CFG, { token: FCM_TOKEN, title: "", body: "", data: {} }, { fetch: dead.fetch })).toMatchObject({
      ok: false,
      invalidToken: true,
    });
    resetFcmTokenCache();
    const busy = fakeFetch(() => jsonRes(500, { error: { status: "INTERNAL" } }));
    expect(await sendFcmMessage(CFG, { token: FCM_TOKEN, title: "", body: "", data: {} }, { fetch: busy.fetch })).toMatchObject({
      ok: false,
      invalidToken: false,
    });
    resetFcmTokenCache();
    const down = vi.fn(async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    expect(await sendFcmMessage(CFG, { token: FCM_TOKEN, title: "", body: "", data: {} }, { fetch: down })).toMatchObject({
      ok: false,
      invalidToken: false,
      error: "offline",
    });
  });

  it("разбор ошибок FCM", () => {
    expect(isInvalidTokenError(403, { error: { details: [{ errorCode: "SENDER_ID_MISMATCH" }] } })).toBe(true);
    expect(isInvalidTokenError(400, { error: { status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" } })).toBe(true);
    expect(isInvalidTokenError(400, { error: { status: "INVALID_ARGUMENT", message: "bad payload" } })).toBe(false);
    expect(isRawApnsToken("A".repeat(64))).toBe(true);
    expect(isRawApnsToken(FCM_TOKEN)).toBe(false);
  });
});

function tokenDb(rows: PushTokenRow[]) {
  const store = [...rows];
  const db = {
    deviceToken: {
      findMany: vi.fn(async ({ where }: { where: { userId: { in: string[] } } }) =>
        store.filter((r) => where.userId.in.includes(r.userId)),
      ),
      deleteMany: vi.fn(async ({ where }: { where: { token: { in: string[] } } }) => {
        const before = store.length;
        for (let i = store.length - 1; i >= 0; i--) if (where.token.in.includes(store[i].token)) store.splice(i, 1);
        return { count: before - store.length };
      }),
    },
  };
  return { db: db as typeof db & PushDb, store };
}

const SALE = {
  kind: "SALE" as const,
  params: { stone: "Оникс", customer: "Тимур", cents: 150000, currency: "USD" },
  href: "/prodazha?view=history",
};

describe("pushNotifications — рассылка по телефонам", () => {
  it("без ключей — тихо пропускает и не трогает базу (лог один раз)", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { db } = tokenDb([]);
    await pushNotifications(db, [{ id: "n1", userId: "o1" }], SALE, { config: null });
    await pushNotifications(db, [{ id: "n2", userId: "o1" }], SALE, { config: null });
    expect(db.deviceToken.findMany).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(1);
  });

  it("каждый телефон получателя, текст на его языке, data.href и id уведомления", async () => {
    const send = vi.fn(async () => ({ ok: true as const }));
    const { db } = tokenDb([
      { token: "tok-ru-0000000000000000000", platform: "android", userId: "o1", user: { locale: "ru" } },
      { token: "tok-uz-0000000000000000000", platform: "ios", userId: "o2", user: { locale: "uz" } },
      { token: "tok-other-000000000000000000", platform: "ios", userId: "m9", user: { locale: "ru" } },
    ]);
    const stats = await pushNotifications(
      db,
      [
        { id: "n1", userId: "o1" },
        { id: "n2", userId: "o2" },
      ],
      SALE,
      { config: CFG, send },
    );
    expect(stats).toMatchObject({ sent: 2, failed: 0 });
    const msgs = (send.mock.calls as unknown as [FcmConfig, { token: string; title: string; body: string; data: Record<string, string> }][]).map((c) => c[1]);
    const ru = msgs.find((m) => m.token.startsWith("tok-ru"))!;
    const uz = msgs.find((m) => m.token.startsWith("tok-uz"))!;
    expect(ru.title).toBe("Onyx");
    expect(ru.body).toMatch(/^Продажа: Оникс — Тимур/);
    expect(uz.body).toMatch(/^Sotuv: Оникс — Тимур/);
    expect(ru.data).toEqual({ href: "/prodazha?view=history", notificationId: "n1" });
    expect(uz.data.notificationId).toBe("n2");
  });

  it("мёртвый токен удаляется; сырой APNs пропускается; сбой отправки не бросает", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    const send = vi.fn(async (_c: FcmConfig, m: { token: string }) =>
      m.token.startsWith("dead")
        ? { ok: false as const, invalidToken: true, error: "HTTP 404" }
        : { ok: false as const, invalidToken: false, error: "HTTP 500" },
    );
    const { db, store } = tokenDb([
      { token: "dead-000000000000000000000", platform: "android", userId: "o1", user: { locale: "ru" } },
      { token: "busy-000000000000000000000", platform: "android", userId: "o1", user: { locale: "ru" } },
      { token: "B".repeat(64), platform: "ios", userId: "o1", user: { locale: null } },
    ]);
    const stats = await pushNotifications(db, [{ id: "n1", userId: "o1" }], SALE, { config: CFG, send });
    expect(stats).toEqual({ sent: 0, failed: 2, removed: 1, skipped: 1 });
    expect(store.map((r) => r.token)).toEqual(["busy-000000000000000000000", "B".repeat(64)]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("сбой базы — не бросает", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = {
      deviceToken: {
        findMany: vi.fn(async () => Promise.reject(new Error("db down"))),
        deleteMany: vi.fn(),
      },
    } as unknown as PushDb;
    await expect(pushNotifications(db, [{ id: "n1", userId: "o1" }], SALE, { config: CFG })).resolves.toMatchObject({ sent: 0 });
  });
});

describe("notifyUsers → push", () => {
  function writerWithTokens() {
    const keys = new Set<string>();
    const { db: tokens } = tokenDb([
      { token: FCM_TOKEN, platform: "android", userId: "o1", user: { locale: "ru" } },
    ]);
    const db = {
      ...tokens,
      notification: {
        createManyAndReturn: vi.fn(async ({ data }: { data: { userId: string; dedupeKey: string | null }[] }) =>
          data
            .filter((r) => {
              const k = `${r.userId}|${r.dedupeKey}`;
              if (r.dedupeKey && keys.has(k)) return false;
              keys.add(k);
              return true;
            })
            .map((r, i) => ({ id: `n${keys.size}-${i}`, userId: r.userId })),
        ),
      },
    };
    return db as unknown as NotificationWriter & PushDb;
  }

  it("с ключами: новое уведомление уходит push'ем; повтор по ключу — нет", async () => {
    vi.stubEnv("FCM_SERVICE_ACCOUNT_JSON", JSON.stringify({ project_id: CFG.projectId, client_email: CFG.clientEmail, private_key: PEM }));
    const { fetch, calls } = fakeFetch();
    vi.stubGlobal("fetch", fetch);
    const db = writerWithTokens();
    const input = { ...SALE, dedupeKey: "sale:s1" };
    await notifyUsers(db, ["o1"], input);
    await notifyUsers(db, ["o1"], input);
    const sends = calls.filter((c) => c.url.includes("messages:send"));
    expect(sends).toHaveLength(1);
    expect(JSON.parse(String(sends[0].init.body)).message.data.href).toBe("/prodazha?view=history");
    vi.unstubAllGlobals();
  });

  it("без ключей: уведомление записано, сеть не трогаем", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubEnv("FCM_SERVICE_ACCOUNT_JSON", "");
    vi.stubEnv("FIREBASE_PROJECT_ID", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const created = await notifyUsers(writerWithTokens(), ["o1"], { ...SALE, dedupeKey: "sale:s2" });
    expect(created).toHaveLength(1);
    expect(f).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("push в оболочке (клиент)", () => {
  it("нажатие ведёт только на свой путь", () => {
    expect(pushHref({ href: "/otgruzki/s1" })).toBe("/otgruzki/s1");
    expect(pushHref({ href: "https://evil.example" })).toBe("/uvedomleniya");
    expect(pushHref({ href: "//evil.example" })).toBe("/uvedomleniya");
    expect(pushHref(null)).toBe("/uvedomleniya");
  });
  it("только приложение Android/iOS", () => {
    expect(pushPlatform(undefined)).toBeNull();
    expect(pushPlatform({ isNativePlatform: () => false, getPlatform: () => "web" })).toBeNull();
    expect(pushPlatform({ isNativePlatform: () => true, getPlatform: () => "android" })).toBe("android");
    expect(pushPlatform({ isNativePlatform: () => true, getPlatform: () => "ios" })).toBe("ios");
  });
});
