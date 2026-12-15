// /api/push/token: телефон сохраняет FCM-токен за вошедшим (только со своей
// страницы, только JSON), забывает при DELETE и при выходе из аккаунта.
import { beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  jar: new Map<string, string>(),
  tokens: [] as { token: string; userId: string; platform: string }[],
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: async () => S.user }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (S.jar.has(k) ? { name: k, value: S.jar.get(k)! } : undefined),
    set: (k: string, v: string) => void S.jar.set(k, v),
    delete: (k: string) => void S.jar.delete(k),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));
vi.mock("@/lib/db", () => ({
  db: {
    deviceToken: {
      upsert: vi.fn(
        async ({ where, create, update }: { where: { token: string }; create: { userId: string; token: string; platform: string }; update: { userId: string; platform: string } }) => {
          const row = S.tokens.find((t) => t.token === where.token);
          if (row) Object.assign(row, { userId: update.userId, platform: update.platform });
          else S.tokens.push({ token: create.token, userId: create.userId, platform: create.platform });
          return {};
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { token: string; userId?: string } }) => {
        const before = S.tokens.length;
        S.tokens = S.tokens.filter((t) => !(t.token === where.token && (!where.userId || t.userId === where.userId)));
        return { count: before - S.tokens.length };
      }),
    },
  },
}));

import { DELETE, POST } from "@/app/api/push/token/route";
import { PUSH_COOKIE, parseDeviceTokenBody } from "@/lib/device-tokens";

const TOKEN = "dGVzdC10b2tlbg:APA91bH-abcdefghijklmnopqrstuvwxyz_0123456789";

function req(method: "POST" | "DELETE", body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://onyxstone.uz/api/push/token", {
    method,
    headers: { host: "onyxstone.uz", "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  S.user = null;
  S.jar.clear();
  S.tokens = [];
});

describe("разбор тела", () => {
  it("принимает FCM-токен и платформу; мусор — null", () => {
    expect(parseDeviceTokenBody({ token: ` ${TOKEN} `, platform: "android" })).toEqual({ token: TOKEN, platform: "android" });
    expect(parseDeviceTokenBody({ token: "short", platform: "ios" })).toBeNull();
    expect(parseDeviceTokenBody({ token: TOKEN, platform: "web" })).toBeNull();
    expect(parseDeviceTokenBody({ token: `${TOKEN}<script>`, platform: "ios" })).toBeNull();
    expect(parseDeviceTokenBody({ token: "x".repeat(5000), platform: "ios" })).toBeNull();
    expect(parseDeviceTokenBody("nope")).toBeNull();
  });
});

describe("POST /api/push/token", () => {
  it("без входа — 401, ничего не сохранено", async () => {
    const res = await POST(req("POST", { token: TOKEN, platform: "android" }));
    expect(res.status).toBe(401);
    expect(S.tokens).toEqual([]);
  });

  it("чужой сайт — 403; не JSON — 400", async () => {
    S.user = { id: "u1", role: "MANAGER" };
    expect((await POST(req("POST", { token: TOKEN, platform: "android" }, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(req("POST", { token: TOKEN, platform: "android" }, { "content-type": "text/plain" }))).status).toBe(400);
    expect((await POST(req("POST", { token: "bad", platform: "android" }))).status).toBe(400);
    expect(S.tokens).toEqual([]);
  });

  it("сохраняет за вошедшим и запоминает в cookie; другой человек на том же телефоне — строка переходит", async () => {
    S.user = { id: "u1", role: "MANAGER" };
    const res = await POST(req("POST", { token: TOKEN, platform: "android" }, { origin: "https://onyxstone.uz" }));
    expect(res.status).toBe(200);
    expect(S.tokens).toEqual([{ token: TOKEN, userId: "u1", platform: "android" }]);
    expect(S.jar.get(PUSH_COOKIE)).toBe(TOKEN);
    S.user = { id: "u2", role: "OWNER" };
    await POST(req("POST", { token: TOKEN, platform: "android" }));
    expect(S.tokens).toEqual([{ token: TOKEN, userId: "u2", platform: "android" }]);
  });
});

describe("DELETE /api/push/token и выход", () => {
  it("DELETE — только свой токен (из cookie)", async () => {
    S.tokens = [{ token: TOKEN, userId: "u1", platform: "ios" }];
    S.jar.set(PUSH_COOKIE, TOKEN);
    S.user = { id: "u2", role: "MANAGER" };
    await DELETE(req("DELETE", undefined));
    expect(S.tokens).toHaveLength(1);
    S.jar.set(PUSH_COOKIE, TOKEN);
    S.user = { id: "u1", role: "MANAGER" };
    expect((await DELETE(req("DELETE", undefined))).status).toBe(200);
    expect(S.tokens).toEqual([]);
    expect(S.jar.has(PUSH_COOKIE)).toBe(false);
  });

  it("выход из аккаунта забывает токен этого телефона", async () => {
    S.tokens = [
      { token: TOKEN, userId: "u1", platform: "android" },
      { token: `${TOKEN}-other`, userId: "u1", platform: "ios" },
    ];
    S.jar.set(PUSH_COOKIE, TOKEN);
    S.jar.set("onyx_session", "x");
    const { logoutSession } = await import("@/app/login/actions");
    await expect(logoutSession()).rejects.toMatchObject({ url: "/login" });
    expect(S.tokens.map((t) => t.token)).toEqual([`${TOKEN}-other`]);
    expect(S.jar.has(PUSH_COOKIE)).toBe(false);
    expect(S.jar.has("onyx_session")).toBe(false);
  });
});
