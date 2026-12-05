// U2-C — карточка сотрудника /accounts/[id]: формы шлют back=/accounts/<id>,
// action возвращает туда же с ?ok= / ?error=. Чужой путь (open redirect) или
// путь другого сотрудника не принимается — возврат на список /accounts.
// Mock-паттерн — как в accounts-deactivate-reactivate.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cookieGet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
}));

const findFirst = vi.fn();
const findUnique = vi.fn();
const userUpdate = vi.fn();
const auditCreate = vi.fn();
const $transaction = vi.fn(async (fn: (tx: unknown) => unknown) =>
  fn({
    user: { update: userUpdate },
    auditLog: { create: auditCreate },
  }),
);
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findFirst: (...a: unknown[]) => findFirst(...a),
      findUnique: (...a: unknown[]) => findUnique(...a),
      update: (...a: unknown[]) => userUpdate(...a),
    },
    $transaction: (fn: (tx: unknown) => unknown) => $transaction(fn),
  },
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
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { SESSION_COOKIE, signSessionToken } from "@/lib/auth";
import {
  changeRole,
  deleteAccount,
  reactivateAccount,
  setCanSeePurchasePrice,
  unlinkTelegram,
} from "@/app/accounts/actions";

const OLD_ENV = { ...process.env };

function fd(fields: Record<string, string | string[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  }
  return f;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof RedirectError) return e.url;
    throw e;
  }
  throw new Error("no redirect");
}

beforeEach(async () => {
  process.env.AUTH_COOKIE_SECRET = "test-secret-for-vitest-please-ignore";
  cookieGet.mockReset();
  findFirst.mockReset();
  findUnique.mockReset();
  userUpdate.mockReset();
  auditCreate.mockReset();
  $transaction.mockClear();
  const token = await signSessionToken("owner-id", 0);
  cookieGet.mockImplementation((name: string) =>
    name === SESSION_COOKIE ? { value: token } : undefined,
  );
  findFirst.mockResolvedValue({ id: "owner-id", name: "Owner", role: "OWNER", tokenVersion: 0 });
});

afterEach(() => {
  process.env = { ...OLD_ENV };
});

describe("back=/accounts/<id> — возврат в карточку", () => {
  it("успех → карточка с ?ok=", async () => {
    findUnique.mockResolvedValueOnce({ id: "u1", role: "MANAGER" });
    const url = await redirectOf(
      changeRole(fd({ userId: "u1", role: "WAREHOUSE", back: "/accounts/u1" })),
    );
    expect(url).toBe("/accounts/u1?ok=role");
    expect(userUpdate).toHaveBeenCalledTimes(1);
  });

  it("ошибка → карточка с ?error= (деактивация без подтверждения)", async () => {
    const url = await redirectOf(deleteAccount(fd({ userId: "u1", back: "/accounts/u1" })));
    expect(url).toBe("/accounts/u1?error=confirm");
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("деактивация и возврат доступа остаются в карточке", async () => {
    findUnique.mockResolvedValueOnce({ id: "u1", role: "MANAGER", isActive: true });
    expect(
      await redirectOf(deleteAccount(fd({ userId: "u1", confirm: "yes", back: "/accounts/u1" }))),
    ).toBe("/accounts/u1?ok=deleted");
    findUnique.mockResolvedValueOnce({ id: "u1", role: "MANAGER", isActive: false });
    expect(
      await redirectOf(reactivateAccount(fd({ userId: "u1", back: "/accounts/u1" }))),
    ).toBe("/accounts/u1?ok=reactivated");
  });

  it("закупочная цена и отвязка Telegram — тоже", async () => {
    findUnique.mockResolvedValueOnce({ id: "u1", role: "MANAGER", canSeePurchasePrice: false });
    expect(
      await redirectOf(
        setCanSeePurchasePrice(fd({ userId: "u1", value: ["true", "false"], back: "/accounts/u1" })),
      ),
    ).toBe("/accounts/u1?ok=purchase_price");
    findUnique.mockResolvedValueOnce({ id: "u1", role: "WAREHOUSE", telegramId: "42" });
    expect(
      await redirectOf(unlinkTelegram(fd({ userId: "u1", back: "/accounts/u1" }))),
    ).toBe("/accounts/u1?ok=telegram");
  });
});

describe("back — только своя карточка (без open redirect)", () => {
  it("без back — список, как раньше", async () => {
    expect(await redirectOf(deleteAccount(fd({ userId: "u1" })))).toBe("/accounts?error=confirm");
  });

  it("чужой сайт / другой сотрудник / другой раздел → список", async () => {
    for (const back of ["https://evil.example/x", "/accounts/u2", "/istoriya", "//evil.example"]) {
      expect(await redirectOf(deleteAccount(fd({ userId: "u1", back })))).toBe(
        "/accounts?error=confirm",
      );
    }
  });

  it("/fotozapros у отвязки Telegram работает по-прежнему", async () => {
    findUnique.mockResolvedValueOnce({ id: "u1", role: "WAREHOUSE", telegramId: "42" });
    expect(
      await redirectOf(unlinkTelegram(fd({ userId: "u1", next: "/fotozapros", back: "/accounts/u1" }))),
    ).toBe("/fotozapros?tgUnlink=ok");
  });
});
