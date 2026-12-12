// OWN-03 XAVFSIZLIK: /accounts action'lari + sahifasi FAQAT haqiqiy OWNER sessiyasi
// bilan ochiladi. `onyx_demo_role=OWNER` demo-shim'i endi bu yerga O'TA OLMAYDI.
//
// Mock: next/headers (cookies), @/lib/db, next/navigation (redirect throw),
// next/cache (revalidatePath noop). AUTH_COOKIE_SECRET real crypto uchun o'rnatiladi.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ── cookie store mock ──
const cookieGet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
}));

// ── db mock ──
const findFirst = vi.fn(); // getRealSessionUser
const findUnique = vi.fn(); // action target lookup
const findMany = vi.fn(); // page: список аккаунтов (только после gate)
const userUpdate = vi.fn();
const userCreate = vi.fn();
const auditCreate = vi.fn();
const $transaction = vi.fn(async (fn: (tx: unknown) => unknown) =>
  fn({
    user: { update: userUpdate, create: userCreate },
    auditLog: { create: auditCreate },
  }),
);
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findFirst: (...a: unknown[]) => findFirst(...a),
      findUnique: (...a: unknown[]) => findUnique(...a),
      findMany: (...a: unknown[]) => findMany(...a),
      update: (...a: unknown[]) => userUpdate(...a),
      create: (...a: unknown[]) => userCreate(...a),
    },
    // Onboarding — страница грузит PENDING-заявки Telegram; в этом тесте их нет.
    telegramAccessRequest: { findMany: async () => [] },
    $transaction: (fn: (tx: unknown) => unknown) => $transaction(fn),
  },
}));

// ── redirect: throw so we can assert the destination and prove mutation stopped ──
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
// R6 login-gate `onyx_demo_role` DEMO-shim'ini butunlay olib tashladi (session.ts'da
// endi bunday eksport yo'q). Bu test o'sha cookie'ni QO'LDA qo'yган anonim tashrifchi
// HAM kira olmasligini isbotlaydi — shuning uchun eski cookie nomini literal sifatida
// saqlaymiz (mavjud bo'lmagan import o'rniga).
const DEMO_ROLE_COOKIE = "onyx_demo_role";
import {
  createAccount,
  deleteAccount,
  changeRole,
  resetPassword,
  setCanSeePurchasePrice,
  setCanWriteOff,
} from "@/app/accounts/actions";
import AccountsPage from "@/app/accounts/page";

const OLD_ENV = { ...process.env };

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

/** cookie store: only the given map is visible; anything else → undefined. */
function cookieStore(map: Record<string, string>) {
  cookieGet.mockImplementation((name: string) =>
    name in map ? { value: map[name] } : undefined,
  );
}

beforeEach(() => {
  process.env.AUTH_COOKIE_SECRET = "test-secret-for-vitest-please-ignore";
  cookieGet.mockReset();
  findFirst.mockReset();
  findUnique.mockReset();
  findMany.mockReset();
  userUpdate.mockReset();
  userCreate.mockReset();
  auditCreate.mockReset();
  $transaction.mockClear();
});

afterEach(() => {
  process.env = { ...OLD_ENV };
});

