// Путь «переключатель панели → бот»: складчик переключил панель на UZ
// (setLocale сохраняет User.locale) — следующее фото-задание в Telegram
// приходит ему по-узбекски. Реальных БД и Telegram нет: таблица User — в
// памяти, setLocale пишет в неё через мок @/lib/db, рассылка читает из неё же.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; role: string; isActive: boolean; telegramId: string | null; name: string; phone: string; locale: "ru" | "uz" };
const users: Row[] = [];

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      update: async (a: { where: { id: string }; data: Partial<Row> }) => {
        const u = users.find((x) => x.id === a.where.id)!;
        Object.assign(u, a.data);
        return u;
      },
    },
  },
}));
const getRealSessionUser = vi.fn();
vi.mock("@/lib/session", () => ({ getRealSessionUser: () => getRealSessionUser() }));

import { setLocale } from "@/lib/i18n/actions";
import { createAndDispatchPhotoRequest, type PhotoRequestDeps } from "@/lib/photo-requests";

/** db.user.findMany для рассылки — та же таблица в памяти, с выбранными полями. */
function pick(row: Row, select: Record<string, boolean>) {
  return Object.fromEntries(Object.keys(select).map((k) => [k, row[k as keyof Row]]));
}

function deps(send: ReturnType<typeof vi.fn>): PhotoRequestDeps {
  return {
    db: {
      batch: {
        findUnique: async () => ({
          id: "b1",
          stoneType: { name: "Onyx Classic" },
          locations: [{ id: "l1", block: "A1", landmark: "2" }],
        }),
      },
      photoRequest: { create: async () => ({ id: "pr1" }) },
      user: {
        findMany: async (a: { select: Record<string, boolean> }) =>
          users
            .filter((u) => (u.role === "WAREHOUSE" || u.role === "WAREHOUSE_LEAD") && u.isActive && u.telegramId)
            .map((u) => pick(u, a.select)),
      },
      photoDispatch: { upsert: async () => ({}) },
      auditLog: { create: async () => ({}) },
    },
    sendMessage: send,
  } as unknown as PhotoRequestDeps;
}

beforeEach(() => {
  users.length = 0;
  users.push({
    id: "w1",
    role: "WAREHOUSE",
    isActive: true,
    telegramId: "111",
    name: "Ali",
    phone: "+998901111111",
    locale: "ru",
  });
  getRealSessionUser.mockReset();
});

describe("панель UZ → фото-задание в боте по-узбекски", () => {
  it("до переключения — по-русски, после «UZ» в панели — по-узбекски", async () => {
    const send = vi.fn(async () => ({ ok: true as const, messageId: 1 }));
    await createAndDispatchPhotoRequest({ managerId: "m1", batchId: "b1", batchLocationId: "l1" }, deps(send));
    expect(send.mock.calls[0]).toEqual([
      "111",
      "📷 Задача: сфотографируйте камень Onyx Classic. Блок A1 · ориентир 2.\n" +
        "Отправьте фото ответом (reply) на это сообщение.",
    ]);

    // Складчик вошёл в панель и нажал «UZ».
    getRealSessionUser.mockResolvedValue({ id: "w1", name: "Ali", role: "WAREHOUSE" });
    const fd = new FormData();
    fd.set("locale", "uz");
    fd.set("back", "/");
    await expect(setLocale(fd)).rejects.toThrow("REDIRECT:/");
    expect(users[0].locale).toBe("uz");

    send.mockClear();
    await createAndDispatchPhotoRequest({ managerId: "m1", batchId: "b1", batchLocationId: "l1" }, deps(send));
    const [chat, text] = send.mock.calls[0] as unknown as [string, string];
    expect(chat).toBe("111");
    expect(text).toBe(
      "📷 Topshiriq: Onyx Classic toshini suratga oling. Blok A1 · mo‘ljal 2.\n" +
        "Fotoni shu xabarga javob (reply) qilib yuboring.",
    );
    expect(/[Ѐ-ӿ]/.test(text)).toBe(false);
  });
});
