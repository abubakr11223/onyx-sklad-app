// «Тестовые роли» — /login/test: ссылка открывает сессию ТОЛЬКО тестовой
// учётки (логин *@onyx.test), активной и с той же tokenVersion.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signTestLoginToken, verifyTestLoginToken } from "@/lib/auth";
import { isTestAccountEmail, TEST_ROLES } from "@/lib/test-roles";

const M = vi.hoisted(() => ({ userFindFirst: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: { user: { findFirst: (...a: unknown[]) => M.userFindFirst(...a) } },
}));

process.env.AUTH_COOKIE_SECRET = "test-secret-for-test-roles";

import { GET } from "@/app/login/test/route";

const USER_ID = "cktestuser00000000000000";
const req = (token: string) =>
  new Request(`https://onyx.example/login/test?token=${encodeURIComponent(token)}`);
const isFail = (res: Response) => (res.headers.get("location") ?? "").includes("/login?error=magic");

beforeEach(() => {
  M.userFindFirst.mockReset();
  M.userFindFirst.mockResolvedValue({ id: USER_ID, email: "manager@onyx.test", tokenVersion: 2, locale: "ru" });
});

describe("test-login token", () => {
  it("round-trips and rejects tampering / expiry", async () => {
    const exp = Date.now() + 60_000;
    const token = await signTestLoginToken(USER_ID, 2, exp);
    expect(await verifyTestLoginToken(token)).toEqual({ ok: true, userId: USER_ID, tokenVersion: 2, expiresAtMs: exp });
    expect((await verifyTestLoginToken(token.replace(".2.", ".3."))).ok).toBe(false);
    expect((await verifyTestLoginToken(token, exp + 1)).ok).toBe(false);
    expect((await verifyTestLoginToken("magic.a.b.c.d")).ok).toBe(false);
  });

  it("test accounts are only the fixed *@onyx.test set", () => {
    for (const r of TEST_ROLES) expect(isTestAccountEmail(r.email)).toBe(true);
    expect(isTestAccountEmail("MANAGER@onyx.test")).toBe(true);
    expect(isTestAccountEmail("owner@onyx.local")).toBe(false);
    expect(isTestAccountEmail("someone@onyx.test")).toBe(false);
    expect(isTestAccountEmail(null)).toBe(false);
  });
});

describe("/login/test GET", () => {
  it("valid link → session cookie (1 day) and redirect to /", async () => {
    const res = await GET(req(await signTestLoginToken(USER_ID, 2, Date.now() + 60_000)));
    expect(isFail(res)).toBe(false);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/onyx_session=session\./);
    expect(cookie).toMatch(/Max-Age=86400/);
  });

  it("refuses a real (non-test) account even with a valid signature", async () => {
    M.userFindFirst.mockResolvedValue({ id: USER_ID, email: "owner@onyx.local", tokenVersion: 2, locale: "ru" });
    const res = await GET(req(await signTestLoginToken(USER_ID, 2, Date.now() + 60_000)));
    expect(isFail(res)).toBe(true);
    expect(res.headers.get("set-cookie") ?? "").not.toMatch(/onyx_session=session/);
  });

  it("refuses revoked links (tokenVersion moved on) and inactive accounts", async () => {
    const res = await GET(req(await signTestLoginToken(USER_ID, 1, Date.now() + 60_000)));
    expect(isFail(res)).toBe(true);
    M.userFindFirst.mockResolvedValue(null);
    const res2 = await GET(req(await signTestLoginToken(USER_ID, 2, Date.now() + 60_000)));
    expect(isFail(res2)).toBe(true);
    expect(M.userFindFirst.mock.calls[0][0]).toMatchObject({ where: { isActive: true } });
  });

  it("refuses expired, forged and magic-link tokens", async () => {
    expect(isFail(await GET(req(await signTestLoginToken(USER_ID, 2, Date.now() - 1))))).toBe(true);
    expect(isFail(await GET(req("testlogin.x.9999999999999.2.deadbeef")))).toBe(true);
    expect(isFail(await GET(req("")))).toBe(true);
  });
});
