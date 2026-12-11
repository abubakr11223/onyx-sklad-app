// T-16 — двухфакторный вход: чистые решения, LoginCode (хеш, срок, попытки,
// одноразовость) и подписанный «полувход» onyx_2fa.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LOGIN_CODE_MAX_ATTEMPTS,
  LOGIN_CODE_TTL_MS,
  checkLoginCode,
  codeRowState,
  createLoginCode,
  decideTwoFactor,
  decideTwoFactorToggle,
  generateLoginCode,
  normalizeCodeInput,
  parseTwoFactorPolicy,
  policyRequiresTwoFactor,
} from "@/lib/two-factor";
import { signTwoFactorToken, verifyTwoFactorToken, signSessionToken, verifySessionToken } from "@/lib/auth";

const OLD_ENV = { ...process.env };
beforeEach(() => {
  process.env.AUTH_COOKIE_SECRET = "test-secret-for-vitest-please-ignore";
});
afterEach(() => {
  process.env = { ...OLD_ENV };
});

// ── In-memory LoginCode (только то, что использует two-factor.ts) ──
type Row = {
  id: string;
  userId: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt: Date | null;
  createdAt: Date;
};
type Where = {
  id?: string;
  userId?: string;
  consumedAt?: null;
  expiresAt?: { gt: Date };
  attempts?: { lt: number };
};
function memDb() {
  const rows: Row[] = [];
  let seq = 0;
  const match = (r: Row, w: Where) =>
    (w.id === undefined || r.id === w.id) &&
    (w.userId === undefined || r.userId === w.userId) &&
    (w.consumedAt === undefined || r.consumedAt === null) &&
    (w.expiresAt === undefined || r.expiresAt.getTime() > w.expiresAt.gt.getTime()) &&
    (w.attempts === undefined || r.attempts < w.attempts.lt);
  const loginCode = {
    updateMany: async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
      const hit = rows.filter((r) => match(r, where));
      for (const r of hit) {
        if (data.consumedAt !== undefined) r.consumedAt = data.consumedAt as Date;
        if (data.attempts !== undefined) r.attempts += (data.attempts as { increment: number }).increment;
      }
      return { count: hit.length };
    },
    create: async ({ data }: { data: { userId: string; codeHash: string; expiresAt: Date } }) => {
      const r: Row = { id: `lc${++seq}`, attempts: 0, consumedAt: null, createdAt: new Date(), ...data };
      rows.push(r);
      return { id: r.id };
    },
    update: async ({ where, data }: { where: { id: string }; data: { codeHash: string } }) => {
      const r = rows.find((x) => x.id === where.id)!;
      r.codeHash = data.codeHash;
      return r;
    },
    findFirst: async ({ where }: { where: Where }) => rows.find((r) => match(r, where)) ?? null,
  };
  return { rows, database: { loginCode } as never };
}

describe("решение после верного пароля", () => {
  const base = { role: "MANAGER", twoFactorEnabled: false, telegramId: "555", policy: "off" as const };

  it("код не включён — сессия сразу (поведение до T-16)", () => {
    expect(decideTwoFactor(base)).toBe("session");
  });
  it("личная галочка + Telegram — код", () => {
    expect(decideTwoFactor({ ...base, twoFactorEnabled: true })).toBe("code");
  });
  it("личная галочка без Telegram — вход закрыт (fail-closed)", () => {
    expect(decideTwoFactor({ ...base, twoFactorEnabled: true, telegramId: null })).toBe("no_telegram");
  });
  it("политика «владелец» касается только OWNER", () => {
    expect(decideTwoFactor({ ...base, policy: "owner" })).toBe("session");
    expect(decideTwoFactor({ ...base, role: "OWNER", policy: "owner" })).toBe("code");
  });
  it("политика «все» без Telegram — вход по паролю (не запирает склад)", () => {
    expect(decideTwoFactor({ ...base, policy: "all", telegramId: null })).toBe("unenforceable");
    expect(decideTwoFactor({ ...base, policy: "all" })).toBe("code");
  });
  it("неизвестное значение политики — «off»", () => {
    expect(parseTwoFactorPolicy("yes")).toBe("off");
    expect(parseTwoFactorPolicy(null)).toBe("off");
    expect(parseTwoFactorPolicy("all")).toBe("all");
    expect(policyRequiresTwoFactor("all", "PARTNER")).toBe(true);
  });
});

describe("переключатель", () => {
  it("без Telegram включить нельзя", () => {
    expect(decideTwoFactorToggle({ enable: true, role: "MANAGER", telegramId: null, policy: "off" })).toEqual({
      ok: false,
      error: "no_telegram",
    });
  });
  it("обязательный по политике выключить нельзя", () => {
    expect(decideTwoFactorToggle({ enable: false, role: "OWNER", telegramId: "1", policy: "owner" })).toEqual({
      ok: false,
      error: "enforced",
    });
  });
  it("выключить без Telegram можно (снять защиту, которую нечем исполнить)", () => {
    expect(decideTwoFactorToggle({ enable: false, role: "MANAGER", telegramId: null, policy: "off" }).ok).toBe(true);
  });
});

