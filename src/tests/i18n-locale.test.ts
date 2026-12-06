// Язык интерфейса (docs/i18n.md): чистые помощники, getLocale (порядок
// cookie → User.locale → ru), переключатель setLocale (белый список back,
// сохранение в профиль) и вход (cookie языка из User.locale).
import { beforeEach, describe, expect, it, vi } from "vitest";

// ── моки окружения Next / БД / сессии ──
let cookieJar = new Map<string, string>();
const cookieSet = vi.fn((name: string, value: string, opts?: unknown) => {
  void opts;
  cookieJar.set(name, value);
});
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
    set: (name: string, value: string, opts?: unknown) => cookieSet(name, value, opts),
    delete: vi.fn(),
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

const userFindFirst = vi.fn();
const userUpdate = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findFirst: (...a: unknown[]) => userFindFirst(...a),
      update: (...a: unknown[]) => userUpdate(...a),
    },
    loginAttempt: {
      findUnique: async () => null,
      upsert: async () => ({}),
      deleteMany: async () => ({ count: 0 }),
    },
  },
}));

const verifyUserPassword = vi.fn();
vi.mock("@/lib/password", () => ({
  verifyUserPassword: (...a: unknown[]) => verifyUserPassword(...a),
}));

const getRealSessionUser = vi.fn();
vi.mock("@/lib/session", () => ({
  getRealSessionUser: () => getRealSessionUser(),
}));

import {
  LOCALE_COOKIE,
  countLoc,
  isLocale,
  localeFromCookie,
  numberLocale,
  safeLocaleBack,
  userLocale,
} from "@/lib/i18n/locale";
import { getLocale } from "@/lib/i18n/server";
import { setLocale } from "@/lib/i18n/actions";
import { loginWithPassword } from "@/app/login/actions";
import { SESSION_COOKIE, signSessionToken } from "@/lib/auth";
import {
  PUBLIC_LOCALE_COOKIE,
  isPublicLocale,
  resolvePublicLocale,
} from "@/lib/public-i18n";

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof RedirectError) return e.url;
    throw e;
  }
  throw new Error("ожидался redirect");
}

beforeEach(() => {
  process.env.AUTH_COOKIE_SECRET = "test-secret-for-vitest-please-ignore";
  cookieJar = new Map();
  cookieSet.mockClear();
  userFindFirst.mockReset();
  userUpdate.mockReset();
  userUpdate.mockResolvedValue({});
  verifyUserPassword.mockReset();
  getRealSessionUser.mockReset();
  getRealSessionUser.mockResolvedValue(null);
});

describe("locale.ts — чистые помощники", () => {
  it("isLocale / localeFromCookie: только ru и uz, иначе ru", () => {
    expect(isLocale("uz")).toBe(true);
    expect(isLocale("en")).toBe(false);
    expect(localeFromCookie("uz")).toBe("uz");
    expect(localeFromCookie("UZ")).toBe("ru");
    expect(localeFromCookie(undefined)).toBe("ru");
  });

  it("userLocale: поле профиля, пусто/мусор → ru", () => {
    expect(userLocale({ locale: "uz" })).toBe("uz");
    expect(userLocale({ locale: null })).toBe("ru");
    expect(userLocale({})).toBe("ru");
    expect(userLocale(null)).toBe("ru");
  });

  it("countLoc: русский склоняет, узбекский — нет", () => {
    const forms = ["плита", "плиты", "плит"] as const;
    expect(countLoc("ru", 1, forms, "plita")).toBe("1 плита");
    expect(countLoc("ru", 3, forms, "plita")).toBe("3 плиты");
    expect(countLoc("ru", 11, forms, "plita")).toBe("11 плит");
    expect(countLoc("uz", 3, forms, "plita")).toBe("3 plita");
    expect(countLoc("uz", 1, forms, "plita")).toBe("1 plita");
  });

  it("числа — ru-RU для обоих языков", () => {
    expect(numberLocale("ru")).toBe("ru-RU");
    expect(numberLocale("uz")).toBe("ru-RU");
  });

  it("safeLocaleBack: локальные пути проходят", () => {
    expect(safeLocaleBack("/")).toBe("/");
    expect(safeLocaleBack("/otgruzki")).toBe("/otgruzki");
    expect(safeLocaleBack("/kamen/ck123abc")).toBe("/kamen/ck123abc");
    expect(safeLocaleBack("/otgruzki?tab=done&q=ONX-7K3QD")).toBe("/otgruzki?tab=done&q=ONX-7K3QD");
    expect(safeLocaleBack("/login?next=%2Fpoisk")).toBe("/login?next=%2Fpoisk");
  });

  it("safeLocaleBack: внешние и странные адреса → /", () => {
    for (const bad of [
      "https://evil.com",
      "//evil.com",
      "/\\evil.com",
      "///evil.com",
      "evil.com",
      "javascript:alert(1)",
      "/poisk?q=<script>",
      "/a b",
      "/путь",
      "",
      null,
      undefined,
    ]) {
      expect(safeLocaleBack(bad)).toBe("/");
    }
  });

  it("public-i18n: та же cookie и те же правила языка", () => {
    expect(PUBLIC_LOCALE_COOKIE).toBe(LOCALE_COOKIE);
    expect(LOCALE_COOKIE).toBe("onyx_lang");
    expect(isPublicLocale("uz")).toBe(true);
    expect(resolvePublicLocale({ cookie: null, acceptLanguage: "uz-UZ" })).toBe("uz");
  });
});