// ────────────────────────── (a) DENY: demo=OWNER, sessiya YO'Q ──────────────────────────
describe("actions DENY — demo-role=OWNER bo'lsa ham, haqiqiy sessiya yo'q", () => {
  beforeEach(() => {
    // Anonim tashrifchi onyx_demo_role=OWNER qo'ygan, LEKIN onyx_session yo'q.
    cookieStore({ [DEMO_ROLE_COOKIE]: "OWNER" });
  });

  it("resetPassword → denied, hech qanday yozuv yo'q, demo DB'ga umuman qaralmaydi", async () => {
    await expect(
      resetPassword(fd({ userId: "target-id", password: "password1" })),
    ).rejects.toThrow(/error=denied/);
    // getRealSessionUser sessiya cookie'siz DB'ga bormaydi → demo-shim yo'q.
    expect(findFirst).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
    expect($transaction).not.toHaveBeenCalled();
  });

  it("createAccount → denied, user yaratilmaydi", async () => {
    await expect(
      createAccount(
        fd({ name: "X", email: "x@y.com", password: "password1", role: "MANAGER" }),
      ),
    ).rejects.toThrow(/error=denied/);
    expect(userCreate).not.toHaveBeenCalled();
    expect($transaction).not.toHaveBeenCalled();
  });

  it("deleteAccount → denied, deaktivatsiya yo'q", async () => {
    await expect(
      deleteAccount(fd({ userId: "target-id" })),
    ).rejects.toThrow(/error=denied/);
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("changeRole → denied, rol o'zgармайди", async () => {
    await expect(
      changeRole(fd({ userId: "target-id", role: "WAREHOUSE" })),
    ).rejects.toThrow(/error=denied/);
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("setCanSeePurchasePrice → denied (sessiya yo'q), yozuv yo'q", async () => {
    await expect(
      setCanSeePurchasePrice(fd({ userId: "target-id", value: "true" })),
    ).rejects.toThrow(/error=denied/);
    expect(findUnique).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
    expect($transaction).not.toHaveBeenCalled();
  });
});

// ── DENY: haqiqiy sessiya bor, ammo rol OWNER emas (MANAGER token) ──
describe("actions DENY — haqiqiy sessiya bor, lekin rol ≠ OWNER", () => {
  it("MANAGER sessiya → resetPassword denied", async () => {
    const token = await signSessionToken("manager-id", 0);
    cookieStore({ [SESSION_COOKIE]: token });
    // getRealSessionUser DB'dan MANAGER'ni yuklaydi.
    findFirst.mockResolvedValueOnce({
      id: "manager-id",
      name: "Manager",
      role: "MANAGER",
      tokenVersion: 0,
    });
    await expect(
      resetPassword(fd({ userId: "target-id", password: "password1" })),
    ).rejects.toThrow(/error=denied/);
    expect(findUnique).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("MANAGER sessiya → setCanSeePurchasePrice denied, bayroq o'zgarmaydi", async () => {
    const token = await signSessionToken("manager-id", 0);
    cookieStore({ [SESSION_COOKIE]: token });
    findFirst.mockResolvedValueOnce({
      id: "manager-id",
      name: "Manager",
      role: "MANAGER",
      tokenVersion: 0,
    });
    await expect(
      setCanSeePurchasePrice(fd({ userId: "target-id", value: "true" })),
    ).rejects.toThrow(/error=denied/);
    expect(findUnique).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it("MANAGER sessiya → setCanWriteOff denied (o'ziga ruxsat bera olmaydi)", async () => {
    const token = await signSessionToken("manager-id", 0);
    cookieStore({ [SESSION_COOKIE]: token });
    findFirst.mockResolvedValueOnce({ id: "manager-id", name: "Manager", role: "MANAGER", tokenVersion: 0 });
    await expect(
      setCanWriteOff(fd({ userId: "manager-id", value: "true" })),
    ).rejects.toThrow(/error=denied/);
    expect(userUpdate).not.toHaveBeenCalled();
  });
});

// ────────────────────────── (b) ALLOW: haqiqiy OWNER sessiyasi ──────────────────────────
describe("actions ALLOW — haqiqiy OWNER sessiyasi", () => {
  beforeEach(async () => {
    const token = await signSessionToken("owner-id", 0);
    cookieStore({ [SESSION_COOKIE]: token });
    // getRealSessionUser → OWNER (birinchi findFirst chaqiruvi).
    findFirst.mockResolvedValue({
      id: "owner-id",
      name: "Owner",
      role: "OWNER",
      tokenVersion: 0,
    });
  });

  it("resetPassword → MANAGER nishonga parol yangilanadi (ok=password)", async () => {
    findUnique.mockResolvedValueOnce({ id: "target-id", role: "MANAGER" });
    await expect(
      resetPassword(fd({ userId: "target-id", password: "password1" })),
    ).rejects.toThrow(/ok=password/);
    expect(userUpdate).toHaveBeenCalledTimes(1);
    // audit actorId — haqiqiy owner id'si (demo emas).
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "owner-id" }),
      }),
    );
  });

  it("changeRole → MANAGER→WAREHOUSE bajariladi (ok=role)", async () => {
    findUnique.mockResolvedValueOnce({ id: "target-id", role: "MANAGER" });
    await expect(
      changeRole(fd({ userId: "target-id", role: "WAREHOUSE" })),
    ).rejects.toThrow(/ok=role/);
    expect(userUpdate).toHaveBeenCalledTimes(1);
  });

  it("setCanSeePurchasePrice → MANAGER bayroq true saqlanadi + audit", async () => {
    findUnique.mockResolvedValueOnce({
      id: "target-id",
      role: "MANAGER",
      canSeePurchasePrice: false,
    });
    await expect(
      setCanSeePurchasePrice(fd({ userId: "target-id", value: "true" })),
    ).rejects.toThrow(/ok=purchase_price/);

    expect(userUpdate).toHaveBeenCalledTimes(1);
    const upd = userUpdate.mock.calls[0][0];
    expect(upd.where).toEqual({ id: "target-id" });
    expect(upd.data).toEqual({ canSeePurchasePrice: true });

    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "owner-id",
          action: "STATUS_CHANGE",
          entityType: "User",
          entityId: "target-id",
          payload: expect.objectContaining({
            kind: "account.can_see_purchase_price",
            from: false,
            to: true,
          }),
        }),
      }),
    );
  });

  it("setCanSeePurchasePrice → false ga o'chirish saqlanadi", async () => {
    findUnique.mockResolvedValueOnce({
      id: "target-id",
      role: "MANAGER",
      canSeePurchasePrice: true,
    });
    await expect(
      setCanSeePurchasePrice(fd({ userId: "target-id", value: "false" })),
    ).rejects.toThrow(/ok=purchase_price/);
    expect(userUpdate.mock.calls[0][0].data).toEqual({
      canSeePurchasePrice: false,
    });
  });

  it("setCanSeePurchasePrice → OWNER nishonga rad (owner_protected)", async () => {
    findUnique.mockResolvedValueOnce({
      id: "other-owner",
      role: "OWNER",
      canSeePurchasePrice: true,
    });
    await expect(
      setCanSeePurchasePrice(fd({ userId: "other-owner", value: "false" })),
    ).rejects.toThrow(/error=owner_protected/);
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("setCanWriteOff → WAREHOUSE bayroq true saqlanadi + audit", async () => {
    findUnique.mockResolvedValueOnce({ id: "target-id", role: "WAREHOUSE", canWriteOff: false });
    await expect(
      setCanWriteOff(fd({ userId: "target-id", value: "true" })),
    ).rejects.toThrow(/ok=write_off/);
    expect(userUpdate.mock.calls[0][0].data).toEqual({ canWriteOff: true });
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "owner-id",
          entityId: "target-id",
          payload: expect.objectContaining({ kind: "account.can_write_off", from: false, to: true }),
        }),
      }),
    );
  });

  it("setCanWriteOff → OWNER va PARTNER nishonga rad", async () => {
    findUnique.mockResolvedValueOnce({ id: "o2", role: "OWNER", canWriteOff: false });
    await expect(setCanWriteOff(fd({ userId: "o2", value: "true" }))).rejects.toThrow(
      /error=owner_protected/,
    );
    findUnique.mockResolvedValueOnce({ id: "p1", role: "PARTNER", canWriteOff: false });
    await expect(setCanWriteOff(fd({ userId: "p1", value: "true" }))).rejects.toThrow(/error=flag/);
    expect(userUpdate).not.toHaveBeenCalled();
  });
});