describe("код", () => {
  it("6 цифр, ввод с пробелами принимается", () => {
    for (let i = 0; i < 50; i++) expect(generateLoginCode()).toMatch(/^\d{6}$/);
    expect(normalizeCodeInput(" 123 456 ")).toBe("123456");
    expect(normalizeCodeInput("12345")).toBeNull();
    expect(normalizeCodeInput("12a456")).toBeNull();
  });

  it("состояние строки: использован → срок → попытки", () => {
    const now = new Date("2026-12-11T10:00:00Z");
    const ok = { attempts: 0, expiresAt: new Date(now.getTime() + 1000), consumedAt: null };
    expect(codeRowState(ok, now)).toBe("usable");
    expect(codeRowState({ ...ok, expiresAt: now }, now)).toBe("expired");
    expect(codeRowState({ ...ok, attempts: LOGIN_CODE_MAX_ATTEMPTS }, now)).toBe("exhausted");
    expect(codeRowState({ ...ok, consumedAt: now }, now)).toBe("consumed");
  });

  it("в БД хранится хеш, а не сам код; срок — 5 минут", async () => {
    const { rows, database } = memDb();
    const now = new Date();
    const c = await createLoginCode("u1", now, database);
    expect(c).not.toBeNull();
    expect(rows[0].codeHash).not.toContain(c!.code);
    expect(rows[0].codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].expiresAt.getTime() - now.getTime()).toBe(LOGIN_CODE_TTL_MS);
  });

  it("верный код — ok один раз (одноразовый)", async () => {
    const { database } = memDb();
    const now = new Date();
    const c = (await createLoginCode("u1", now, database))!;
    const args = { loginCodeId: c.id, userId: "u1", code: c.code };
    expect(await checkLoginCode(args, now, database)).toBe("ok");
    expect(await checkLoginCode(args, now, database)).toBe("consumed");
  });

  it("чужой userId не проверяет код", async () => {
    const { database } = memDb();
    const now = new Date();
    const c = (await createLoginCode("u1", now, database))!;
    expect(await checkLoginCode({ loginCodeId: c.id, userId: "u2", code: c.code }, now, database)).toBe(
      "notfound",
    );
  });

  it("5 неверных — дальше даже верный код не принимается", async () => {
    const { database } = memDb();
    const now = new Date();
    const c = (await createLoginCode("u1", now, database))!;
    const wrong = c.code === "000000" ? "111111" : "000000";
    for (let i = 0; i < LOGIN_CODE_MAX_ATTEMPTS; i++) {
      expect(await checkLoginCode({ loginCodeId: c.id, userId: "u1", code: wrong }, now, database)).toBe("wrong");
    }
    expect(await checkLoginCode({ loginCodeId: c.id, userId: "u1", code: c.code }, now, database)).toBe(
      "exhausted",
    );
  });

  it("через 5 минут код устарел", async () => {
    const { database } = memDb();
    const now = new Date();
    const c = (await createLoginCode("u1", now, database))!;
    const later = new Date(now.getTime() + LOGIN_CODE_TTL_MS + 1);
    expect(await checkLoginCode({ loginCodeId: c.id, userId: "u1", code: c.code }, later, database)).toBe(
      "expired",
    );
  });

  it("новый код гасит прежний", async () => {
    const { database } = memDb();
    const now = new Date();
    const first = (await createLoginCode("u1", now, database))!;
    await createLoginCode("u1", now, database);
    expect(
      await checkLoginCode({ loginCodeId: first.id, userId: "u1", code: first.code }, now, database),
    ).toBe("consumed");
  });

  it("нет секрета — кода нет (fail-closed)", async () => {
    delete process.env.AUTH_COOKIE_SECRET;
    const { rows, database } = memDb();
    expect(await createLoginCode("u1", new Date(), database)).toBeNull();
    expect(rows[0].consumedAt).not.toBeNull();
  });
});

describe("полувход onyx_2fa", () => {
  it("подпись, срок и подмена", async () => {
    const now = Date.now();
    const t = await signTwoFactorToken("u1", "lc1", now + 60_000);
    expect(await verifyTwoFactorToken(t, now)).toEqual({
      ok: true,
      userId: "u1",
      loginCodeId: "lc1",
      expiresAtMs: now + 60_000,
    });
    expect((await verifyTwoFactorToken(t, now + 61_000)).ok).toBe(false);
    expect((await verifyTwoFactorToken(t.replace("u1", "u2"), now)).ok).toBe(false);
  });

  it("полувход не принимается как сессия, сессия — как полувход", async () => {
    const half = await signTwoFactorToken("u1", "lc1", Date.now() + 60_000);
    expect((await verifySessionToken(half)).ok).toBe(false);
    const session = await signSessionToken("u1", 0);
    expect((await verifyTwoFactorToken(session)).ok).toBe(false);
  });
});
