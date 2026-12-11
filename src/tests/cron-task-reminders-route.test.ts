// Тендер ТЗ T-11 — /api/cron/task-reminders: без CRON_SECRET — 401 и база не
// трогается; с секретом — открытые задачи без напоминания уходят исполнителю.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  sendMessage: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: { managerTask: { findMany: (...a: unknown[]) => M.findMany(...a), updateMany: (...a: unknown[]) => M.updateMany(...a) } },
}));
vi.mock("@/lib/telegram", () => ({ sendMessage: (...a: unknown[]) => M.sendMessage(...a) }));

import { GET } from "@/app/api/cron/task-reminders/route";

const SECRET = "s3cr3t-tasks";
const req = (auth = true) =>
  new Request("https://onyx.test/api/cron/task-reminders", {
    headers: auth ? { authorization: `Bearer ${SECRET}` } : {},
  });

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  process.env.APP_BASE_URL = "https://onyx.test";
  M.findMany.mockReset();
  M.updateMany.mockReset();
  M.sendMessage.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("cron/task-reminders", () => {
  it("без секрета — 401, ни запроса, ни сообщения", async () => {
    const res = await GET(req(false));
    expect(res.status).toBe(401);
    expect(M.findMany).not.toHaveBeenCalled();
    expect(M.sendMessage).not.toHaveBeenCalled();
  });

  it("с секретом: выборка открытых без напоминания, CAS, отправка", async () => {
    M.findMany.mockResolvedValue([
      {
        id: "t1",
        title: "Позвонить",
        dueAt: new Date(Date.now() + 60_000),
        client: null,
        assignee: { id: "m1", name: "M", telegramId: "777", isActive: true, locale: "ru" },
      },
    ]);
    M.updateMany.mockResolvedValue({ count: 1 });
    M.sendMessage.mockResolvedValue({ ok: true, messageId: 1 });
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, due: 1, sent: 1 });
    const where = M.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ doneAt: null, remindedAt: null });
    expect(M.updateMany.mock.calls[0][0].where).toEqual({ id: "t1", remindedAt: null, doneAt: null });
    expect(M.sendMessage.mock.calls[0][0]).toBe("777");
    expect(M.sendMessage.mock.calls[0][1]).toContain("https://onyx.test/zadachi/t1");
  });
});
