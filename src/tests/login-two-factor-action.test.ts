// T-16 — вход по паролю со вторым шагом «Код из Telegram» (сами server actions).
//
// Главное: пока код не подтверждён, onyx_session НЕ ставится; код уходит в
// Telegram сотрудника; неверный код считается неудачей входа (троттлинг).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const verifyUserPassword = vi.fn();
vi.mock("@/lib/password", () => ({
  verifyUserPassword: (...a: unknown[]) => verifyUserPassword(...a),
}));

const sendMessage = vi.fn();
vi.mock("@/lib/telegram", () => ({
  sendMessage: (...a: unknown[]) => sendMessage(...a),
}));

// ── БД: пользователь, политика, LoginCode (в памяти), троттлинг, журнал ──
let user: Record<string, unknown> | null = null;
let policy: string | null = null;
type Code = { id: string; userId: string; codeHash: string; expiresAt: Date; attempts: number; consumedAt: Date | null; createdAt: Date };
let codes: Code[] = [];
const attemptUpsert = vi.fn();
const attemptFindUnique = vi.fn();
const attemptDeleteMany = vi.fn();
const auditCreate = vi.fn();

type W = { id?: string; userId?: string; consumedAt?: null; expiresAt?: { gt: Date }; attempts?: { lt: number } };
const hit = (c: Code, w: W) =>
  (w.id === undefined || c.id === w.id) &&
  (w.userId === undefined || c.userId === w.userId) &&
  (w.consumedAt === undefined || c.consumedAt === null) &&
  (w.expiresAt === undefined || c.expiresAt > w.expiresAt.gt) &&
  (w.attempts === undefined || c.attempts < w.attempts.lt);

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findFirst: async ({ where }: { where: { id?: string } }) =>
        user && (!where.id || where.id === user.id) ? user : null,
    },
    appConfig: { findUnique: async () => (policy ? { value: policy } : null) },
    loginAttempt: {
      findUnique: (...a: unknown[]) => attemptFindUnique(...a),
      upsert: (...a: unknown[]) => attemptUpsert(...a),
      deleteMany: (...a: unknown[]) => attemptDeleteMany(...a),
    },
    auditLog: { create: (...a: unknown[]) => auditCreate(...a) },
    loginCode: {
      updateMany: async ({ where, data }: { where: W; data: Record<string, unknown> }) => {
        const rows = codes.filter((c) => hit(c, where));
        for (const c of rows) {
          if (data.consumedAt) c.consumedAt = data.consumedAt as Date;
          if (data.attempts) c.attempts += 1;
        }
        return { count: rows.length };
      },
      create: async ({ data }: { data: { userId: string; codeHash: string; expiresAt: Date } }) => {
        const c = { id: `lc${codes.length + 1}`, attempts: 0, consumedAt: null, createdAt: new Date(), ...data };
        codes.push(c);
        return { id: c.id };
      },
      update: async ({ where, data }: { where: { id: string }; data: { codeHash: string } }) => {
        const c = codes.find((x) => x.id === where.id)!;
        c.codeHash = data.codeHash;
        return c;
      },
      findFirst: async ({ where }: { where: W }) =>
        [...codes].reverse().find((c) => hit(c, where)) ?? null,
    },
  },
}));

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined),
    set: (k: string, v: string) => jar.set(k, v),
    delete: (k: string) => jar.delete(k),
  }),
  headers: async () => new Headers(),
}));

