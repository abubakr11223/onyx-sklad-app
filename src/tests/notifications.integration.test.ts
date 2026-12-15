// Колокольчик на настоящей БД: уникальный индекс (userId, dedupeKey) держит
// повторы cron'а, skipDuplicates возвращает только новые строки, счётчики
// оболочки — валидные запросы Prisma для каждой роли.
//
// Darvoza: DATABASE_URL bo'lmasa — o'tkazib yuboriladi.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DB_URL = process.env.DATABASE_URL;

describe.skipIf(!DB_URL)("уведомления в приложении (БД)", () => {
  let db: typeof import("@/lib/db").db;
  let ownerId = "";
  const tag = `it-${randomUUID()}`;

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
    const owner = await db.user.findFirst({ where: { role: "OWNER", isActive: true }, select: { id: true } });
    ownerId = owner!.id;
  });

  afterAll(async () => {
    if (!db) return;
    await db.notification.deleteMany({ where: { dedupeKey: { startsWith: tag } } });
    await db.notification.deleteMany({ where: { userId: ownerId, params: { equals: { tag, free: true } } } });
  });

  it("повтор с тем же ключом — ни строки, ни ошибки", async () => {
    const { notifyUsers } = await import("@/lib/notifications");
    const input = { kind: "SALE" as const, params: { tag }, href: "/prodazha", dedupeKey: `${tag}:sale` };
    const a = await notifyUsers(db, [ownerId], input);
    const b = await notifyUsers(db, [ownerId], input);
    expect(a).toHaveLength(1);
    expect(b).toEqual([]);
    expect(await db.notification.count({ where: { dedupeKey: `${tag}:sale` } })).toBe(1);
  });

  it("без ключа — каждое событие отдельной строкой", async () => {
    const { notifyUsers } = await import("@/lib/notifications");
    const params = { tag, free: true };
    await notifyUsers(db, [ownerId], { kind: "SALE", params });
    await notifyUsers(db, [ownerId], { kind: "SALE", params });
    expect(await db.notification.count({ where: { userId: ownerId, params: { equals: params } } })).toBe(2);
  });

  it("открыть и прочитать все — счётчик падает до нуля", async () => {
    const { notifyUsers, openNotification, markAllNotificationsRead, unreadNotificationCount } = await import(
      "@/lib/notifications"
    );
    await markAllNotificationsRead(db, ownerId);
    const [n] = await notifyUsers(db, [ownerId], {
      kind: "STOCK_IN",
      params: { stone: "X" },
      href: "/kamen/x",
      dedupeKey: `${tag}:open`,
    });
    await notifyUsers(db, [ownerId], { kind: "STOCK_IN", params: { stone: "Y" }, dedupeKey: `${tag}:two` });
    expect(await unreadNotificationCount(db, ownerId)).toBe(2);
    expect(await openNotification(db, ownerId, n.id)).toBe("/kamen/x");
    expect(await unreadNotificationCount(db, ownerId)).toBe(1);
    await markAllNotificationsRead(db, ownerId);
    expect(await unreadNotificationCount(db, ownerId)).toBe(0);
  });

  it("счётчики оболочки — рабочие запросы для каждой роли", async () => {
    const { loadShellCounts } = await import("@/lib/nav-badges");
    const { capabilitiesForUser } = await import("@/lib/permissions");
    for (const role of ["OWNER", "MANAGER", "WAREHOUSE", "WAREHOUSE_LEAD", "PARTNER"] as const) {
      const r = await loadShellCounts(db, { caps: capabilitiesForUser({ role }), actorId: ownerId });
      expect(r.unread, role).toBeGreaterThanOrEqual(0);
      for (const v of Object.values(r.sections)) expect(v, role).toBeGreaterThan(0);
    }
  });
});
