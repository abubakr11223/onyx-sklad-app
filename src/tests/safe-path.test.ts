// QA 2026-12 — open-redirect через /login?next=/%5Cevil для ВОШЕДШЕГО пользователя.
// Страница входа проверяла только «//», а «/\evil» пропускала: браузер
// нормализует «\» в «/» и уходит на внешний хост. Теперь одна общая функция
// safeLocalPath — и страница, и серверное действие входа используют её.
import { describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({ me: null as null | { id: string } }));

vi.mock("@/lib/session", () => ({
  getRealSessionUser: async () => M.me,
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

import { safeLocalPath } from "@/lib/safe-path";
import LoginPage from "@/app/login/page";

const REJECTED: [string, unknown][] = [
  ["пусто", ""],
  ["не строка", undefined],
  ["не строка (File/число)", 42],
  ["абсолютный http", "http://evil.example/x"],
  ["абсолютный https", "https://evil.example"],
  ["javascript:", "javascript:alert(1)"],
  ["относительный без /", "evil.example/x"],
  ["протокол-относительный //", "//evil.example/x"],
  ["///", "///evil.example"],
  ["/\\ (обратный слэш вторым)", "/\\evil.example/x"],
  ["/\\\\", "/\\\\evil.example"],
  ["\\\\ в начале", "\\\\evil.example"],
  ["обратный слэш дальше в пути", "/poisk\\..\\x"],
  ["пробелы вокруг //", "  //evil.example"],
  ["таб между слэшами", "/\t/evil.example"],
  ["перевод строки между слэшами", "/\n/evil.example"],
  ["CR", "/\r/evil.example"],
  ["NUL", "/\u0000/evil.example"],
  ["DEL", "/\u007f/evil.example"],
  ["%5C закодированный обратный слэш", "/%5Cevil.example/x"],
  ["%5c строчными", "/%5cevil.example/x"],
  ["%5C%5C", "/%5C%5Cevil.example"],
  ["%2F закодированный слэш", "/%2Fevil.example"],
  ["%09 таб", "/%09/evil.example"],
  ["%0A перевод строки", "/%0A/evil.example"],
  ["битая percent-кодировка", "/poisk%E0%A4%A"],
];

const ALLOWED: string[] = [
  "/",
  "/poisk",
  "/poisk?q=%D0%BC%D1%80%D0%B0%D0%BC%D0%BE%D1%80&page=2",
  "/kamen/abc-123#photo",
  "/priemka?list=1&batch=b1",
  "/a/b/c",
];

describe("safeLocalPath — таблица payload'ов", () => {
  it.each(REJECTED)("отклоняет: %s", (_label, raw) => {
    expect(safeLocalPath(raw)).toBe("/");
    expect(safeLocalPath(raw, "/poisk")).toBe("/poisk");
  });

  it.each(ALLOWED)("пропускает локальный путь %s", (raw) => {
    expect(safeLocalPath(raw)).toBe(raw);
  });

  it("обрезает пробелы по краям у безопасного пути", () => {
    expect(safeLocalPath("  /poisk  ")).toBe("/poisk");
  });
});

describe("/login — вошедший пользователь не уходит на внешний хост", () => {
  async function redirectOf(next: string): Promise<string> {
    M.me = { id: "u1" };
    try {
      await LoginPage({ searchParams: Promise.resolve({ next }) });
    } catch (e) {
      return (e as { url: string }).url;
    }
    throw new Error("ожидался redirect");
  }

  it.each([
    "/\\evil-audit.invalid/x",
    "/\\\\evil-audit.invalid/x",
    "//evil-audit.invalid/x",
    "https://evil-audit.invalid/x",
    "/%5Cevil-audit.invalid/x",
  ])("next=%s → /", async (next) => {
    expect(await redirectOf(next)).toBe("/");
  });

  it("локальный next сохраняется", async () => {
    expect(await redirectOf("/priemka?list=1")).toBe("/priemka?list=1");
  });
});
