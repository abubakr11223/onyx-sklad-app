// Уведомления в приложении (src/lib/notifications.ts): запись без дублей и без
// падений, текст на языке читателя, «открыть» и «прочитать все» — только свои.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NOTIFICATION_KINDS,
  NOTIFICATIONS_PAGE_SIZE,
  READ_RETENTION_MS,
  inAppNotifier,
  listNotifications,
  markAllNotificationsRead,
  notifyUsers,
  openNotification,
  renderNotification,
  safeNotificationHref,
  unreadNotificationCount,
  type NotificationReader,
  type NotificationWriter,
} from "@/lib/notifications";

type Row = { userId: string; kind: string; params: unknown; href: string | null; dedupeKey: string | null };

/** Память вместо БД: уникальность (userId, dedupeKey) как у индекса Postgres. */
function memoryWriter() {
  const rows: Row[] = [];
  const createManyAndReturn = vi.fn(async ({ data }: { data: Row[] }) => {
    const out: { id: string; userId: string }[] = [];
    for (const r of data) {
      const dup =
        r.dedupeKey != null && rows.some((x) => x.userId === r.userId && x.dedupeKey === r.dedupeKey);
      if (dup) continue;
      rows.push(r);
      out.push({ id: `n${rows.length}`, userId: r.userId });
    }
    return out;
  });
  const db = { notification: { createManyAndReturn } } as unknown as NotificationWriter;
  return { db, rows, createManyAndReturn };
}

afterEach(() => vi.restoreAllMocks());

describe("notifyUsers", () => {
  it("каждому получателю одна строка; дубли id, пустые и сам автор — отброшены", async () => {
    const { db, rows, createManyAndReturn } = memoryWriter();
    const created = await notifyUsers(
      db,
      ["o1", "o1", "", null, undefined, "m1", "actor"],
      { kind: "SALE", params: { stone: "Оникс" }, href: "/prodazha?view=history", dedupeKey: "sale:s1" },
      { exclude: "actor" },
    );
    expect(created.map((c) => c.userId)).toEqual(["o1", "m1"]);
    expect(rows.map((r) => r.userId)).toEqual(["o1", "m1"]);
    expect(createManyAndReturn).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
    expect(rows[0]).toMatchObject({ kind: "SALE", href: "/prodazha?view=history", dedupeKey: "sale:s1" });
  });

  it("повтор с тем же ключом ничего не создаёт (повторный cron, повтор действия)", async () => {
    const { db, rows } = memoryWriter();
    const input = { kind: "STOCK_IN" as const, params: { stone: "X" }, dedupeKey: "stock-in:b1" };
    expect(await notifyUsers(db, ["o1", "m1"], input)).toHaveLength(2);
    expect(await notifyUsers(db, ["o1", "m1"], input)).toEqual([]);
    expect(rows).toHaveLength(2);
  });

  it("нет получателей — в базу не идёт", async () => {
    const { db, createManyAndReturn } = memoryWriter();
    expect(await notifyUsers(db, ["a"], { kind: "SALE", params: {} }, { exclude: "a" })).toEqual([]);
    expect(createManyAndReturn).not.toHaveBeenCalled();
  });

  it("чужой сайт в href не записывается", async () => {
    const { db, rows } = memoryWriter();
    await notifyUsers(db, ["u1"], { kind: "SALE", params: {}, href: "https://evil.example/x" });
    await notifyUsers(db, ["u2"], { kind: "SALE", params: {}, href: "//evil.example" });
    expect(rows.map((r) => r.href)).toEqual([null, null]);
    expect(safeNotificationHref("/kamen/abc")).toBe("/kamen/abc");
    expect(safeNotificationHref(null)).toBeNull();
  });

  it("сбой базы не бросает — действие пользователя не ломается", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = {
      notification: { createManyAndReturn: vi.fn(async () => Promise.reject(new Error("db down"))) },
    } as unknown as NotificationWriter;
    await expect(notifyUsers(db, ["u1"], { kind: "SALE", params: {} })).resolves.toEqual([]);
  });

  it("inAppNotifier привязывает базу", async () => {
    const { db, rows } = memoryWriter();
    await inAppNotifier(db)(["u1"], { kind: "PHOTO_READY", params: {}, dedupeKey: "k" });
    expect(rows).toHaveLength(1);
  });
});