class RedirectError extends Error {
  constructor(public url: string) {
    super(`REDIRECT:${url}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new RedirectError(url);
  },
}));

import { loginWithPassword, verifyLoginCode, resendLoginCode } from "@/app/login/actions";
import { SESSION_COOKIE, TWO_FACTOR_COOKIE } from "@/lib/auth";
import { LOGIN_MAX_FAILURES_EMAIL } from "@/lib/login-throttle";

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}
async function run(action: (f: FormData) => Promise<void>, fields: Record<string, string>) {
  try {
    await action(fd(fields));
  } catch (e) {
    if (e instanceof RedirectError) return e.url;
    throw e;
  }
  throw new Error("ожидался redirect");
}
/** Код из последнего сообщения бота. */
const sentCode = () => String(sendMessage.mock.calls.at(-1)?.[1]).match(/\d{6}/)?.[0] ?? "";

const OLD_ENV = { ...process.env };
beforeEach(() => {
  process.env.AUTH_COOKIE_SECRET = "test-secret-for-vitest-please-ignore";
  jar.clear();
  codes = [];
  policy = null;
  user = {
    id: "u1",
    email: "a@b.uz",
    passwordHash: "pbkdf2$1$c2FsdA==$aGFzaA==",
    tokenVersion: 2,
    locale: "ru",
    role: "MANAGER",
    twoFactorEnabled: true,
    telegramId: "555",
  };
  verifyUserPassword.mockReset().mockResolvedValue(true);
  sendMessage.mockReset().mockResolvedValue({ ok: true, messageId: 1 });
  attemptFindUnique.mockReset().mockResolvedValue(null);
  attemptUpsert.mockReset().mockResolvedValue({});
  attemptDeleteMany.mockReset().mockResolvedValue({ count: 0 });
  auditCreate.mockReset().mockResolvedValue({});
});
afterEach(() => {
  process.env = { ...OLD_ENV };
});

const login = () => run(loginWithPassword, { email: "a@b.uz", password: "right", next: "/prodazha" });

describe("T-16 — второй шаг входа", () => {
  it("верный пароль при включённом коде: сессии нет, код ушёл в Telegram сотрудника", async () => {
    const url = await login();
    expect(url).toBe("/login?step=code&next=%2Fprodazha");
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect(jar.has(TWO_FACTOR_COOKIE)).toBe(true);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][0]).toBe("555");
    expect(sentCode()).toMatch(/^\d{6}$/);
    // В БД — только хеш.
    expect(codes[0].codeHash).not.toContain(sentCode());
    expect(auditCreate.mock.calls.some((c) => c[0].data.action === "LOGIN_2FA")).toBe(true);
  });

  it("верный код → сессия как при обычном входе, полувход снят", async () => {
    await login();
    const url = await run(verifyLoginCode, { code: sentCode(), next: "/prodazha" });
    expect(url).toBe("/prodazha");
    expect(jar.has(SESSION_COOKIE)).toBe(true);
    expect(jar.has(TWO_FACTOR_COOKIE)).toBe(false);
    expect(attemptDeleteMany).toHaveBeenCalled();
  });

  it("неверный код → снова шаг кода, неудача записана в троттлинг, сессии нет", async () => {
    await login();
    const wrong = sentCode() === "000000" ? "111111" : "000000";
    const url = await run(verifyLoginCode, { code: wrong, next: "/" });
    expect(url).toBe("/login?step=code&error=code&next=%2F");
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    const scopes = attemptUpsert.mock.calls.map((c) => c[0].where.scope_key.scope);
    expect(scopes).toContain("email");
  });

  it("код повторно не используется", async () => {
    await login();
    const code = sentCode();
    await run(verifyLoginCode, { code, next: "/" });
    jar.delete(SESSION_COOKIE);
    // Подделать полувход нельзя, но даже старый cookie с тем же кодом не пройдёт.
    const url = await run(verifyLoginCode, { code, next: "/" });
    expect(url).toContain("error=code_expired");
    expect(jar.has(SESSION_COOKIE)).toBe(false);
  });

  it("троттлинг: порог достигнут — код даже не проверяется", async () => {
    await login();
    attemptFindUnique.mockResolvedValue({ failures: LOGIN_MAX_FAILURES_EMAIL, firstAt: new Date() });
    const url = await run(verifyLoginCode, { code: sentCode(), next: "/" });
    expect(url).toContain("error=throttled");
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect(codes[0].attempts).toBe(0);
  });

  it("бот не доставил код → вход не продолжается (fail-closed)", async () => {
    sendMessage.mockResolvedValue({ ok: false, error: "network" });
    const url = await login();
    expect(url).toContain("error=code_send");
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect(jar.has(TWO_FACTOR_COOKIE)).toBe(false);
  });

  it("код включён, но Telegram отвязан → вход закрыт с понятной причиной", async () => {
    user = { ...user!, telegramId: null };
    const url = await login();
    expect(url).toContain("error=no_telegram");
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("обязательная политика «все» без Telegram — вход по паролю, запись в журнал", async () => {
    user = { ...user!, twoFactorEnabled: false, telegramId: null };
    policy = "all";
    const url = await login();
    expect(url).toBe("/prodazha");
    expect(jar.has(SESSION_COOKIE)).toBe(true);
    const payloads = auditCreate.mock.calls.map((c) => c[0].data.payload.result);
    expect(payloads).toContain("skipped_no_telegram");
  });

  it("политика «владелец» включает код владельцу без личной галочки", async () => {
    user = { ...user!, role: "OWNER", twoFactorEnabled: false };
    policy = "owner";
    const url = await login();
    expect(url).toContain("step=code");
    expect(jar.has(SESSION_COOKIE)).toBe(false);
  });

  it("код не включён — вход как раньше, без Telegram", async () => {
    user = { ...user!, twoFactorEnabled: false };
    const url = await login();
    expect(url).toBe("/prodazha");
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("без полувхода проверять нечего", async () => {
    const url = await run(verifyLoginCode, { code: "123456", next: "/" });
    expect(url).toContain("error=code_expired");
  });

  it("«отправить ещё раз» не чаще раза в минуту", async () => {
    await login();
    const url = await run(resendLoginCode, { next: "/" });
    expect(url).toContain("error=resend_wait");
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });
});