describe("getLocale — cookie → User.locale → ru", () => {
  it("ничего нет → ru (без похода в БД)", async () => {
    expect(await getLocale()).toBe("ru");
    expect(userFindFirst).not.toHaveBeenCalled();
  });

  it("cookie сильнее профиля", async () => {
    cookieJar.set(LOCALE_COOKIE, "uz");
    cookieJar.set(SESSION_COOKIE, "whatever");
    userFindFirst.mockResolvedValue({ locale: "ru", tokenVersion: 0 });
    expect(await getLocale()).toBe("uz");
    expect(userFindFirst).not.toHaveBeenCalled();
  });

  it("мусор в cookie → язык из профиля по реальной сессии", async () => {
    const token = await signSessionToken("u1", 3);
    cookieJar.set(LOCALE_COOKIE, "en");
    cookieJar.set(SESSION_COOKIE, token!);
    userFindFirst.mockResolvedValue({ locale: "uz", tokenVersion: 3 });
    expect(await getLocale()).toBe("uz");
  });

  it("устаревшая сессия (tokenVersion) → профиль не читается, ru", async () => {
    const token = await signSessionToken("u2", 1);
    cookieJar.set(SESSION_COOKIE, token!);
    userFindFirst.mockResolvedValue({ locale: "uz", tokenVersion: 2 });
    expect(await getLocale()).toBe("ru");
  });

  it("поддельная сессия → ru", async () => {
    cookieJar.set(SESSION_COOKIE, "forged.token");
    userFindFirst.mockResolvedValue({ locale: "uz", tokenVersion: 0 });
    expect(await getLocale()).toBe("ru");
  });

  it("сбой БД → ru, страница не падает", async () => {
    const token = await signSessionToken("u3", 0);
    cookieJar.set(SESSION_COOKIE, token!);
    userFindFirst.mockRejectedValue(new Error("db down"));
    expect(await getLocale()).toBe("ru");
  });
});

describe("setLocale — переключатель", () => {
  it("ставит cookie на год и возвращает на ту же страницу", async () => {
    const url = await redirectOf(setLocale(fd({ locale: "uz", back: "/otgruzki?tab=done" })));
    expect(url).toBe("/otgruzki?tab=done");
    expect(cookieJar.get(LOCALE_COOKIE)).toBe("uz");
    expect(cookieSet).toHaveBeenCalledWith(
      LOCALE_COOKIE,
      "uz",
      expect.objectContaining({ path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" }),
    );
  });

  it("вошедший сотрудник — язык сохраняется в профиль", async () => {
    getRealSessionUser.mockResolvedValue({ id: "u7", name: "Ali", role: "MANAGER" });
    await redirectOf(setLocale(fd({ locale: "uz", back: "/" })));
    expect(userUpdate).toHaveBeenCalledWith({ where: { id: "u7" }, data: { locale: "uz" } });
  });

  it("без входа (/login) — только cookie, профиль не трогаем", async () => {
    await redirectOf(setLocale(fd({ locale: "uz", back: "/login" })));
    expect(cookieJar.get(LOCALE_COOKIE)).toBe("uz");
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("сбой сохранения профиля — cookie всё равно сменён, redirect есть", async () => {
    getRealSessionUser.mockResolvedValue({ id: "u8", name: "B", role: "OWNER" });
    userUpdate.mockRejectedValue(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const url = await redirectOf(setLocale(fd({ locale: "ru", back: "/svodka" })));
    err.mockRestore();
    expect(url).toBe("/svodka");
    expect(cookieJar.get(LOCALE_COOKIE)).toBe("ru");
  });

  it("неизвестный язык — ничего не меняем", async () => {
    getRealSessionUser.mockResolvedValue({ id: "u9", name: "C", role: "OWNER" });
    await redirectOf(setLocale(fd({ locale: "en", back: "/" })));
    expect(cookieSet).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("back с внешним адресом → на главную (нет open-redirect)", async () => {
    expect(await redirectOf(setLocale(fd({ locale: "uz", back: "https://evil.com" })))).toBe("/");
    expect(await redirectOf(setLocale(fd({ locale: "uz", back: "//evil.com/x" })))).toBe("/");
    expect(await redirectOf(setLocale(fd({ locale: "uz" })))).toBe("/");
  });
});

describe("вход — cookie языка из профиля", () => {
  it("User.locale = uz → после входа cookie onyx_lang=uz", async () => {
    userFindFirst.mockResolvedValue({ id: "u1", passwordHash: "h", tokenVersion: 0, locale: "uz" });
    verifyUserPassword.mockResolvedValue(true);
    const url = await redirectOf(
      loginWithPassword(fd({ email: "a@b.uz", password: "ok", next: "/otgruzki" })),
    );
    expect(url).toBe("/otgruzki");
    expect(cookieJar.get(SESSION_COOKIE)).toBeTruthy();
    expect(cookieJar.get(LOCALE_COOKIE)).toBe("uz");
  });

  it("User.locale = ru → cookie ru (перебивает чужой выбор на общем устройстве)", async () => {
    cookieJar.set(LOCALE_COOKIE, "uz");
    userFindFirst.mockResolvedValue({ id: "u2", passwordHash: "h", tokenVersion: 0, locale: "ru" });
    verifyUserPassword.mockResolvedValue(true);
    await redirectOf(loginWithPassword(fd({ email: "a@b.uz", password: "ok", next: "/" })));
    expect(cookieJar.get(LOCALE_COOKIE)).toBe("ru");
  });

  it("неверный пароль — cookie языка не ставится", async () => {
    userFindFirst.mockResolvedValue({ id: "u3", passwordHash: "h", tokenVersion: 0, locale: "uz" });
    verifyUserPassword.mockResolvedValue(false);
    const url = await redirectOf(loginWithPassword(fd({ email: "a@b.uz", password: "x", next: "/" })));
    expect(url).toContain("error=login");
    expect(cookieJar.has(LOCALE_COOKIE)).toBe(false);
  });
});