describe("renderNotification — ru и uz", () => {
  const NOW = new Date("2026-12-11T09:00:00.000Z");
  const samples: Record<string, Record<string, unknown>> = {
    PHOTO_REQUEST: { stone: "Оникс", block: "A", landmark: "у ворот" },
    PHOTO_READY: { stone: "Оникс" },
    SHIPMENT_TASK: { shipmentKind: "SAMPLE", stone: "Оникс · П-1", client: "Тимур" },
    TASK_DUE: { title: "Позвонить", dueAt: "2026-12-11T09:10:00.000Z", client: null },
    DEBT_TOMORROW: { customer: "Тимур", cents: 20000, currency: "USD" },
    DEBT_OVERDUE: { customer: "Тимур", cents: 20000, currency: "USD", days: 7 },
    DEBT_SUMMARY: { overdue: 3 },
    RESERVATION_EXPIRING: { stone: "Оникс", code: "ONX-1", customer: "Тимур", until: "2026-12-12T09:00:00Z" },
    LOW_STOCK: { stone: "Оникс", qty: 4, unit: "SLABS", threshold: 10 },
    LEAD_NEW: { stone: "Оникс", client: "Тимур", leadTime: false },
    PARTNER_LEAD: { partner: "Студия", stone: "Оникс", leadKind: "SAMPLE" },
    LEAD_ANSWER: { stone: "Оникс", answer: "LEAD_TIME", days: 14, alt: null },
    STOCK_IN: { stone: "Оникс", slabs: 12, area: 45.5 },
    SALE: { stone: "Оникс", customer: "Тимур", cents: 150000, currency: "USD", manager: "Алишер" },
    BACKUP_STALE: { lastOkAt: "2026-12-08T09:00:00Z", at: "2026-12-11T09:00:00Z" },
  };

  it("каждый вид события — непустой текст без «undefined» на обоих языках", () => {
    for (const kind of NOTIFICATION_KINDS) {
      expect(samples[kind], kind).toBeDefined();
      for (const locale of ["ru", "uz"] as const) {
        const text = renderNotification({ kind, params: samples[kind] }, locale, NOW);
        expect(text.trim(), `${kind}/${locale}`).not.toBe("");
        expect(text, `${kind}/${locale}`).not.toMatch(/undefined|NaN|\[object/);
      }
    }
  });

  it("конкретные тексты", () => {
    expect(renderNotification({ kind: "PHOTO_READY", params: { stone: "Оникс" } }, "ru")).toBe(
      "Фото готово: Оникс",
    );
    expect(renderNotification({ kind: "PHOTO_READY", params: { stone: "Oniks" } }, "uz")).toBe(
      "Foto tayyor: Oniks",
    );
    expect(renderNotification({ kind: "DEBT_SUMMARY", params: { overdue: 0 } }, "ru")).toBe(
      "Просроченных долгов нет",
    );
    expect(renderNotification({ kind: "STOCK_IN", params: { stone: "Оникс", slabs: 12 } }, "ru")).toContain(
      "Приёмка: Оникс — 12",
    );
    expect(
      renderNotification({ kind: "SALE", params: { stone: "Оникс", customer: "Тимур", cents: 150000, currency: "USD" } }, "ru"),
    ).toMatch(/^Продажа: Оникс — Тимур · /);
  });

  it("незнакомый вид и битые параметры не падают", () => {
    expect(renderNotification({ kind: "NOPE", params: null }, "ru")).toBe("Уведомления");
    expect(renderNotification({ kind: "PHOTO_READY", params: [1, 2] }, "uz")).toBe("Foto tayyor: Tosh");
  });
});

/** Память вместо БД для чтения/отметки. */
function memoryReader(
  rows: { id: string; userId: string; href: string | null; readAt: Date | null; createdAt: Date }[],
) {
  const db = {
    notification: {
      count: vi.fn(async ({ where }: { where: { userId: string } }) =>
        rows.filter((r) => r.userId === where.userId && r.readAt == null).length,
      ),
      findMany: vi.fn(async ({ where, take }: { where: { userId: string }; take: number }) =>
        rows
          .filter((r) => r.userId === where.userId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, take)
          .map((r) => ({ ...r, kind: "SALE", params: {} })),
      ),
      findFirst: vi.fn(async ({ where }: { where: { id: string; userId: string } }) => {
        const r = rows.find((x) => x.id === where.id && x.userId === where.userId);
        return r ? { href: r.href } : null;
      }),
      updateMany: vi.fn(
        async ({ where, data }: { where: { userId: string; id?: string }; data: { readAt: Date } }) => {
          let count = 0;
          for (const r of rows) {
            if (r.userId !== where.userId || r.readAt != null) continue;
            if (where.id && r.id !== where.id) continue;
            r.readAt = data.readAt;
            count++;
          }
          return { count };
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { userId: string; readAt: { lt: Date } } }) => {
        const before = rows.length;
        for (let i = rows.length - 1; i >= 0; i--) {
          const r = rows[i];
          if (r.userId === where.userId && r.readAt && r.readAt < where.readAt.lt) rows.splice(i, 1);
        }
        return { count: before - rows.length };
      }),
    },
  };
  return db as typeof db & NotificationReader;
}