// ────────────────────────── AccountsPage gate (sahifa darajasi) ──────────────────────────
// Ro'yxat so'rovi (findMany) FAQAT gate o'tgach yuritiladi. Demak findMany chaqirilmasa —
// sahifa <NoAccess/> qaytargan (ro'yxat qurilmagan).
describe("AccountsPage — sahifa gate'i", () => {
  const searchParams = Promise.resolve({});

  it("demo-role=OWNER, sessiya yo'q → ro'yxat qurilmaydi (NoAccess)", async () => {
    cookieStore({ [DEMO_ROLE_COOKIE]: "OWNER" });
    await AccountsPage({ searchParams });
    expect(findFirst).not.toHaveBeenCalled(); // demo-shim'ga umuman qaralmaydi
    expect(findMany).not.toHaveBeenCalled(); // ro'yxat qurilmadi
  });

  it("MANAGER sessiyasi → ro'yxat qurilmaydi (NoAccess)", async () => {
    const token = await signSessionToken("manager-id", 0);
    cookieStore({ [SESSION_COOKIE]: token });
    findFirst.mockResolvedValueOnce({ id: "manager-id", name: "M", role: "MANAGER", tokenVersion: 0 });
    await AccountsPage({ searchParams });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("haqiqiy OWNER sessiyasi → ro'yxat quriladi (findMany chaqiriladi)", async () => {
    const token = await signSessionToken("owner-id", 0);
    cookieStore({ [SESSION_COOKIE]: token });
    findFirst.mockResolvedValueOnce({ id: "owner-id", name: "Owner", role: "OWNER", tokenVersion: 0 });
    findMany.mockResolvedValueOnce([]);
    await AccountsPage({ searchParams });
    expect(findMany).toHaveBeenCalledTimes(1);
  });
});

// ────────────────────────── ТЗ №7 #9 — «log out everywhere» ──────────────────────────
// Аудит: session-cookie теперь несёт tokenVersion; session.ts (getRealSessionUser/
// getCurrentUser) сверяет его с DB.tokenVersion — mismatch → null (revoked).
// Пароль-reset должен инкрементить DB.tokenVersion, чтобы ранее выпущенные cookie'и
// перестали работать (в т.ч. у того же пользователя на других устройствах).

describe("ТЗ №7 #9 — session revocation через tokenVersion", () => {
  it("cookie.tokenVersion старее DB.tokenVersion → sahifa/action rad etadi (revoked)", async () => {
    // 1) старая cookie с tokenVersion=0.
    const staleCookie = await signSessionToken("owner-id", 0);
    cookieStore({ [SESSION_COOKIE]: staleCookie });
    // 2) DB отдаёт того же owner, но tokenVersion=1 (после смены пароля).
    findFirst.mockResolvedValueOnce({
      id: "owner-id",
      name: "Owner",
      role: "OWNER",
      tokenVersion: 1,
    });
    // Action должен упереться в gate (session.ts вернёт null → requireOwner → error=denied).
    await expect(
      resetPassword(fd({ userId: "target-id", password: "password1" })),
    ).rejects.toThrow(/error=denied/);
    // Целевой пользователь даже не читался.
    expect(findUnique).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("resetPassword инкрементит tokenVersion в UPDATE data (log out everywhere)", async () => {
    // OWNER-сессия свежая (сходится).
    const token = await signSessionToken("owner-id", 0);
    cookieStore({ [SESSION_COOKIE]: token });
    findFirst.mockResolvedValue({
      id: "owner-id",
      name: "Owner",
      role: "OWNER",
      tokenVersion: 0,
    });
    findUnique.mockResolvedValueOnce({ id: "target-id", role: "MANAGER" });

    await expect(
      resetPassword(fd({ userId: "target-id", password: "password1" })),
    ).rejects.toThrow(/ok=password/);

    // UPDATE data — И passwordHash, И tokenVersion:{increment:1}.
    expect(userUpdate).toHaveBeenCalledTimes(1);
    const upd = userUpdate.mock.calls[0][0];
    expect(upd.where).toEqual({ id: "target-id" });
    expect(upd.data.passwordHash).toBeTruthy();
    expect(upd.data.tokenVersion).toEqual({ increment: 1 });
  });

  it("МИГРАЦИЯ: legacy v1 cookie (3 qism) → action rad etadi (foydalanuvchi qайта kirishi shart)", async () => {
    // Старый формат: session.<userId>.<sig>
    cookieStore({ [SESSION_COOKIE]: "session.owner-id.deadbeef" });
    // findFirst даже не должен успеть — verifySessionToken отдаст legacy до DB.
    await expect(
      resetPassword(fd({ userId: "target-id", password: "password1" })),
    ).rejects.toThrow(/error=denied/);
    expect(findFirst).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
  });
});
