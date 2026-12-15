// Колокольчик и бейджи меню: разбор ответа, суммы по центрам, счётчики по
// правам роли (только count(), сбой — 0), API только для вошедших, действия
// «открыть» / «прочитать все» — только свои строки.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  EMPTY_SHELL_COUNTS,
  badgeText,
  hubBadge,
  parseShellCounts,
  sectionBadge,
} from "@/lib/shell-counts";
import { loadShellCounts } from "@/lib/nav-badges";
import { capabilitiesForUser } from "@/lib/permissions";

const S = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  db: null as unknown,
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: async () => S.user }));
vi.mock("@/lib/db", () => ({
  get db() {
    return S.db;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

afterEach(() => vi.restoreAllMocks());

describe("shell-counts", () => {
  it("разбор ответа: мусор → нули, только известные пункты и > 0", () => {
    expect(parseShellCounts(null)).toEqual(EMPTY_SHELL_COUNTS);
    expect(parseShellCounts("x")).toEqual(EMPTY_SHELL_COUNTS);
    expect(
      parseShellCounts({
        unread: 3.7,
        sections: { "/fotozapros": 2, "/otgruzki": 0, "/evil": 5, "/zayavki": "4", "/zadachi": -1 },
      }),
    ).toEqual({ unread: 3, sections: { "/fotozapros": 2 } });
  });

  it("бейдж: 99+ и суммы центра", () => {
    expect(badgeText(7)).toBe("7");
    expect(badgeText(120)).toBe("99+");
    const c = { unread: 0, sections: { "/otgruzki": 2, "/fotozapros": 1 } };
    expect(sectionBadge(c, "/otgruzki")).toBe(2);
    expect(sectionBadge(c, "/kamen")).toBe(0);
    expect(hubBadge(c, ["/otgruzki", "/fotozapros", "/kamen"])).toBe(3);
  });
});

function countDb(over: Partial<Record<"notification" | "photoRequest" | "shipment" | "lead" | "managerTask", () => Promise<number>>> = {}) {
  const mk = (n: number, k: keyof typeof over) => ({ count: vi.fn(over[k] ?? (async () => n)) });
  return {
    notification: mk(4, "notification"),
    photoRequest: mk(2, "photoRequest"),
    shipment: mk(3, "shipment"),
    lead: mk(5, "lead"),
    managerTask: mk(1, "managerTask"),
  };
}

describe("loadShellCounts — по правам роли", () => {
  it("кладовщик: фото и отгрузки; заявок и задач не видит (и не считает)", async () => {
    const db = countDb();
    const r = await loadShellCounts(db as unknown as PrismaClient, {
      caps: capabilitiesForUser({ role: "WAREHOUSE" }),
      actorId: "w1",
    });
    expect(r.unread).toBe(4);
    expect(r.sections["/zayavki"]).toBeUndefined();
    expect(r.sections["/zadachi"]).toBeUndefined();
    expect(db.lead.count).not.toHaveBeenCalled();
    expect(db.managerTask.count).not.toHaveBeenCalled();
    expect(db.notification.count).toHaveBeenCalledWith({ where: { userId: "w1", readAt: null } });
  });

  it("владелец: все четыре пункта; только count()", async () => {
    const db = countDb();
    const r = await loadShellCounts(db as unknown as PrismaClient, {
      caps: capabilitiesForUser({ role: "OWNER" }),
      actorId: "o1",
    });
    expect(r).toEqual({
      unread: 4,
      sections: { "/fotozapros": 2, "/otgruzki": 3, "/zayavki": 5, "/zadachi": 1 },
    });
  });

  it("сбой одного счётчика — 0, остальное на месте", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = countDb({ shipment: async () => Promise.reject(new Error("boom")) });
    const r = await loadShellCounts(db as unknown as PrismaClient, {
      caps: capabilitiesForUser({ role: "OWNER" }),
      actorId: "o1",
    });
    expect(r.sections["/otgruzki"]).toBeUndefined();
    expect(r.unread).toBe(4);
  });
});

describe("GET /api/uvedomleniya/count", () => {
  beforeEach(() => {
    S.user = null;
    S.db = countDb();
  });

  it("без входа — 401", async () => {
    const { GET } = await import("@/app/api/uvedomleniya/count/route");
    expect((await GET()).status).toBe(401);
  });

  it("вошедшему — его числа, без кеша", async () => {
    S.user = { id: "m1", role: "MANAGER" };
    const { GET } = await import("@/app/api/uvedomleniya/count/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const body = parseShellCounts(await res.json());
    expect(body.unread).toBe(4);
  });
});

describe("действия /uvedomleniya", () => {
  function notifDb(href: string | null, owner: string) {
    return {
      notification: {
        findFirst: vi.fn(async ({ where }: { where: { userId: string } }) =>
          where.userId === owner ? { href } : null,
        ),
        updateMany: vi.fn(async () => ({ count: 1 })),
        deleteMany: vi.fn(async () => ({ count: 0 })),
      },
    };
  }
  const fd = (id: string) => {
    const f = new FormData();
    f.set("id", id);
    return f;
  };

  it("открыть своё: отметить и перейти", async () => {
    S.user = { id: "u1", role: "MANAGER" };
    const db = notifDb("/otgruzki/s1", "u1");
    S.db = db;
    const { openNotificationAction } = await import("@/app/uvedomleniya/actions");
    await expect(openNotificationAction(fd("n1"))).rejects.toMatchObject({ url: "/otgruzki/s1" });
    expect(db.notification.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "n1", userId: "u1", readAt: null } }),
    );
  });

  it("чужое — не отмечается, остаёмся в списке", async () => {
    S.user = { id: "u2", role: "MANAGER" };
    const db = notifDb("/otgruzki/s1", "u1");
    S.db = db;
    const { openNotificationAction } = await import("@/app/uvedomleniya/actions");
    await expect(openNotificationAction(fd("n1"))).rejects.toMatchObject({ url: "/uvedomleniya" });
    expect(db.notification.updateMany).not.toHaveBeenCalled();
  });

  it("без входа — на вход", async () => {
    S.user = null;
    S.db = notifDb(null, "u1");
    const { openNotificationAction, markAllReadAction } = await import("@/app/uvedomleniya/actions");
    await expect(openNotificationAction(fd("n1"))).rejects.toMatchObject({ url: "/login" });
    await expect(markAllReadAction()).rejects.toMatchObject({ url: "/login" });
  });

  it("прочитать все — только свои", async () => {
    S.user = { id: "u1", role: "OWNER" };
    const db = notifDb(null, "u1");
    S.db = db;
    const { markAllReadAction } = await import("@/app/uvedomleniya/actions");
    await expect(markAllReadAction()).rejects.toMatchObject({ url: "/uvedomleniya" });
    expect(db.notification.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1", readAt: null } }),
    );
  });
});