describe("чтение и отметка", () => {
  const NOW = new Date("2026-12-15T10:00:00Z");
  const mk = () => [
    { id: "a", userId: "u1", href: "/otgruzki/s1", readAt: null, createdAt: new Date("2026-12-15T09:00:00Z") },
    { id: "b", userId: "u1", href: null, readAt: null, createdAt: new Date("2026-12-15T08:00:00Z") },
    { id: "c", userId: "u2", href: "/kamen/1", readAt: null, createdAt: new Date("2026-12-15T08:00:00Z") },
    {
      id: "old",
      userId: "u1",
      href: null,
      readAt: new Date(NOW.getTime() - READ_RETENTION_MS - 1000),
      createdAt: new Date("2026-09-01T00:00:00Z"),
    },
  ];

  it("счётчик непрочитанных — только свои", async () => {
    const db = memoryReader(mk());
    expect(await unreadNotificationCount(db, "u1")).toBe(2);
    expect(await unreadNotificationCount(db, "u2")).toBe(1);
  });

  it("список — свои, новые сверху, не больше страницы", async () => {
    const db = memoryReader(mk());
    const list = await listNotifications(db, "u1");
    expect(list.map((r) => r.id)).toEqual(["a", "b", "old"]);
    expect(db.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: NOTIFICATIONS_PAGE_SIZE }),
    );
  });

  it("открыть: своё — прочитано и переход по href; без href — список", async () => {
    const rows = mk();
    const db = memoryReader(rows);
    expect(await openNotification(db, "u1", "a", NOW)).toBe("/otgruzki/s1");
    expect(rows.find((r) => r.id === "a")!.readAt).toEqual(NOW);
    expect(rows.find((r) => r.id === "b")!.readAt).toBeNull();
    expect(await openNotification(db, "u1", "b", NOW)).toBe("/uvedomleniya");
  });

  it("открыть чужое или несуществующее — ничего не меняет", async () => {
    const rows = mk();
    const db = memoryReader(rows);
    expect(await openNotification(db, "u1", "c", NOW)).toBe("/uvedomleniya");
    expect(await openNotification(db, "u1", "", NOW)).toBe("/uvedomleniya");
    expect(rows.find((r) => r.id === "c")!.readAt).toBeNull();
    expect(db.notification.updateMany).not.toHaveBeenCalled();
  });

  it("прочитать все — только свои; старые прочитанные убираются", async () => {
    const rows = mk();
    const db = memoryReader(rows);
    expect(await markAllNotificationsRead(db, "u1", NOW)).toBe(2);
    expect(rows.filter((r) => r.userId === "u1").every((r) => r.readAt != null)).toBe(true);
    expect(rows.find((r) => r.id === "c")!.readAt).toBeNull();
    expect(rows.some((r) => r.id === "old")).toBe(false);
  });
});
